'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { within } = require('./documentLinks');
const { workspaceRoute } = require('./companionLinks');
const { makeNoteLink, parseNoteLink } = require('./noteLinks');
const { noteIdentity } = require('./noteIdentity');

function createDocumentObsidian({ vscode, context, scope, display, onNavigated, obsidianNote }) {
  async function noteActions(uri) {
    if (!scope.isNote(uri) || vscode.workspace.isTrusted === false) return {};
    const selected = scope.currentFolderUri();
    const folder = scope.getFolder();
    try {
      const root = await fs.realpath(selected.fsPath);
      if ((folder?.uri === selected.toString() && root !== folder.canonical) || !within(root, await scope.canonical(uri))) {
        return {};
      }
      const obsidian = (await fs.stat(path.join(root, '.obsidian')).catch(() => undefined))?.isDirectory() === true;
      const folders = vscode.workspace.workspaceFolders || [];
      const link = !!vscode.workspace.workspaceFile || (folders.length === 1 && folders[0].uri.scheme === 'file');
      return { obsidian, link };
    } catch (_) {
      return {};
    }
  }

  async function openInObsidian(value) {
    const selected = vscode.window.tabGroups?.activeTabGroup?.activeTab?.input?.uri || vscode.window.activeTextEditor?.document?.uri;
    const uri = value?.scheme ? value : selected || (scope.state.last && vscode.Uri.parse(scope.state.last));
    if (!uri || !scope.isNote(uri)) {
      throw new Error('Open a Markdown note in the selected notes folder before opening it in Obsidian.');
    }
    await scope.check(uri);
    const root = await scope.folderRoot();
    const actual = await scope.canonical(uri);
    if (!within(root, actual)) throw new Error('This note is outside the selected notes folder.');
    if (!(await fs.stat(path.join(root, '.obsidian')).catch(() => undefined))?.isDirectory()) {
      throw new Error('The selected notes folder is not an Obsidian vault. Choose its root folder.');
    }
    const configured = vscode.workspace.getConfiguration?.('mrw').get('obsidianVault', '') || '';
    const vault = configured || path.basename(root);
    if (typeof vault !== 'string' || vault.includes('/') || vault.includes('\\') || [...vault].some(c => c.charCodeAt(0) < 32)) {
      throw new Error('MRW: Obsidian Vault must be its name or vault ID.');
    }
    const relative = path.relative(root, actual).split(path.sep).join('/');
    const target = vscode.Uri.from({ scheme: 'obsidian', authority: 'vault', path: `/${vault}/${relative}` });
    const doc = vscode.workspace.textDocuments?.find(d => d.uri.toString() === uri.toString());
    if (doc?.isDirty) {
      void vscode.window.showInformationMessage(
        'This note has unsaved VS Code changes. Obsidian will open the saved file; the VS Code draft is preserved.'
      );
    }
    if (!(await vscode.env.openExternal(target))) {
      throw new Error('Obsidian could not be opened. Check that it is installed and its URI handler is registered.');
    }
    return true;
  }

  async function noteWorkspace() {
    const folders = vscode.workspace.workspaceFolders || [];
    if (!vscode.workspace.workspaceFile && (folders.length !== 1 || folders[0].uri.scheme !== 'file')) {
      throw new Error('Open a folder or save the workspace before copying a note link.');
    }
    const root = folders[0]?.uri.scheme === 'file' ? await fs.realpath(folders[0].uri.fsPath) : undefined;
    return workspaceRoute(vscode, root);
  }

  async function copyLink(value) {
    const selected = vscode.window.tabGroups?.activeTabGroup?.activeTab?.input?.uri || vscode.window.activeTextEditor?.document?.uri;
    const uri = value?.scheme ? value : selected || (scope.state.last && vscode.Uri.parse(scope.state.last));
    if (!uri || !scope.isNote(uri)) {
      throw new Error('Open a Markdown note in the selected notes folder before copying its MRW link.');
    }
    await scope.check(uri);
    const notes = await scope.folderRoot();
    const actual = await scope.canonical(uri);
    if (!within(notes, actual)) throw new Error('This note is outside the selected notes folder.');
    const link = makeNoteLink(
      { workspace: await noteWorkspace(), notes, file: path.relative(notes, actual).split(path.sep).join('/') },
      vscode.env.uriScheme || 'vscode'
    );
    const doc = await vscode.workspace.openTextDocument(uri);
    const label = `${noteIdentity(doc).label} — MRW`.replace(/\s+/gu, ' ').replace(/[\\[\]]/gu, '\\$&');
    await vscode.env.clipboard.writeText(`[${label}](${link})`);
    void vscode.window.showInformationMessage('Copied the link to this note in MRW.');
    return link;
  }

  async function handleUri(uri) {
    if (uri.path !== '/note') return false;
    if (vscode.workspace.isTrusted === false) {
      throw new Error('Open and trust the intended workspace before following the MRW note link.');
    }
    const value = uri.toString(true);
    const target = await (context.mrwRoute || (async x => x))(parseNoteLink(value, vscode.env.uriScheme || 'vscode'));
    const attempt = scope.supersede();
    const here = await noteWorkspace().catch(() => undefined);
    if (here !== target.workspace) {
      const choice = await vscode.window.showWarningMessage(
        `This note link belongs to ${target.workspace}. Open that workspace in a separate window, then run MRW: Open Link from Clipboard.`,
        'Copy Link and Open Workspace'
      );
      if (choice === 'Copy Link and Open Workspace' && scope.isCurrent(attempt)) {
        await vscode.env.clipboard.writeText(value);
        await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.parse(target.workspace), {
          forceNewWindow: true,
        });
      }
      return true;
    }
    const notes = await scope.folderRoot();
    if (notes !== target.notes) {
      throw new Error(
        'This note link belongs to a different notes folder. Select its vault root with MRW: Choose Notes Folder, then open the link again.'
      );
    }
    const destination = vscode.Uri.file(path.join(notes, target.file));
    await scope.check(destination);
    if (!within(notes, await scope.canonical(destination))) {
      throw new Error('This note resolves outside its linked notes folder.');
    }
    if (await display(destination, undefined, attempt)) {
      scope.state.last = destination.toString();
      await scope.persist();
      await onNavigated();
    }
    return true;
  }

  async function withNoteOrigin(value, action, { optionalOrigin = false } = {}) {
    const attempt = scope.supersede();
    const selected = value?.scheme ? value : scope.ordinaryUri();
    let uri = selected?.scheme === 'file' ? selected : undefined;
    // Opening a recent file does not require authorizing the pane it replaces.
    if (optionalOrigin && uri) {
      try {
        await scope.check(uri);
      } catch (_) {
        uri = undefined;
      }
    }
    const editor = vscode.window.activeTextEditor;
    const doc = uri && editor?.document.uri.toString() === uri.toString() ? editor.document : undefined;
    const pending = uri
      ? {
          location: doc
            ? scope.snapshot(doc, doc.offsetAt(editor.selection.start), doc.offsetAt(editor.selection.end))
            : { uri: uri.toString(), fileOnly: true },
        }
      : undefined;
    if (pending) scope.candidates.add(pending);
    const validate = () => {
      if (!scope.isCurrent(attempt)) throw Error('Another document action took precedence. Open the notes command again.');
      if (pending) scope.validateOrigin(doc, pending);
    };
    try {
      if (uri) await scope.check(uri);
      validate();
      return await action({ uri, attempt, pending, validate });
    } finally {
      if (pending) scope.candidates.delete(pending);
    }
  }

  let creatingNote = false;
  async function newZettel(value) {
    if (creatingNote) return;
    creatingNote = true;
    try {
      return await withNoteOrigin(value, async ({ pending, validate }) => {
        const root = await scope.folderRoot();
        const useObsidian =
          (
            await fs.stat(path.join(root, '.obsidian')).catch(error => {
              if (error.code === 'ENOENT') return undefined;
              throw error;
            })
          )?.isDirectory() === true;
        if (useObsidian) {
          await obsidianNote({
            vscode,
            root,
            validate: async () => {
              validate();
              if ((await scope.folderRoot()) !== root) throw Error('The notes folder changed. Use New Note again.');
            },
          });
          validate();
          if (pending) {
            scope.state.origin = pending.location;
            await scope.persist();
            await onNavigated();
          }
          return;
        }
        validate();
        const doc = await vscode.workspace.openTextDocument({ language: 'markdown' });
        validate();
        await vscode.window.showTextDocument(doc, { preview: false, viewColumn: vscode.ViewColumn.Beside });
        validate();
        if (doc && pending) {
          scope.state.origin = pending.location;
          await scope.persist();
          await onNavigated();
        }
        return doc;
      });
    } finally {
      creatingNote = false;
    }
  }

  return { noteActions, openInObsidian, copyLink, handleUri, withNoteOrigin, newZettel };
}

module.exports = { createDocumentObsidian };
