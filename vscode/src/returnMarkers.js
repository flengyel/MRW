'use strict';

const path = require('node:path');
const { sourceSnapshot, digest, validateMarker, httpsViewer } = require('./navigation');

function registerReturnMarkers({ vscode, context, register, projectRoot, ordinaryEditor, choosePath, changed, numberInput }) {
  const markerKey = root => `mrw.return.v1.${digest(root)}`;

  function savedMarkers() {
    return context.workspaceState
      .keys()
      .filter(key => key.startsWith('mrw.return.v1.'))
      .map(key => ({ key, marker: context.workspaceState.get(key) }));
  }

  async function chooseMarker() {
    const markers = savedMarkers();
    if (!markers.length) throw new Error('No return location is marked in this workspace.');
    if (markers.length === 1) return markers[0];
    return vscode.window.showQuickPick(
      markers.map(item => ({ ...item, label: item.marker.path, description: item.marker.preview })),
      { placeHolder: 'Choose a return location' }
    );
  }

  async function markEditor(editor) {
    const document = editor.document;
    if (document.isDirty) throw new Error('Save the source before marking a return location.');
    const version = document.version;
    const selection = editor.selection;
    const root = await projectRoot(editor);
    const snapshot = await sourceSnapshot(document.uri.fsPath);
    if (document.isDirty || document.version !== version || snapshot.text !== document.getText()) {
      throw new Error('Source changed while marking. Save or reload it, then mark again.');
    }
    const marker = {
      version: 1,
      root,
      path: snapshot.path,
      revision: snapshot.revision,
      textRevision: snapshot.textRevision,
      start: [selection.start.line, selection.start.character],
      end: [selection.end.line, selection.end.character],
      preview: Array.from(document.getText(selection).replace(/\s+/gu, ' ').trim()).slice(0, 120).join(''),
    };
    await context.workspaceState.update(markerKey(root), marker);
    changed.fire();
    vscode.window.setStatusBarMessage(`MRW return: ${path.basename(marker.path)}:${marker.start[0] + 1}`, 5000);
    return marker;
  }

  async function returnToMarker() {
    const selected = await chooseMarker();
    if (!selected) return;
    const marker = validateMarker(selected.marker);
    if (markerKey(marker.root) !== selected.key) throw new Error('Saved project identity is invalid.');
    const snapshot = await sourceSnapshot(marker.path);
    if (snapshot.path !== marker.path || snapshot.revision !== marker.revision) {
      throw new Error('Marked source changed or moved. The saved location is retained; no replacement was guessed.');
    }
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(marker.path));
    if (document.isDirty || digest(document.getText()) !== marker.textRevision) {
      throw new Error('Marked source has unsaved or changed editor content. Save or undo it before returning.');
    }
    const range = new vscode.Range(...marker.start, ...marker.end);
    if (!document.validateRange(range).isEqual(range)) throw new Error('Marked range is unavailable.');
    const editor = await vscode.window.showTextDocument(document, { preview: false });
    editor.selection = new vscode.Selection(range.start, range.end);
    editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  }

  register('mrw.mark', () => markEditor(ordinaryEditor()));

  register('mrw.copyXyPicAsTikz', async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor?.selection || editor.selection.isEmpty) throw new Error('Select an Xy-pic matrix in the editor.');
    const tex = require('./xyMatrix').convert(editor.document.getText(editor.selection));
    await vscode.env.clipboard.writeText(tex);
    vscode.window.setStatusBarMessage('MRW copied editable TikZ code.', 5000);
  });

  register('mrw.return', returnToMarker);

  register('mrw.clearMark', async () => {
    const selected = await chooseMarker();
    if (!selected) return;
    await context.workspaceState.update(selected.key, undefined);
    changed.fire();
  });

  register('mrw.openProof', async () => {
    const origin = ordinaryEditor();
    const proof = await choosePath('Open Lean proof');
    if (!proof) return;
    if (path.extname(proof).toLowerCase() !== '.lean') throw new Error('Select a .lean source file.');
    const line = await numberInput('Line to inspect in the Lean source', 1);
    if (line === undefined) return;
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(proof));
    if (line > document.lineCount) throw new Error('The selected line is outside this Lean source.');
    await markEditor(origin);
    const editor = await vscode.window.showTextDocument(document, { preview: false, viewColumn: vscode.ViewColumn.Beside });
    const point = new vscode.Position(line - 1, 0);
    editor.selection = new vscode.Selection(point, point);
    editor.revealRange(new vscode.Range(point, point), vscode.TextEditorRevealType.InCenter);
  });

  register('mrw.openViewer', async () => {
    const origin = ordinaryEditor();
    const url = httpsViewer(vscode.workspace.getConfiguration('mrw').get('proofViewerUrl'));
    await markEditor(origin);
    if (!(await vscode.env.openExternal(vscode.Uri.parse(url)))) {
      throw new Error('The external viewer could not be opened; the return location is retained.');
    }
  });
}

module.exports = { registerReturnMarkers };
