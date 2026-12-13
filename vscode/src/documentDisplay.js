'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { digest, matchesTextPosition } = require('./navigation');
const { within, markdown } = require('./documentLinks');
const {
  documentColumn,
  hasNativeMarkdownPreview,
  openNativeMarkdownPreview,
  showMarkdownPreview,
} = require('./documentPresentation');
const { createDocumentPicker } = require('./documentPicker');

function createDocumentDisplay({
  vscode,
  scope,
  noteRefresh,
  notes,
  trackLocation,
  onMarkdown,
  onDisplayed,
  onNavigated,
  savedDocuments,
}) {
  function rememberRecentPosition(location = scope.state.lastLocation) {
    if (location) {
      void notes.rememberPosition(location.uri, () => location).catch(error => vscode.window.showErrorMessage(`MRW: ${error.message}`));
    }
  }

  async function repairSupersededDisplay() {
    // The host cannot cancel an already-issued open. A late completion must not
    // leave the editor on an obsolete destination after a newer open succeeded.
    const latest = scope.state.latestDisplay;
    if (latest) await display(latest.uri, latest.location, scope.getGeneration());
    return false;
  }

  async function display(uri, location, attempt, validate, { exactLocation = true, expectedPath } = {}) {
    let shownLocation;
    let positionUnavailable = false;
    const actual = await scope.check(uri);
    if (!scope.isCurrent(attempt)) return false;
    if (expectedPath && actual !== expectedPath) {
      throw Error('This recent document moved or now points elsewhere. Use Open Document to choose it again.');
    }
    validate?.();
    if (markdown(uri.fsPath)) {
      const doc = await vscode.workspace.openTextDocument(uri);
      if (!scope.isCurrent(attempt)) return false;
      validate?.();
      if (expectedPath && (await scope.canonical(uri)) !== expectedPath) {
        throw Error('This recent document moved or now points elsewhere. Use Open Document to choose it again.');
      }
      if (location && !matchesTextPosition(doc.getText(), location)) {
        if (exactLocation) {
          throw new Error('The exact document location changed. Open the current document and select the intended location again.');
        }
        // Reopen chooses a file. Its saved cursor is optional; it must not
        // prevent reading current text or be mistaken for an exact Return pin.
        location = undefined;
        positionUnavailable = true;
      }
      const version = doc.version;
      const previewDirectly = !location && (await hasNativeMarkdownPreview(vscode, doc));
      if (!scope.isCurrent(attempt)) return false;
      const column = documentColumn(vscode, doc);
      // Focusing a text editor makes any unlocked side preview follow it.
      // Open a reading tab directly unless we need to reveal an exact selection.
      const editor = previewDirectly
        ? vscode.window.visibleTextEditors?.find(item => item.document === doc)
        : await vscode.window.showTextDocument(doc, { preview: false, viewColumn: column });
      if (!scope.isCurrent(attempt)) return repairSupersededDisplay();
      if (version !== doc.version || doc.isClosed) {
        throw new Error('The document changed while opening. Follow its current link again.');
      }
      if (location) {
        const range = new vscode.Range(doc.positionAt(location.start), doc.positionAt(location.end));
        editor.selection = new vscode.Selection(range.start, range.end);
        editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
      }
      if (editor) shownLocation = scope.snapshot(doc, doc.offsetAt(editor.selection.start), doc.offsetAt(editor.selection.end));
      else if (scope.state.lastLocation?.uri === uri.toString() && matchesTextPosition(doc.getText(), scope.state.lastLocation)) {
        shownLocation = scope.state.lastLocation;
      } else {
        shownLocation = scope.snapshot(doc, 0, 0);
      }
      await onMarkdown(doc);
      if (!scope.isCurrent(attempt)) return repairSupersededDisplay();
      if (previewDirectly) await openNativeMarkdownPreview(vscode, doc, column);
      else await showMarkdownPreview(vscode, doc, editor.viewColumn);
      noteRefresh.start();
      if (version !== doc.version || doc.isClosed) {
        throw new Error('The document changed while opening. Follow its current link again.');
      }
    } else if (/\.pdf$/i.test(uri.fsPath)) {
      const readers = [];
      for (const extension of vscode.extensions?.all || []) {
        for (const editor of extension.packageJSON?.contributes?.customEditors || []) {
          if (
            editor.selector?.some(
              s =>
                typeof s.filenamePattern === 'string' &&
                path.matchesGlob(
                  (s.filenamePattern.includes('/') ? uri.fsPath : path.basename(uri.fsPath)).toLowerCase(),
                  s.filenamePattern.toLowerCase()
                )
            )
          ) {
            readers.push({ label: editor.displayName || editor.viewType, viewType: editor.viewType });
          }
        }
      }
      const reader =
        readers.length === 1
          ? readers[0]
          : readers.length
            ? await vscode.window.showQuickPick(readers, { title: 'Choose PDF reader' })
            : undefined;
      if (!scope.isCurrent(attempt)) return false;
      if (!reader) {
        if (readers.length) return false;
        const action = await vscode.window.showInformationMessage(
          'No installed PDF custom reader is available. MRW can ask the system reader to open this file; it cannot restore a PDF page.',
          'Open with system reader'
        );
        if (!scope.isCurrent(attempt) || action !== 'Open with system reader') return false;
        if (!(await vscode.env.openExternal(uri))) {
          throw new Error('The system reader could not open this PDF. Choose an available host reader.');
        }
      } else {
        await vscode.commands.executeCommand('vscode.openWith', uri, reader.viewType, { preview: false });
      }
    } else {
      await vscode.commands.executeCommand('vscode.open', uri, { preview: false });
    }
    if (!scope.isCurrent(attempt)) return repairSupersededDisplay();
    if (expectedPath && (await scope.canonical(uri)) !== expectedPath) {
      throw Error('This recent document moved or now points elsewhere. Use Open Document to choose it again.');
    }
    // Opening yields to editor work: validate the tracked origin again before
    // publishing either this display or the new Return destination.
    validate?.();
    scope.state.latestDisplay = { uri, location: shownLocation };
    scope.state.lastLocation = shownLocation;
    onDisplayed(uri);
    await notes.remember(uri, { opened: true, location: shownLocation }).catch(error => vscode.window.showErrorMessage(`MRW: ${error.message}`));
    if (positionUnavailable) {
      vscode.window.setStatusBarMessage?.('MRW: Opened the current document; the previous position no longer matches.', 8000);
    }
    return true;
  }

  async function open() {
    const attempt = scope.supersede();
    const invocation = scope.ordinaryUri();
    const session = createDocumentPicker(vscode, {
      initialFolder: () => {
        const configured = scope.configuredFolder();
        const folder = scope.getFolder();
        return typeof configured === 'string' && path.isAbsolute(configured)
          ? configured
          : folder?.uri
            ? vscode.Uri.parse(folder.uri).fsPath
            : vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
      },
      remoteName: vscode.env.remoteName,
      dirtyText: file => vscode.workspace.textDocuments?.find(d => d.uri.fsPath === file && d.isDirty && !d.isClosed)?.getText(),
      listSaved: savedDocuments ? token => savedDocuments.list(token, invocation) : undefined,
    });
    scope.setChooser(session);
    const choice = await session.result;
    scope.clearChooser(session);
    if (!choice || !scope.isCurrent(attempt)) return;
    if (choice.action === 'saved') return vscode.commands.executeCommand('mrw.openOutline');
    if (choice.action === 'saved-file') return savedDocuments.open(choice);
    let selected;
    let expected;
    if (choice.action === 'file') {
      const uri = vscode.Uri.file(choice.file);
      const currentFolder = await fs.realpath(choice.currentFolder);
      expected = await scope.canonical(uri);
      if (currentFolder !== choice.folder || !within(currentFolder, expected)) {
        throw new Error('The chosen note moved outside the browsing folder. Browse for its current location.');
      }
      selected = uri;
    } else {
      const choices = await vscode.window.showOpenDialog({
        title: 'Open original document in place',
        openLabel: 'Open Document',
        defaultUri: choice.currentFolder ? vscode.Uri.file(choice.currentFolder) : undefined,
        canSelectFiles: true,
        canSelectFolders: false,
        canSelectMany: false,
      });
      selected = choices?.[0];
    }
    if (!selected || !scope.isCurrent(attempt)) return;
    await scope.grant(selected, expected);
    if (await display(selected, undefined, attempt)) {
      scope.state.last = selected.toString();
      await scope.persist();
      await onNavigated();
    }
  }

  // Explicit companion selection grants one verified file, never its parent.
  // Reuse the document reader and exact Return pin, including dirty note text.
  async function openLinkedDocument(uri, from) {
    const attempt = scope.supersede();
    const pending = from ? { location: structuredClone(from) } : undefined;
    if (pending) scope.candidates.add(pending);
    try {
      const doc = pending && (await vscode.workspace.openTextDocument(vscode.Uri.parse(pending.location.uri)));
      if (pending) await scope.check(doc.uri);
      const validate = () => {
        if (pending) scope.validateOrigin(doc, pending);
      };
      validate();
      await scope.grant(uri);
      if (!(await display(uri, undefined, attempt, validate))) return false;
      if (pending) scope.state.origin = pending.location;
      scope.state.last = uri.toString();
      await scope.persist();
      await onNavigated();
      return true;
    } finally {
      if (pending) scope.candidates.delete(pending);
    }
  }

  async function returnToDocument() {
    if (!scope.state.origin) return false;
    const attempt = scope.supersede();
    const uri = vscode.Uri.parse(scope.state.origin.uri);
    if (await display(uri, scope.state.origin.fileOnly ? undefined : scope.state.origin, attempt)) {
      scope.state.last = uri.toString();
      await scope.persist();
    }
    return true;
  }

  function changed(e) {
    if (!e.contentChanges.length) return;
    const uri = e.document.uri.toString();
    if (
      scope.state.origin?.uri !== uri &&
      scope.state.lastLocation?.uri !== uri &&
      scope.state.latestDisplay?.location?.uri !== uri &&
      ![...scope.candidates].some(p => p.location.uri === uri)
    ) {
      return;
    }
    const revision = digest(e.document.getText());
    if (scope.state.latestDisplay?.location?.uri === uri) {
      scope.state.latestDisplay.location = trackLocation(scope.state.latestDisplay.location, e.contentChanges, revision);
    }
    if (scope.state.lastLocation?.uri === uri) {
      scope.state.lastLocation = trackLocation(scope.state.lastLocation, e.contentChanges, revision);
      rememberRecentPosition();
    }
    if (scope.state.origin?.uri === uri && !scope.state.origin.fileOnly) {
      scope.state.origin = trackLocation(scope.state.origin, e.contentChanges, revision);
    }
    for (const pending of scope.candidates) {
      if (pending.location.uri === uri && !pending.location.fileOnly) {
        pending.location = trackLocation(pending.location, e.contentChanges, revision);
      }
    }
    void scope.persist().catch(error => vscode.window.showErrorMessage(`MRW: ${error.message}`));
  }

  return {
    display,
    repairSupersededDisplay,
    open,
    openLinkedDocument,
    returnToDocument,
    changed,
    rememberRecentPosition,
  };
}

module.exports = { createDocumentDisplay };
