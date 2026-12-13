'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { digest, sourceSnapshot } = require('./navigation');
const { within } = require('./proofGraph');
const { bindProposal } = require('./proofStudy');
const { atlasOpenErrorHtml } = require('./atlasView');
const { SUFFIX, MAX_ATLAS, encode, localRecord, sourceGraph } = require('./atlasProposals');

function createAtlasPersistence({
  vscode,
  bridge,
  sessions,
  readPassage,
  openProofGraph,
  proofRoute,
  createPanel,
  render,
}) {
  async function atlasWorkspaceRoot(file) {
    let root = null;
    const matched = vscode.workspace.getWorkspaceFolder?.(vscode.Uri.file(file));
    const folders = [...(matched ? [matched] : []), ...(vscode.workspace.workspaceFolders || [])];
    for (const folder of folders) {
      if (folder?.uri?.scheme !== 'file') continue;
      const candidate = await fs.realpath(folder.uri.fsPath).catch(() => undefined);
      if (candidate && within(candidate, file) && (!root || candidate.length > root.length)) root = candidate;
    }
    return root;
  }

  // Opening a file is inspection: derive its scope from matching canonical
  // workspace folders, never a chooser or the source URI stored in the JSON.
  async function readAtlas(uri) {
    if (uri?.scheme !== 'file' || !uri.fsPath.endsWith(SUFFIX)) {
      throw new Error('Choose a local .mrw-atlas.json file.');
    }
    const saved = await sourceSnapshot(uri.fsPath);
    if (!saved.path.endsWith(SUFFIX) || Buffer.byteLength(saved.text) > MAX_ATLAS) {
      throw new Error('Choose a saved atlas up to 2 MiB.');
    }
    const record = localRecord(JSON.parse(saved.text));
    const root = await atlasWorkspaceRoot(saved.path);
    return { path: saved.path, record, root, readOnly: !root || vscode.workspace.isTrusted === false };
  }

  async function save(c) {
    if (c.readOnly) throw new Error('Open a workspace containing this atlas to save a new revision.');
    const oldFile = c.file;
    const folder = oldFile ? path.dirname(oldFile) : c.folder || c.root;
    const title = c.atlas.source.title.replace(/\.[^.]+$/, '').replace(/[^\w.-]/gu, '-').slice(0, 80) || 'atlas';
    const filename = `${title}-${randomUUID().slice(0, 8)}${SUFFIX}`;
    const target =
      oldFile || Object.keys(c.atlas.graphs || {}).length
        ? vscode.Uri.file(path.join(folder, filename))
        : await vscode.window.showSaveDialog({
            title: 'Save atlas and captured source text',
            defaultUri: vscode.Uri.file(path.join(folder, filename)),
            filters: { 'MRW atlas': ['mrw-atlas.json'] },
          });
    if (!target) return false;
    if (target.scheme !== 'file' || !target.fsPath.endsWith(SUFFIX)) {
      throw new Error('Choose a local .mrw-atlas.json file.');
    }
    const record = localRecord({
      ...c.atlas,
      ...(oldFile ? { previous: { id: c.atlas.id, file: path.basename(oldFile) } } : {}),
    });
    if (record.extraction.references.some(ref => ref.retainedPassage) && (await atlasWorkspaceRoot(target.fsPath)) !== c.root) {
      throw new Error('Save this atlas in the workspace that holds its retained note passages.');
    }
    const raw = encode(record);
    if (Buffer.byteLength(raw) > MAX_ATLAS) throw new Error('Atlas exceeds 2 MiB. Select a smaller source.');
    const result = await bridge({ method: 'atlas_publish', project_root: c.root, path: target.fsPath, text: raw });
    if (c.customEditor) {
      // A native tab's URI identifies the revision it opened. Keep that capture
      // there and continue the saved successor in a separate atlas panel.
      const continuation = {
        component: c.component,
        page: c.page,
        view: c.view,
        views: structuredClone(c.views),
        viewport: c.viewport,
        pending: c.pending,
        handoff: c.handoff,
      };
      let successor;
      try {
        successor = createPanel(c.root, record, result.path);
      } catch (error) {
        throw new Error(
          'Saved ' + result.path + ', but its viewer could not open: ' + error.message + '. Reopen that file to continue.'
        );
      }
      c.atlas = c.savedAtlas;
      c.unsaved = false;
      c.pending = undefined;
      c.handoff = undefined;
      if (!c.atlas.components.some(component => component.id === c.component)) {
        c.component = undefined;
        c.page = 0;
      }
      render(c, 'This tab retains its opened revision. The saved successor opens separately.');
      Object.assign(successor, continuation);
      render(successor, 'Saved ' + path.basename(result.path));
      return successor;
    }
    if (oldFile && sessions.get(oldFile) === c) sessions.delete(oldFile);
    c.file = result.path;
    c.atlas = record;
    c.unsaved = false;
    sessions.set(c.file, c);
    return c;
  }

  async function checkInputs(c, study) {
    for (const p of study.passages) {
      if (p.reference) {
        const retained = await readPassage(p.reference, c.root);
        if (retained.text !== p.text || retained.source_revision !== p.source_revision) {
          throw new Error('An exact cited input differs from the handoff. The draft is still available.');
        }
      } else if (digest(p.text) !== p.sha256 || p.source_revision !== c.atlas.source.revision) {
        throw new Error('A captured passage differs from the handoff. The draft is still available.');
      }
    }
  }

  async function graph(c, component, proposal) {
    const key = component.id + ':' + c.page;
    const existing = c.atlas.graphs?.[key];
    if (!proposal && existing && c.file) {
      return openProofGraph(vscode.Uri.file(path.join(path.dirname(c.file), existing)), proofRoute(c));
    }
    const result = proposal || sourceGraph(c.atlas, component, c.page);
    await checkInputs(c, result.study);
    if (result.original) bindProposal(result.original, result.study, true);
    const checked = await bridge({ method: 'proof_graph', graph: result.graph, hidden: [] });
    if (!c.file) {
      const saved = await save(c);
      if (!saved) return;
      c = saved;
    }
    const folder = path.dirname(c.file);
    const snapshots = Object.fromEntries(result.study.passages.map(passage => [passage.id, passage.text]));
    const publish = async (outline, prefix) => {
      const file = path.join(folder, prefix + randomUUID().slice(0, 12) + '.mrw-proof.json');
      await bridge({ method: 'atlas_graph_publish', project_root: c.root, path: file, graph: outline, snapshots });
      return file;
    };
    const file = await publish(checked.graph, 'atlas-proof-');
    const original = result.original && result.corrected ? await publish(result.original, 'atlas-proposal-') : undefined;
    const before = c.atlas;
    c.atlas = {
      ...before,
      graphs: { ...before.graphs, [key]: path.basename(file) },
      ...(original ? { graphOriginals: { ...before.graphOriginals, [key]: path.basename(original) } } : {}),
    };
    const owner = c;
    try {
      c = await save(c);
    } catch (error) {
      if (!owner.customEditor || owner.atlas !== owner.savedAtlas) owner.atlas = before;
      throw error;
    }
    c.pending = undefined;
    render(c, 'Proof outline saved.');
    return openProofGraph(vscode.Uri.file(file), proofRoute(c));
  }

  async function openCustomDocument(uri, _openContext, token) {
    const document = { uri, dispose() {} };
    if (token?.isCancellationRequested) return document;
    try {
      document.loaded = await readAtlas(uri);
    } catch (error) {
      document.error = error.message;
    }
    return document;
  }

  async function resolveCustomEditor(document, panel, token) {
    if (token?.isCancellationRequested) return;
    if (!document.loaded && !document.error) {
      try {
        document.loaded = await readAtlas(document.uri);
      } catch (error) {
        document.error = error.message;
      }
    }
    if (document.loaded) {
      const loaded = document.loaded;
      return createPanel(loaded.root, loaded.record, loaded.path, '', undefined, panel, loaded.readOnly);
    }
    panel.webview.options = { ...panel.webview.options, enableScripts: true, localResourceRoots: [] };
    panel.title = path.basename(document.uri.fsPath || document.uri.path) + ' — Atlas';
    panel.webview.html = atlasOpenErrorHtml(document.error || 'Atlas opening was cancelled.');
    let busy = false;
    const listener = panel.webview.onDidReceiveMessage(async m => {
      if (busy || !m || !['retryOpen', 'openAsText'].includes(m.type)) return;
      busy = true;
      try {
        if (m.type === 'openAsText') {
          return await vscode.commands.executeCommand('vscode.openWith', document.uri, 'default', { preview: false });
        }
        const loaded = await readAtlas(document.uri);
        if (token?.isCancellationRequested) return;
        document.loaded = loaded;
        document.error = undefined;
        listener.dispose();
        return createPanel(loaded.root, loaded.record, loaded.path, '', undefined, panel, loaded.readOnly);
      } catch (error) {
        document.error = error.message;
        panel.webview.html = atlasOpenErrorHtml(document.error);
      } finally {
        busy = false;
      }
    });
    panel.onDidDispose(() => listener.dispose());
  }

  return { atlasWorkspaceRoot, readAtlas, save, checkInputs, graph, openCustomDocument, resolveCustomEditor };
}

module.exports = { createAtlasPersistence };
