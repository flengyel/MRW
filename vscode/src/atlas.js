'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { digest } = require('./navigation');
const { handoff, readProposal } = require('./proofStudy');
const { extractAtlasText, isAtlasNoteReference } = require('./atlasText');
const { readAtlasAux } = require('./atlasAux');
const { DETAIL_LIMIT, createAtlas, editAtlas, evidenceSpan } = require('./atlasModel');
const { atlasDiagram, fitAtlasDiagram, isTexAtlas } = require('./atlasDiagram');
const { atlasHtml } = require('./atlasView');
const { extractLeanAtlas } = require('./atlasLean');
const {
  SUFFIX,
  SOURCE_SCHEME,
  READ_ONLY_ACTIONS,
  captureSource,
  proposalStudy,
  sourceGraph,
  localRecord,
  reviewDraft,
} = require('./atlasProposals');
const { createAtlasPersistence } = require('./atlasPersistence');
const { createAtlasCitations } = require('./atlasCitations');

function registerAtlas({
  vscode,
  context,
  register,
  bridge,
  projectRoot,
  choosePath,
  openProofGraph,
  readPassage,
  compareWithLean,
  resolveAtlasNote,
  retainAtlasSelection,
  openAtlasPassage,
  recorder,
}) {
  const sessions = new Map();
  const reader = new Map();
  const sourceBefore = new Map();
  const selections = new WeakMap();

  const citations = createAtlasCitations({
    vscode,
    reader,
    sourceBefore,
    resolveAtlasNote,
    retainAtlasSelection,
    openAtlasPassage,
    render,
  });

  const persistence = createAtlasPersistence({
    vscode,
    bridge,
    sessions,
    readPassage,
    openProofGraph,
    proofRoute: citations.proofRoute,
    createPanel,
    render,
  });

  const activeChanged = vscode.window.onDidChangeActiveTextEditor?.(citations.updateCitationCommands);
  if (activeChanged) context.subscriptions.push(activeChanged);
  context.subscriptions.push(
    vscode.window.onDidChangeTextEditorSelection?.(({ textEditor }) => {
      const { document, selection } = textEditor;
      if (!selection.isEmpty) {
        selections.set(document, {
          version: document.version,
          start: document.offsetAt(selection.start),
          end: document.offsetAt(selection.end),
        });
      }
    }) || { dispose() {} }
  );
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(SOURCE_SCHEME, {
      provideTextDocumentContent(uri) {
        return reader.get(uri.toString())?.atlas.source.text || 'Reopen the saved atlas to see this capture.';
      },
    })
  );

  async function extractDocument(source, doc, range) {
    const printedLabels =
      source.language === 'latex' && doc.uri.scheme === 'file' && !doc.isDirty
        ? await readAtlasAux(doc.uri.fsPath, source.text)
        : undefined;
    return extractAtlasText(source.text, source.language, range, { printedLabels });
  }

  function canCompare(c) {
    const { language, uri } = c.atlas.source;
    return !!(compareWithLean && c.root && !c.readOnly && language !== 'lean' && /^(?:file|https|mrw-outline):/.test(uri));
  }

  function render(c, notice = '', focus, fittedDiagram) {
    const component = c.atlas.components.find(candidate => candidate.id === c.component);
    const diagramState = c.views[c.view];
    c.diagram =
      !component && diagramState
        ? fittedDiagram ||
          atlasDiagram(c.atlas, c.view, {
            ...diagramState,
            viewport: diagramState.viewport || c.viewport,
            readable: true,
            showProse: c.showProse,
          })
        : undefined;
    c.notice = notice;
    c.panel.webview.html = atlasHtml(c.panel.webview, c.atlas, {
      view: c.view,
      diagram: c.diagram,
      readOnly: c.readOnly,
      showProse: c.showProse,
      canCompare: canCompare(c),
      component: component?.id,
      page: c.page,
      focus,
      notice,
      proposal: c.pending?.component === component?.id && c.pending?.page === c.page ? c.pending : undefined,
      hasGraph: !c.readOnly && !!c.atlas.graphs?.[component?.id + ':' + c.page],
      previous: !c.readOnly && !!c.atlas.previous?.file,
      hasOriginal: !c.readOnly && !!c.atlas.graphOriginals?.[component?.id + ':' + c.page],
    });
  }

  async function message(c, m) {
    if (c.busy || !m || typeof m !== 'object') return;
    c.busy = true;
    try {
      if (c.readOnly && !READ_ONLY_ACTIONS.has(m.type)) {
        render(c, 'Read-only inspection. Open a workspace containing this atlas to edit it or use saved sibling files.');
        return;
      }
      const component = c.atlas.components.find(item => item.id === (m.component || c.component));
      if (m.type === 'toggleProse' && !component && isTexAtlas(c.atlas)) {
        c.showProse = !c.showProse;
        c.views = { map: {}, blueprint: {} };
        render(c, '', 'atlas-show-prose');
        return;
      }
      if (m.type === 'selectView' && ['map', 'blueprint', 'list'].includes(m.view)) {
        c.view = m.view;
        c.component = undefined;
        c.page = 0;
        render(c, '', 'atlas-view-' + c.view);
        return;
      }
      if (m.type === 'fitDiagramLayout' && c.diagram && m.view === c.view) {
        const { width, height } = m;
        if (![width, height].every(value => Number.isSafeInteger(value) && value > 40 && value <= 32768)) return;
        const state = c.views[c.view];
        if (state.viewport?.width === width && state.viewport.height === height) return;
        c.viewport = state.viewport = { width, height };
        const fitted = c.diagram.minimumScale
          ? atlasDiagram(c.atlas, c.view, {
              selected: c.diagram.selected,
              viewport: c.viewport,
              readable: true,
              showProse: c.showProse,
            })
          : fitAtlasDiagram(c.diagram, c.viewport);
        if (
          fitted.layoutColumns !== c.diagram.layoutColumns ||
          fitted.page !== c.diagram.page ||
          fitted.pageCount !== c.diagram.pageCount ||
          fitted.nodes.length !== c.diagram.nodes.length ||
          fitted.nodes[0]?.id !== c.diagram.nodes[0]?.id
        ) {
          if (fitted.minimumScale) Object.assign(state, { page: fitted.page, selected: fitted.selected });
          const focus = typeof m.focus === 'string' && /^[\w:.-]{1,256}$/.test(m.focus) ? m.focus : 'atlas-view-' + c.view;
          render(c, c.notice, focus, fitted);
        }
        return;
      }
      if (m.type === 'selectNode' && c.diagram?.nodes.some(node => node.id === m.node)) {
        c.views[c.view].selected = m.node;
        render(c, '', 'diagram-node-' + m.node);
        return;
      }
      if (m.type === 'showDiagramPage' && c.diagram && Number.isSafeInteger(m.page) && m.page >= 0 && m.page < c.diagram.pageCount) {
        const linked =
          m.node &&
          c.diagram.boundaryEdges.some(
            edge => (edge.from === m.node && edge.fromPage === m.page) || (edge.to === m.node && edge.toPage === m.page)
          );
        c.views[c.view] = { ...c.views[c.view], page: m.page, selected: linked ? m.node : undefined };
        render(c, '', linked ? 'diagram-node-' + m.node : 'atlas-diagram');
        return;
      }
      if (m.type === 'selectComponent' && component) {
        if (c.diagram) c.views[c.view] = { ...c.views[c.view], page: c.diagram.page, selected: c.diagram.selected };
        const index = component.itemIds.indexOf(m.entry);
        c.component = component.id;
        c.page = index < 0 ? 0 : Math.floor(index / DETAIL_LIMIT);
        render(c, '', index < 0 ? undefined : 'entry-' + m.entry);
        return;
      }
      if (m.type === 'showOverview') {
        c.component = undefined;
        c.page = 0;
        const selected = c.views[c.view]?.selected;
        render(c, '', selected ? 'diagram-node-' + selected : component && 'component-' + component.id);
        return;
      }
      if (
        m.type === 'selectPage' &&
        component &&
        Number.isSafeInteger(m.page) &&
        m.page >= 0 &&
        m.page * DETAIL_LIMIT < component.itemIds.length
      ) {
        c.component = component.id;
        c.page = m.page;
        render(c);
        return;
      }
      if (m.type === 'followEntry') {
        const target = c.atlas.components.find(item => item.id === m.entry);
        if (!target) throw new Error('The linked entry is unavailable.');
        c.component = target.id;
        c.page = Math.floor(target.itemIds.indexOf(m.entry) / DETAIL_LIMIT);
        render(c, '', 'entry-' + m.entry);
        return;
      }
      if (m.type === 'compareLean' && canCompare(c) && component?.id === c.component && component.itemIds.includes(m.entry)) {
        const entry = c.atlas.extraction.entries.find(item => item.id === m.entry);
        if (!entry || entry.section) throw new Error('Choose a printed statement or passage.');
        const span = evidenceSpan(c.atlas, { entry: entry.id, part: entry.statement ? 'statement' : 'entry' });
        const { title, uri, text, language, revision } = c.atlas.source;
        await compareWithLean({
          root: c.root,
          source: {
            title,
            uri,
            text,
            language,
            revision,
            label: entry.printedTitle || entry.title,
            start: span.start,
            end: span.end,
          },
        });
        return;
      }
      if (m.type === 'openSource') {
        const span = evidenceSpan(c.atlas, m);
        const entry = m.returnEntry || m.entry;
        const reference = m.reference && c.atlas.extraction.references.find(ref => ref.id === m.reference);
        const focus = c.diagram?.selected
          ? 'diagram-node-' + c.diagram.selected
          : isAtlasNoteReference(c.atlas.source, reference)
            ? 'citation-' + reference.id
            : entry && 'entry-' + entry;
        await citations.showSource(c, span, citations.restoreAtlas(c, focus));
      } else if (m.type === 'openCitation') {
        const reference = c.atlas.extraction.references.find(ref => ref.id === m.reference);
        const action = () => citations.openCitation(c, reference);
        await (recorder?.operations ? recorder.operations.run('mrw.followDocumentLink', action) : action());
      } else if (m.type === 'openAsText' && c.file) {
        await vscode.commands.executeCommand('vscode.openWith', vscode.Uri.file(c.file), 'default', { preview: false });
      } else if (m.type === 'return') {
        if (c.readOnly) {
          await citations.showSource(c, c.atlas.extraction.selection, () => citations.back(c));
          return;
        }
        const uri = vscode.Uri.parse(c.atlas.source.uri);
        const span = c.atlas.extraction.selection;
        let original;
        if (uri.scheme === 'file' || uri.scheme === 'untitled') {
          original = vscode.workspace.textDocuments.find(doc => doc.uri.toString() === uri.toString());
        }
        if (!original && uri.scheme === 'file') {
          try {
            original = await vscode.workspace.openTextDocument(uri);
          } catch {
            /* Open the capture below. */
          }
        }
        if (original && digest(original.getText()) === c.atlas.source.revision) {
          await vscode.window.showTextDocument(original, {
            viewColumn: c.panel.viewColumn,
            preview: false,
            selection: new vscode.Range(original.positionAt(span.start), original.positionAt(span.end)),
          });
        } else {
          await citations.showSource(c, span, () => citations.back(c));
        }
      } else if (m.type === 'edit') {
        c.atlas = editAtlas(c.atlas, m.change);
        c.unsaved = true;
        if (!c.atlas.components.some(item => item.id === c.component)) {
          c.component = undefined;
          c.page = 0;
        }
        render(c, 'Correction kept in this atlas. Save to retain it.');
      } else if (m.type === 'saveAtlas') {
        const saved = await persistence.save(c);
        if (saved) render(saved, 'Saved ' + path.basename(saved.file));
      } else if (m.type === 'regenerate') {
        if (c.atlas.source.language === 'lean' || c.atlas.source.passages) {
          throw new Error('Generate an atlas from the intended source revision. The earlier atlas remains available.');
        }
        const doc = await vscode.workspace.openTextDocument(vscode.Uri.parse(c.atlas.source.uri));
        const source = captureSource(doc);
        const editor = vscode.window.visibleTextEditors.find(item => item.document === doc);
        const old = c.atlas.extraction.selection;
        const wholeDocument = old.start === 0 && old.end === c.atlas.source.text.length;
        // Full-document bounds also represent implicit extraction. Front-matter
        // entries record when the reader deliberately selected that material.
        const earlierRange =
          wholeDocument && !c.atlas.extraction.entries.some(entry => entry.frontMatter) ? undefined : old;
        const recent = selections.get(doc);
        const range =
          source.revision === c.atlas.source.revision
            ? earlierRange
            : editor && !editor.selection.isEmpty
              ? { start: doc.offsetAt(editor.selection.start), end: doc.offsetAt(editor.selection.end) }
              : recent?.version === doc.version
                ? { start: recent.start, end: recent.end }
                : undefined;
        if (!range && !wholeDocument) {
          throw new Error('Select the intended passage in the changed document, then regenerate.');
        }
        const prior = c.unsaved ? await persistence.save(c) : c;
        if (!prior) return;
        const previous = prior.file ? { id: prior.atlas.id, file: path.basename(prior.file) } : undefined;
        createPanel(
          prior.root,
          {
            ...createAtlas({ source, extraction: await extractDocument(source, doc, range), previous: prior.atlas }),
            id: randomUUID(),
            previous,
          },
          undefined,
          'New capture. The earlier atlas is still available.',
          prior.file && path.dirname(prior.file)
        );
      } else if (m.type === 'openPrevious' && c.file && c.atlas.previous?.file) {
        await open(vscode.Uri.file(path.join(path.dirname(c.file), c.atlas.previous.file)));
      } else if (m.type === 'copyHandoff' && component) {
        const study = proposalStudy(c.atlas, component, m.include, c.page, m.includeProofs);
        await persistence.checkInputs(c, study);
        const schema = JSON.parse(await fs.readFile(path.join(context.extensionPath, 'media/proof-outline.schema.json'), 'utf8'));
        await vscode.env.clipboard.writeText(handoff(study, schema, true));
        c.handoff = { study, component: component.id, page: c.page };
        render(c, 'Handoff copied. Paste it into Codex if you want a proposal.');
      } else if (m.type === 'importProposal' && component) {
        if (c.pending) throw new Error('Accept or discard the current review draft before importing another.');
        const sent = c.handoff;
        if (!sent || sent.component !== component.id || sent.page !== c.page) {
          throw new Error('Copy the handoff for this detail first.');
        }
        const original = await readProposal(vscode.env.clipboard, bridge, sent.study, true);
        c.pending = { ...sent, graph: original, original };
        render(c, 'Review the cited steps before saving the outline.', 'proposal-title');
      } else if (m.type === 'startDraft' && component) {
        if (c.pending) throw new Error('Accept or discard the current review draft before starting another.');
        c.pending = {
          ...sourceGraph(c.atlas, component, c.page, m.include, m.includeProofs),
          component: component.id,
          page: c.page,
          human: true,
        };
        render(c, 'Add a reason using the exact sources before saving.', 'proposal-title');
      } else if (
        ['editProposal', 'addInference'].includes(m.type) &&
        component &&
        c.pending?.component === component.id &&
        c.pending.page === c.page
      ) {
        c.pending = await reviewDraft(bridge, c.pending, m.change, m.type === 'addInference');
        render(c, 'Correction retained in the review draft.', 'proposal-title');
      } else if (m.type === 'discardProposal') {
        c.pending = undefined;
        render(c);
      } else if (m.type === 'acceptProposal' && component && c.pending?.component === component.id && c.pending.page === c.page) {
        await persistence.graph(c, component, c.pending);
      } else if (m.type === 'openOriginal' && component && c.file) {
        const file = c.atlas.graphOriginals?.[component.id + ':' + c.page];
        if (file) await openProofGraph(vscode.Uri.file(path.join(path.dirname(c.file), file)), citations.proofRoute(c));
      } else if (m.type === 'openGraph' && component) {
        await persistence.graph(c, component);
      }
    } catch (error) {
      void vscode.window.showErrorMessage('MRW: ' + error.message);
    } finally {
      c.busy = false;
    }
  }

  function createPanel(root, atlas, file, notice = '', folder, suppliedPanel, readOnly = false) {
    localRecord(atlas);
    const panel =
      suppliedPanel ||
      vscode.window.createWebviewPanel('mrw.atlas', atlas.source.title + ' — Atlas', vscode.ViewColumn.Active, {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [],
      });
    if (suppliedPanel) panel.webview.options = { ...panel.webview.options, enableScripts: true, localResourceRoots: [] };
    panel.title = atlas.source.title + ' — Atlas';
    const uri = vscode.Uri.from({ scheme: SOURCE_SCHEME, authority: randomUUID(), path: '/' + atlas.source.title });
    const c = {
      panel,
      atlas,
      root,
      file,
      folder,
      uri,
      page: 0,
      view: 'map',
      views: { map: {}, blueprint: {} },
      unsaved: !file,
      readOnly,
      customEditor: !!suppliedPanel,
    };
    if (suppliedPanel) c.savedAtlas = structuredClone(atlas);
    if (file) sessions.set(file, c);
    reader.set(uri.toString(), c);
    const disposables = [panel.webview.onDidReceiveMessage(m => message(c, m))];
    disposables.push(
      panel.onDidDispose(() => {
        c.disposed = true;
        if (c.file && sessions.get(c.file) === c) sessions.delete(c.file);
        reader.delete(uri.toString());
        for (const [key, value] of sourceBefore) {
          if (value.owner === c) sourceBefore.delete(key);
        }
        for (const d of disposables.splice(0)) d?.dispose?.();
        citations.updateCitationCommands();
      })
    );
    render(c, notice);
    return c;
  }

  context.subscriptions.push({
    dispose() {
      for (const c of [...reader.values()]) {
        if (!c.customEditor) c.panel.dispose?.();
      }
    },
  });

  const customEditorRegistered = typeof vscode.window.registerCustomEditorProvider === 'function';
  if (customEditorRegistered) {
    context.subscriptions.push(
      vscode.window.registerCustomEditorProvider(
        'mrw.atlasEditor',
        { openCustomDocument: persistence.openCustomDocument, resolveCustomEditor: persistence.resolveCustomEditor },
        { supportsMultipleEditorsPerDocument: false, webviewOptions: { retainContextWhenHidden: true } }
      )
    );
  }

  async function open(uri) {
    const active = vscode.window.activeTextEditor?.document.uri;
    const selection =
      uri?.scheme === 'file'
        ? uri.fsPath
        : active?.scheme === 'file' && active.fsPath.endsWith(SUFFIX)
          ? active.fsPath
          : await choosePath('Open saved mathematical atlas');
    if (!selection) return;
    const loaded = await persistence.readAtlas(vscode.Uri.file(selection));
    if (sessions.has(loaded.path)) {
      citations.back(sessions.get(loaded.path));
      return;
    }
    if (customEditorRegistered) {
      return vscode.commands.executeCommand('vscode.openWith', vscode.Uri.file(loaded.path), 'mrw.atlasEditor', {
        preview: false,
      });
    }
    return createPanel(loaded.root, loaded.record, loaded.path, '', undefined, undefined, loaded.readOnly);
  }

  async function generate(invocation) {
    const retained = invocation?.retained;
    if (retained) {
      const { root: suppliedRoot, selection, ...source } = retained;
      const root = await projectRoot({ document: { uri: vscode.Uri.file(suppliedRoot) } });
      if (root !== suppliedRoot || source.language !== 'latex' || digest(source.text) !== source.revision) {
        throw new Error('The retained source does not belong to this atlas workspace.');
      }
      const extraction = extractAtlasText(source.text, source.language, selection);
      for (const entry of extraction.entries) {
        const span = entry.statement || entry;
        const passage = source.passages.find(p => p.start === span.start && p.end === span.end);
        if (passage?.qualified_id) {
          entry.title = passage.qualified_id + ' · ' + entry.title;
          if (entry.printedTitle) entry.printedTitle = passage.qualified_id + ' · ' + entry.printedTitle;
        }
      }
      return createPanel(root, { ...createAtlas({ source, extraction }), id: randomUUID() });
    }
    const editor = vscode.window.activeTextEditor;
    if (!editor || !['file', 'untitled'].includes(editor.document.uri.scheme)) {
      throw new Error('Open a Markdown, LaTeX or Lean source editor.');
    }
    const source = captureSource(editor.document);
    const selection = editor.selection.isEmpty
      ? undefined
      : {
          start: editor.document.offsetAt(editor.selection.start),
          end: editor.document.offsetAt(editor.selection.end),
        };
    const root = await projectRoot(editor);
    let extraction;
    if (source.language === 'lean') extraction = await extractLeanAtlas(vscode, editor, source, selection);
    else extraction = await extractDocument(source, editor.document, selection);
    if (!extraction) return;
    return createPanel(root, { ...createAtlas({ source, extraction }), id: randomUUID() });
  }

  register('mrw.generateAtlas', generate);
  register('mrw.openAtlas', open);
  register('mrw.retainAtlasCitation', citations.retainCitationSelection);
  register('mrw.returnToAtlas', async () => {
    if (!(await citations.returnFromCapture())) throw new Error('Open an exact passage from an atlas first.');
  });

  return { returnFromCapture: citations.returnFromCapture, followFromCapture: citations.followFromCapture };
}

module.exports = { registerAtlas, proposalStudy, sourceGraph, captureSource, reviewDraft };
