'use strict';

const { randomUUID } = require('node:crypto');

function createRecordViews({ vscode, context, changed }) {
  const documents = new Map();
  const reviewDocuments = new Map();
  // Restored virtual tabs can outlive an extension host. Never reuse their URI
  // for a new preview or a different retained-record review.
  const session = randomUUID();
  let serial = 0;
  let currentReview;
  let currentMaterial;

  const provider = {
    provideTextDocumentContent: uri =>
      documents.get(uri.toString()) ??
      'This research view is no longer available. Open the retained record again, or prepare a new request preview.',
  };
  context.subscriptions.push(vscode.workspace.registerTextDocumentContentProvider('mrw-record', provider));
  context.subscriptions.push(
    vscode.workspace.onDidCloseTextDocument(document => {
      // VS Code also emits this event when only the language changes; the live
      // document remains open. Its content and exact review identity still apply.
      if (!document.isClosed) return;
      if (document.uri.scheme === 'mrw-record') documents.delete(document.uri.toString());
      reviewDocuments.delete(document.uri.toString());
    })
  );
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(editor => {
      if (editor?.document.uri.scheme === 'file' && !/\.mrw-(proof|study)\.json$/.test(editor.document.uri.fsPath)) {
        currentMaterial = { editor: editor.document.uri.toString() };
      }
      const record = editor && reviewDocuments.get(editor.document.uri.toString());
      if (record) {
        currentReview = record;
        changed.fire();
      } else if (editor?.document.uri.scheme === 'mrw-record' && !documents.has(editor.document.uri.toString())) {
        currentReview = undefined;
        changed.fire();
      }
    })
  );

  async function show(body, title, record, presentation = {}) {
    const uri = vscode.Uri.from({ scheme: 'mrw-record', path: `/${session}/${++serial}/${title}.txt` });
    documents.set(uri.toString(), body);
    if (record) reviewDocuments.set(uri.toString(), record);
    let document = await vscode.workspace.openTextDocument(uri);
    document = await vscode.languages.setTextDocumentLanguage(document, 'plaintext');
    documents.set(uri.toString(), body);
    if (record) reviewDocuments.set(uri.toString(), record);
    // Reuse an existing research-view group. Repeated previews/comparisons must
    // not keep splitting the host when their own view already has focus.
    const activeEditor = vscode.window.activeTextEditor;
    const existing =
      activeEditor?.document.uri.scheme === 'mrw-record'
        ? activeEditor
        : vscode.window.visibleTextEditors?.find(editor => editor.document.uri.scheme === 'mrw-record');
    if (presentation.show !== false) {
      await vscode.window.showTextDocument(document, {
        preview: false,
        viewColumn: presentation.viewColumn ?? existing?.viewColumn ?? vscode.ViewColumn.Beside,
      });
    }
    return uri;
  }

  return {
    show,
    getCurrentReview: () => currentReview && { ...currentReview },
    setCurrentReview: value => {
      currentReview = value;
      changed.fire();
    },
    getCurrentMaterial: () => currentMaterial,
    onMaterial: value => {
      currentMaterial = value;
    },
  };
}

module.exports = { createRecordViews };
