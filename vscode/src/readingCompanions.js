'use strict';

const path = require('node:path');
const { noteIdentity } = require('./noteIdentity');

const enabled = (vscode, key) => vscode.workspace.getConfiguration('mrw').get(key + '.enabled', false);
async function enable(vscode, key, name) {
  if (enabled(vscode, key)) return true;
  const choice = await vscode.window.showQuickPick(['Enable for this workspace'], { title: name,
    placeHolder: 'Enable this optional companion' });
  if (!choice) return false;
  await vscode.workspace.getConfiguration('mrw').update(key + '.enabled', true, vscode.ConfigurationTarget.Workspace);
  return true;
}

function noteOrigin(vscode) {
  const editor = vscode.window.activeTextEditor;
  const doc = editor?.document;
  if (doc?.languageId === 'markdown' && ['file', 'untitled'].includes(doc.uri.scheme) && !doc.isClosed) {
    return { doc, version: doc.version, point: editor.selection.active };
  }
}

const caption = value => value.replace(/\s+/gu, ' ').trim().replace(/[\\[\]<>*_~$`#!&]/g, '\\$&');
async function openMarkdownNotes(vscode, checkFile) {
  const notes = [];
  for (const note of vscode.workspace.textDocuments || []) {
    if (note.isClosed || note.languageId !== 'markdown' || !['file', 'untitled'].includes(note.uri.scheme)) continue;
    if (note.uri.scheme === 'file') {
      try { await checkFile(note.uri); } catch (_) { continue; }
    }
    notes.push(note);
  }
  return notes;
}

async function insertCitation(vscode, body, origin, checkFile, authorize = async () => {}) {
  const notes = (await openMarkdownNotes(vscode, checkFile)).map(doc => {
    const saved = doc === origin?.doc && doc.version === origin.version ? origin : undefined;
    return { doc, version: doc.version, point: saved?.point ?? doc.positionAt(doc.getText().length),
      label: noteIdentity(doc).label || path.basename(doc.uri.path),
      description: saved ? 'At the cursor from which you opened the companion' : doc.uri.fsPath };
  });
  if (!notes.length) throw Error('Open a Markdown note with MRW, then choose Insert Citation again.');
  const selected = await vscode.window.showQuickPick(notes, { title: 'Insert Citation', placeHolder: 'Choose an open Markdown note' });
  if (!selected) return;
  const { doc, version, point } = selected;
  if (doc.uri.scheme === 'file') await checkFile(doc.uri);
  await authorize(doc);
  const editor = await vscode.window.showTextDocument(doc, { preview: false });
  if (doc.isClosed || doc.version !== version) throw Error('The note changed. Choose its current insertion point.');
  const insertion = '\n' + body + '\n';
  if (!await editor.edit(edit => edit.insert(point, insertion), { undoStopBefore: true, undoStopAfter: true })) {
    throw Error('VS Code declined the citation insertion.');
  }
  return true;
}

module.exports = { enable, enabled, noteOrigin, caption, openMarkdownNotes, insertCitation };
