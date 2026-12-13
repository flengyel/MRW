'use strict';

const { isAtlasNoteReference, atlasNoteLink } = require('./atlasText');
const { retainAtlasCitation } = require('./atlasModel');

function createAtlasCitations({
  vscode,
  reader,
  sourceBefore,
  resolveAtlasNote,
  retainAtlasSelection,
  openAtlasPassage,
  render,
}) {
  function activeReturn(editor = vscode.window.activeTextEditor) {
    const route = editor && sourceBefore.get(editor.document.uri.toString());
    return route && (!route.editor || route.editor === editor) ? route : undefined;
  }

  function updateCitationCommands() {
    const route = activeReturn();
    void vscode.commands.executeCommand('setContext', 'mrw.atlasCanReturn', !!route);
    void vscode.commands.executeCommand('setContext', 'mrw.atlasCitationTarget', !!route?.target);
  }

  function setReturn(uri, route) {
    sourceBefore.set(uri.toString(), route);
    updateCitationCommands();
  }

  async function showSource(c, span, returnToEntry) {
    const doc = await vscode.workspace.openTextDocument(c.uri);
    const value = doc.getText();
    const bom = value !== c.atlas.source.text && '\ufeff' + value === c.atlas.source.text ? 1 : 0;
    if (value !== c.atlas.source.text && !bom) throw new Error('The captured source could not be shown exactly.');
    const range = new vscode.Range(
      doc.positionAt(Math.max(0, span.start - bom)),
      doc.positionAt(Math.max(0, span.end - bom))
    );
    // Pinned evidence does not replace a native custom editor's preview tab.
    // One capture URI per atlas reuses the same evidence tab for every passage.
    const editor = await vscode.window.showTextDocument(doc, {
      viewColumn: c.panel.viewColumn,
      preview: !c.customEditor,
      selection: range,
    });
    editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    if (returnToEntry) setReturn(c.uri, { owner: c, action: returnToEntry });
  }

  function back(c, focus) {
    c.panel.reveal(c.panel.viewColumn);
    render(c, '', focus);
  }

  function restoreAtlas(c, focus) {
    const { view, diagram, component, page } = c;
    const viewState = diagram && { ...c.views[view], page: diagram.page, selected: diagram.selected };
    return () => {
      Object.assign(c, { view, component, page });
      if (diagram) c.views[view] = viewState;
      back(c, focus);
    };
  }

  function proofRoute(c) {
    return {
      back: () => back(c, 'component-proof'),
      onEvidence(uri) {
        setReturn(uri, { owner: c, action: () => back(c, 'component-proof') });
      },
    };
  }

  async function returnFromCapture() {
    const editor = vscode.window.activeTextEditor;
    const route = activeReturn(editor);
    if (!route) return false;
    const key = editor.document.uri.toString();
    await route.action();
    if (route.citation && sourceBefore.get(key) === route) sourceBefore.delete(key);
    updateCitationCommands();
    return true;
  }

  async function openCitation(c, reference) {
    const link = atlasNoteLink(c.atlas.source, reference);
    if (!link || !c.root || c.readOnly) {
      throw new Error('Choose a linked Markdown note from an atlas in the workspace.');
    }
    const restore = restoreAtlas(c, 'citation-' + reference.id);
    const route = {
      owner: c,
      citation: reference.id,
      action: () => showSource(c, reference, restore),
    };
    if (reference.retainedPassage) {
      await openAtlasPassage(reference.retainedPassage, c.root, c.panel.viewColumn, uri => {
        if (!c.disposed) setReturn(uri, route);
      });
      return;
    }

    const target = await resolveAtlasNote(vscode.Uri.parse(c.atlas.source.uri), link.target);
    const { document, heading, version } = target;
    if (c.disposed) return;
    const selection = heading && new vscode.Range(document.positionAt(heading.start), document.positionAt(heading.end));
    const editor = await vscode.window.showTextDocument(document, {
      viewColumn: c.panel.viewColumn,
      preview: false,
      selection,
    });
    if (c.disposed) return;
    if (document.isClosed || document.version !== version) {
      throw new Error('The linked note changed while opening. Follow the citation again.');
    }
    if (selection) editor.revealRange(selection, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    setReturn(document.uri, { ...route, target, editor });
    vscode.window.setStatusBarMessage?.('MRW: Select the statement and choose Retain Selection for Atlas Citation.', 8000);
  }

  async function retainCitationSelection() {
    const editor = vscode.window.activeTextEditor;
    const route = activeReturn(editor);
    if (!route?.target || editor.selection.isEmpty) {
      throw new Error('Open a linked note from the atlas and select the statement to retain.');
    }
    const c = route.owner;
    const document = editor.document;
    const version = document.version;
    const range = editor.selection;
    if (c.busy) throw new Error('Wait for the current atlas action to finish.');
    c.busy = true;
    try {
      await route.target.check();
      const { reference } = await retainAtlasSelection(
        { editor, document, version, range },
        { root: c.root, path: route.target.path }
      );
      if (c.disposed) return;
      c.atlas = retainAtlasCitation(c.atlas, route.citation, reference);
      c.unsaved = true;
      route.target = undefined;
      render(c, 'Passage retained for this citation. Save the atlas revision to keep the link.');
      updateCitationCommands();
      if (vscode.window.activeTextEditor === editor) await returnFromCapture();
    } finally {
      c.busy = false;
    }
  }

  async function followFromCapture(editor) {
    const document = editor.document;
    const c = reader.get(document.uri.toString());
    const at = document.offsetAt(editor.selection.active);
    const start = document.offsetAt(editor.selection.start);
    const end = document.offsetAt(editor.selection.end);
    const links = c?.atlas.extraction.references.filter(item => isAtlasNoteReference(c.atlas.source, item));
    const reference =
      links?.find(item => item.start === start && item.end === end) ||
      links?.find(item => item.start <= at && at < item.end) ||
      links?.find(item => item.end === at);
    if (!reference) throw new Error('Place the cursor on a linked Markdown note in the captured atlas text.');
    if (c.busy) throw new Error('Wait for the current atlas action to finish.');
    c.busy = true;
    try {
      await openCitation(c, reference);
    } finally {
      c.busy = false;
    }
  }

  return {
    activeReturn,
    updateCitationCommands,
    setReturn,
    showSource,
    back,
    restoreAtlas,
    proofRoute,
    openCitation,
    retainCitationSelection,
    followFromCapture,
    returnFromCapture,
  };
}

module.exports = { createAtlasCitations };
