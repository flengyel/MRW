'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { sourceSnapshot, digest } = require('./navigation');
const { hostStoragePath } = require('./hostStorage');
const { normalize, point, savedSourceChoice } = require('./outlineAtlasBridge');

function createOutlineServiceApi({
  vscode,
  context,
  bridge,
  panels,
  getActive,
  request,
  storage,
  display,
  openDocument,
  writable,
  blockedStores,
  locked,
  readingDestination,
  commands,
}) {
  const rows = () => [
    ['New Note…', 'mrw.newZettel'],
    ['Recent notes…', 'mrw.recentNotes'],
    ['Open document…', 'mrw.openDocument'],
    ['Choose notes folder…', 'mrw.chooseNotesFolder'],
    ['Follow document link', 'mrw.followDocumentLink'],
    ['Show backlinks…', 'mrw.showBacklinks'],
    ['Reopen document', 'mrw.reopenDocument'],
    ['Show contents', 'mrw.openReadingOutline'],
    ['Open tutorial', 'mrw.openTutorial'],
    ['Return to document', 'mrw.returnToReadingOutline'],
    ['Import Stacks Project…', 'mrw.importStacksSection'],
    ['Import Kerodon section…', 'mrw.importKerodonSection'],
    ['Import nLab page…', 'mrw.importNlabPage'],
    ['Import Clowder…', 'mrw.importClowder'],
    ['Import source…', 'mrw.importSource'],
    ['Add source plugin…', 'mrw.addSourcePlugin'],
    ['Manage source plugins…', 'mrw.manageSourcePlugins'],
    ['Reparse saved source…', 'mrw.reparseSource'],
    ['Import Markdown text…', 'mrw.importObsidianNote'],
    ['Retain document as source', 'mrw.createOutline'],
    ['Open saved source…', 'mrw.openOutline'],
    ['Copy source or passage link…', 'mrw.copyOutlineLink'],
    ['Open link from clipboard', 'mrw.openLinkFromClipboard'],
    ['Link an Obsidian note…', 'mrw.associateObsidianNote'],
    ['Insert source or passage link…', 'mrw.insertOutlineReference'],
    ['Follow source or passage link at cursor', 'mrw.followOutlineReference'],
    ...(panels.has(getActive())
      ? [
          ['Refresh saved source', 'mrw.refreshSourceOutline'],
          ['Add selected passage', 'mrw.addOutlineRegion'],
          ['Use selection as exact statement', 'mrw.setOutlineStatement'],
          ['Replace selected passage range', 'mrw.replaceOutlineRegion'],
          ['Keep selected hypothesis / cited result', 'mrw.addOutlineContext'],
          ['Replace shared context with selection…', 'mrw.replaceOutlineContext'],
          ['Attach recorded evidence…', 'mrw.attachOutlineEvidence'],
        ]
      : []),
  ];

  rows.resolveReferenceIdentities = async references => {
    const { store, root } = await storage();
    return bridge({ method: 'outline_reference_identities', store, project_root: root, references });
  };

  rows.studyPassage = async (reference, root) => {
    const store = path.join(context.storageUri.fsPath, `outlines-${digest(root)}`);
    const followed = await bridge({ method: 'outline_follow_reference', store, project_root: root, reference });
    const { context: selected } = await bridge({
      method: 'outline_assistance_context',
      store,
      project_root: root,
      reference,
    });
    const pub = followed.outline.published;
    const bib = followed.outline.source.bibliography;
    const url =
      pub?.source_id === 'stacks-project' && /^[a-f0-9]{40}$/.test(pub.commit)
        ? `https://github.com/stacks/stacks-project/blob/${pub.commit}/${pub.source_file}`
        : bib.reference;
    const part = pub?.parts?.[followed.reference.region];
    return {
      reference,
      qualified_id: followed.reference.qualified_id || pub?.qualified_tag,
      label: part ? `${part.qualified_tag || part.tag} ${part.role} · ${bib.title}` : followed.reference.label,
      text: selected.text,
      source_revision: selected.source_revision,
      url,
      authors: pub?.authors || bib.authors || null,
      license: pub?.license || null,
      review: pub ? 'published' : 'awaiting_human_review',
    };
  };

  rows.selectStudyPassages = async root => {
    const store = path.join(context.storageUri.fsPath, `outlines-${digest(root)}`);
    const listed = await bridge({ method: 'outline_list', store, project_root: root });
    const choices = [];
    for (const item of listed.outlines) {
      const loaded = await bridge({ method: 'outline_load', store, project_root: root, id: item.id });
      for (const region of loaded.outline.regions) {
        choices.push({
          label: region.title,
          description: item.title || item.path,
          id: item.id,
          revision: loaded.revision,
          region: region.id,
          role: loaded.outline.published?.parts?.[region.id]?.role,
        });
      }
    }
    if (!choices.length) throw new Error('Retain a proof passage before preparing a study.');
    const proofs = choices.filter(c => c.role === 'proof');
    const proof = await vscode.window.showQuickPick(proofs.length ? proofs : choices, {
      placeHolder: 'Choose the retained proof',
    });
    if (!proof) return;
    const prerequisites = await vscode.window.showQuickPick(
      choices.filter(c => c !== proof),
      { canPickMany: true, placeHolder: 'Select prerequisite passages to include; no others will be copied' }
    );
    if (!prerequisites) return;
    if (prerequisites.length > 15) throw new Error('Select at most fifteen prerequisites.');
    const result = [];
    for (const selected of [proof, ...prerequisites]) {
      const target = await bridge({
        method: 'outline_reference',
        store,
        project_root: root,
        id: selected.id,
        revision: selected.revision,
        region: selected.region,
      });
      result.push(await rows.studyPassage(target.reference, root));
    }
    return result;
  };

  rows.selectStudyPrerequisites = async (root, existing) => {
    const store = path.join(context.storageUri.fsPath, `outlines-${digest(root)}`);
    const listed = await bridge({ method: 'outline_list', store, project_root: root });
    const choices = [];
    for (const item of listed.outlines) {
      const loaded = await bridge({ method: 'outline_load', store, project_root: root, id: item.id });
      for (const r of loaded.outline.regions) {
        choices.push({
          label: r.title,
          description: item.title || item.path,
          id: item.id,
          revision: loaded.revision,
          region: r.id,
        });
      }
    }
    const selected = await vscode.window.showQuickPick(choices, {
      canPickMany: true,
      placeHolder: 'Add explicitly selected prerequisite passages',
    });
    if (!selected) return null;
    const result = [];
    for (const choice of selected) {
      const target = await bridge({
        method: 'outline_reference',
        store,
        project_root: root,
        id: choice.id,
        revision: choice.revision,
        region: choice.region,
      });
      if (!existing.some(p => p.reference === target.reference)) {
        result.push(await rows.studyPassage(target.reference, root));
      }
    }
    if (existing.length + result.length > 16) throw new Error('Keep at most sixteen selected passages.');
    return result;
  };

  rows.currentStudyPassage = async root => {
    const c = panels.get(getActive());
    if (!c || c.root !== root) return null;
    const target = await bridge(request(c, 'outline_reference', { region: c.selected || null }));
    return rows.studyPassage(target.reference, root);
  };

  rows.openBundledNote = (document, revision, bundle) =>
    locked(async () => {
      const { store, root } = await storage(vscode.window.activeTextEditor);
      const source = await sourceSnapshot(document.uri.fsPath);
      if (
        document.isClosed ||
        document.isDirty ||
        digest(document.getText()) !== revision ||
        normalize(document.getText()) !== normalize(source.text)
      ) {
        throw new Error('The bundled notes changed. Reopen the preview to annotate the current text.');
      }
      writable({ store });
      let result;
      try {
        result = await bridge({
          method: 'outline_import_note',
          store,
          project_root: root,
          path: source.path,
          source_revision: source.revision,
          bundle,
        });
      } catch (error) {
        if (error.code !== 'ACTION_REJECTED') blockedStores.add(store);
        throw error;
      }
      return (await display(result, store, root)).result;
    });

  rows.loadStudyExample = () =>
    locked(async () => {
      const { store, root } = await storage(vscode.window.activeTextEditor);
      writable({ store });
      const source = await sourceSnapshot(path.join(context.extensionPath, 'media/study-example.md'));
      const result = await bridge({
        method: 'outline_import_note',
        store,
        project_root: root,
        path: source.path,
        source_revision: source.revision,
      });
      const target = await bridge({
        method: 'outline_reference',
        store,
        project_root: root,
        id: result.outline.id,
        revision: result.revision,
        region: result.outline.regions[0].id,
      });
      return {
        root,
        passage: { ...(await rows.studyPassage(target.reference, root)), authors: 'Codex companion (OpenAI)', license: 'CC0-1.0' },
      };
    });

  rows.captureStudySelection = async (root, invocation) => {
    const result = await locked(() => commands.createFromSelection(invocation));
    if (!result) return null;
    const store = path.join(context.storageUri.fsPath, `outlines-${digest(root)}`);
    const target = await bridge({
      method: 'outline_reference',
      store,
      project_root: root,
      id: result.outline.id,
      revision: result.revision,
      region: result.outline.regions.at(-1)?.id || null,
    });
    return rows.studyPassage(target.reference, root);
  };

  rows.savedDocuments = {
    async list(token, invokingUri) {
      const controller = new AbortController();
      const subscription = token?.onCancellationRequested(() => controller.abort());
      try {
        // Background discovery must never open a workspace-folder picker.
        const folders = vscode.workspace.workspaceFolders || [];
        const folder =
          (invokingUri && vscode.workspace.getWorkspaceFolder?.(invokingUri)) ||
          (folders.length === 1 ? folders[0] : undefined);
        const home = hostStoragePath(vscode, context.storageUri);
        if (!folder || folder.uri.scheme !== 'file' || !home) {
          throw new Error('Use Saved copy… to choose a project.');
        }
        const root = await fs.realpath(folder.uri.fsPath);
        const store = path.join(home, `outlines-${digest(root)}`);
        if (token?.isCancellationRequested) throw new Error('Saved-copy listing cancelled.');
        const result = await bridge({ method: 'outline_list', store, project_root: root }, { signal: controller.signal });
        return result.outlines.map(o => ({ ...savedSourceChoice(o), store, root }));
      } finally {
        subscription?.dispose();
      }
    },
    open: choice =>
      locked(async () => {
        const loaded = await bridge({ method: 'outline_load', store: choice.store, project_root: choice.root, id: choice.id });
        return (await display(loaded, choice.store, choice.root)).result;
      }),
  };

  rows.followReference = commands.followReference;

  rows.updateReturnDestinations = () => {
    for (const controller of panels.values()) {
      void controller.panel.webview.postMessage({
        type: 'return_destination',
        destination: controller.returnContext?.destination || readingDestination?.(controller.returnContext?.location || null),
      });
    }
  };

  rows.readPinned = (reference, root) =>
    bridge({
      method: 'outline_follow_reference',
      store: path.join(context.storageUri.fsPath, `outlines-${digest(root)}`),
      project_root: root,
      reference,
    });

  rows.openAtlasPassage = (reference, root, column, onOpened) =>
    locked(async () => {
      const result = await rows.readPinned(reference, root);
      if (!result.document) throw new Error('The citation must name an exact retained passage.');
      return openDocument({ result }, null, result.document, column, onOpened);
    });

  rows.retainAtlasSelection = (invocation, citation) =>
    locked(async () => {
      const c = await commands.retainOriginal(invocation, citation);
      const { start, end } = invocation.range;
      const result = await commands.addPassage(c, { start: point(start), end: point(end) }, true);
      return bridge(request({ ...c, result }, 'outline_reference', { region: c.selected }));
    });

  rows.followPinned = (reference, root, returnContext) =>
    locked(async () => {
      const store = path.join(context.storageUri.fsPath, `outlines-${digest(root)}`);
      const result = await bridge({ method: 'outline_follow_reference', store, project_root: root, reference });
      const c = await display(result, store, root, result.reference, { reading: true, returnContext });
      if (result.document && result.reference.status !== 'unchanged') await openDocument(c, null, result.document);
      return result.reference;
    });

  return rows;
}

module.exports = { createOutlineServiceApi };
