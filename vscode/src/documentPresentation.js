'use strict';

const previewEditor = 'vscode.markdown.preview.editor';

function documentColumn(vscode, doc) {
  return vscode.window.visibleTextEditors?.find(editor => editor.document === doc)?.viewColumn ||
    vscode.window.tabGroups?.all?.find(group => group.tabs.some(tab => tab.input?.uri?.toString() === doc.uri.toString()))?.viewColumn ||
    // A Markdown preview can be active while the text-editor acknowledgement
    // still names an unrelated visible pane. New files belong to the active
    // native tab group; already-open documents keep their own group above.
    vscode.window.tabGroups?.activeTabGroup?.viewColumn ||
    vscode.window.activeTextEditor?.viewColumn;
}

async function hasNativeMarkdownPreview(vscode, doc) {
  if (doc.uri.scheme !== 'file') return false;
  const extension = vscode.extensions?.getExtension('vscode.markdown-language-features');
  if (extension?.packageJSON?.contributes?.customEditors?.some(editor => editor.viewType === previewEditor)) return true;
  return (await vscode.commands.getCommands?.(true))?.includes('markdown.reopenAsPreview') ?? false;
}

function openNativeMarkdownPreview(vscode, doc, column = documentColumn(vscode, doc)) {
  const groups = vscode.window.tabGroups;
  const uri = doc.uri.toString();
  const matches = tab => tab?.input?.viewType === previewEditor && tab.input.uri?.toString() === uri;
  if (matches(groups?.activeTabGroup?.activeTab)) return;
  const existing = groups?.all?.find(group => group.tabs.some(matches));
  return vscode.commands.executeCommand('vscode.openWith', doc.uri, previewEditor,
    { viewColumn: existing?.viewColumn ?? column, preview: false });
}

async function showMarkdownPreview(vscode, doc, column = documentColumn(vscode, doc)) {
  if (await hasNativeMarkdownPreview(vscode, doc)) return openNativeMarkdownPreview(vscode, doc, column);
  const editor = vscode.window.activeTextEditor;
  if (editor?.document === doc && (column == null || editor.viewColumn === column)) {
    await vscode.commands.executeCommand('markdown.showPreview', doc.uri, undefined, { locked: true });
  }
}

module.exports = { documentColumn, hasNativeMarkdownPreview, openNativeMarkdownPreview, showMarkdownPreview };
