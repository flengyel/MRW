'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { digest, validTextPosition } = require('./navigation');
const { buildNoteIndex, within, markdown, DEFAULT_LIMITS } = require('./documentLinks');
const { windowsNoteFiles } = require('./noteFiles');

const KEY = 'mrw.documents.v1';

function createDocumentScope({ vscode, context, resolveReferences, onNotesFolderChanged }) {
  const identityRoot = value => context.mrwIdentityRoot?.(value) || value;
  const workspace = digest(
    JSON.stringify({
      host: os.hostname(),
      remote: vscode.env.remoteName || '',
      workspace: identityRoot(vscode.workspace.workspaceFile?.toString()),
      folders: (vscode.workspace.workspaceFolders || []).map(f => identityRoot(f.uri.toString())),
    })
  );
  const remembered = context.workspaceState.get(KEY);
  const saved = remembered?.workspace === workspace ? remembered : {};

  function validFolder(value) {
    if (
      !value ||
      typeof value.uri !== 'string' ||
      typeof value.canonical !== 'string' ||
      value.uri.length > 8192 ||
      value.canonical.length > 4096 ||
      !path.isAbsolute(value.canonical)
    ) {
      return false;
    }
    try {
      return vscode.Uri.parse(value.uri).scheme === 'file';
    } catch (_) {
      return false;
    }
  }

  let grants = Array.isArray(saved.grants)
    ? saved.grants.filter(g => typeof g.uri === 'string' && typeof g.canonical === 'string').slice(-100)
    : [];
  let folder =
    saved.folder && typeof saved.folder.uri === 'string' && typeof saved.folder.canonical === 'string'
      ? saved.folder
      : undefined;
  let recentFolders = Array.isArray(saved.recentFolders) ? saved.recentFolders.filter(validFolder).slice(0, 10) : [];
  let folderPublication = Promise.resolve();
  let publication = Promise.resolve();
  let generation = 0;
  let chooser;

  const pin = saved.origin;
  const state = {
    last: typeof saved.last === 'string' ? saved.last : undefined,
    lastLocation: undefined,
    origin:
      pin &&
      typeof pin.uri === 'string' &&
      (pin.fileOnly ||
        (/^[a-f0-9]{64}$/.test(pin.revision) &&
          Number.isSafeInteger(pin.start) &&
          Number.isSafeInteger(pin.end) &&
          pin.start >= 0 &&
          pin.end >= pin.start))
        ? pin
        : undefined,
    latestDisplay: undefined,
  };
  state.lastLocation = saved.location?.uri === state.last && validTextPosition(saved.location) ? saved.location : undefined;

  const candidates = new Set();
  context.subscriptions.push({ dispose: () => chooser?.cancel() });

  function supersede() {
    chooser?.cancel();
    return ++generation;
  }

  function isCurrent(attempt) {
    return attempt === generation;
  }

  function getGeneration() {
    return generation;
  }

  function setChooser(session) {
    chooser = session;
  }

  function clearChooser(session) {
    if (chooser === session) chooser = undefined;
  }

  function persist() {
    const value = {
      workspace,
      grants: [...grants],
      folder,
      recentFolders: [...recentFolders],
      last: state.last,
      origin: state.origin,
      location: state.lastLocation,
    };
    publication = publication.catch(() => {}).then(() => context.workspaceState.update(KEY, value));
    return publication;
  }

  async function canonical(uri) {
    if (uri?.scheme !== 'file') throw new Error('Choose a file on this extension host.');
    const actual = await fs.realpath(uri.fsPath);
    if (!(await fs.stat(actual)).isFile()) throw new Error('Choose a document file.');
    return actual;
  }

  function configuredFolder() {
    return vscode.workspace.getConfiguration?.('mrw').get('notesFolder', '') || '';
  }

  async function folderRoot() {
    const configured = configuredFolder();
    if (configured) {
      if (typeof configured !== 'string' || !path.isAbsolute(configured)) {
        throw new Error(
          'MRW: Notes Folder must be an absolute path on this extension host. In WSL use /mnt/c/… for a Windows folder.'
        );
      }
      const uri = vscode.Uri.file(configured);
      if (folder?.uri !== uri.toString()) {
        const actual = await fs.realpath(configured);
        if (!(await fs.stat(actual)).isDirectory()) throw new Error('MRW: Notes Folder must name a folder.');
        folder = { uri: uri.toString(), canonical: actual };
        await persist();
      }
    }
    if (!folder?.uri || !folder?.canonical) {
      throw new Error('Choose a notes folder with MRW: Choose Notes Folder. No parent folder is indexed automatically.');
    }
    const uri = vscode.Uri.parse(folder.uri);
    if (uri.scheme !== 'file') throw new Error('Choose the notes folder on this extension host again.');
    const actual = await fs.realpath(uri.fsPath);
    if (actual !== folder.canonical || !(await fs.stat(actual)).isDirectory()) {
      throw new Error('The selected notes folder moved or changed. Choose its current location.');
    }
    return actual;
  }

  async function check(uri, newFile = false) {
    if (uri.scheme !== 'file') throw new Error('Choose a file on this extension host.');
    const actual = newFile ? await fs.realpath(path.dirname(uri.fsPath)) : await canonical(uri);
    for (const f of vscode.workspace.workspaceFolders || []) {
      if (f.uri.scheme === 'file' && within(await fs.realpath(f.uri.fsPath), actual)) return actual;
    }
    const grantRecord = grants.find(g => g.uri === uri.toString());
    if (!newFile && grantRecord) {
      if (grantRecord.canonical !== actual) {
        throw new Error('This selected document now resolves to a different file. Choose its current location.');
      }
      return actual;
    }
    if ((folder || configuredFolder()) && within(await folderRoot(), actual)) return actual;
    throw new Error('This document is outside the selected scope. Use Open Document or Choose Notes Folder explicitly.');
  }

  async function grant(uri, expected) {
    const actual = await canonical(uri);
    if (expected && actual !== expected) {
      throw new Error('The chosen document changed while opening. Choose its current location.');
    }
    grants = [...grants.filter(g => g.uri !== uri.toString()), { uri: uri.toString(), canonical: actual }].slice(-100);
    await persist();
    return actual;
  }

  async function overlays(root) {
    const result = new Map();
    for (const doc of vscode.workspace.textDocuments || []) {
      if (doc.uri.scheme === 'file' && doc.isDirty && !doc.isClosed) {
        try {
          const actual = await fs.realpath(doc.uri.fsPath);
          if (within(root, actual)) result.set(actual, doc.getText());
        } catch (_) {
          /* Missing files remain errors, never substitutes. */
        }
      }
    }
    return result;
  }

  async function index(qualifyPublished = false, lookupId) {
    const root = await folderRoot();
    return vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: lookupId === undefined ? 'Reading selected notes folder' : 'Finding linked note',
        cancellable: true,
      },
      async (_progress, token) => {
        const catalogue =
          lookupId === undefined
            ? undefined
            : await windowsNoteFiles(root, { token, limits: DEFAULT_LIMITS, remoteName: vscode.env.remoteName });
        const result = await buildNoteIndex(root, { token, overrides: await overlays(root), lookupId, catalogue });
        if (qualifyPublished) {
          const nodes = [...result.files.values()]
            .flatMap(n => n.parsed.all)
            .filter(n => n.kind === 'reference' && !n.qualified_id);
          const references = [...new Set(nodes.map(n => n.reference))];
          if (references.length && resolveReferences && !token?.isCancellationRequested) {
            try {
              const resolved = await resolveReferences(references.slice(0, 256));
              const identities = new Map(resolved.entries.filter(e => e.qualified_id).map(e => [e.reference, e.qualified_id]));
              for (const node of nodes) {
                if (identities.has(node.reference)) node.qualified_id = identities.get(node.reference);
              }
              for (const entry of resolved.entries.filter(e => e.error)) {
                result.complete = false;
                result.errors.push({ code: 'legacy_reference', message: entry.error });
              }
            } catch (error) {
              result.complete = false;
              result.errors.push({ code: 'legacy_reference', message: error.message });
            }
          }
          if (references.length > 256 || (references.length && !resolveReferences)) {
            result.complete = false;
            result.errors.push({
              code: 'legacy_reference',
              message: 'Some older references lack a verified source-qualified identity; their prefix was not guessed.',
            });
          }
        }
        return result;
      }
    );
  }

  function snapshot(doc, start, end) {
    const revision = digest(doc.getText());
    return { uri: doc.uri.toString(), revision, start, end, initial: { revision, start, end } };
  }

  function validateOrigin(doc, candidate) {
    const location = candidate.location;
    if (location.fileOnly) return;
    if (!doc || doc.isClosed || location.invalid || digest(doc.getText()) !== location.revision) {
      throw new Error('The originating document location changed while opening. Select its current occurrence again.');
    }
  }

  function currentFolderUri() {
    const configured = configuredFolder();
    if (configured) return typeof configured === 'string' && path.isAbsolute(configured) ? vscode.Uri.file(configured) : undefined;
    return validFolder(folder) ? vscode.Uri.parse(folder.uri) : undefined;
  }

  async function selectedFolder(uri, expected) {
    if (uri?.scheme !== 'file') throw Error('Choose a notes folder on this extension host.');
    let actual;
    try {
      actual = await fs.realpath(uri.fsPath);
      if (!(await fs.stat(actual)).isDirectory()) throw Error('Not a folder');
    } catch (_) {
      throw Error(`Notes folder is unavailable: ${uri.fsPath}. Browse for its current location. The selected folder has not changed.`);
    }
    if (expected && actual !== expected) {
      throw Error(
        `Notes folder now resolves to a different location: ${uri.fsPath}. Browse to select it again. The selected folder has not changed.`
      );
    }
    return { uri: uri.toString(), canonical: actual };
  }

  async function pickerFolder(current) {
    // Resolve suggestions without granting scope or changing persisted state.
    // Always supply a default, so the host cannot reuse an unrelated file dialog.
    const locations = [
      current,
      ...recentFolders.map(f => vscode.Uri.parse(f.uri)),
      vscode.workspace.workspaceFolders?.[0]?.uri,
      vscode.Uri.file(os.homedir()),
    ];
    for (const uri of locations) {
      if (uri?.scheme !== 'file') continue;
      try {
        if ((await fs.stat(uri.fsPath)).isDirectory()) return uri;
      } catch (_) {
        /* Try the next explicit location. */
      }
    }
    return vscode.Uri.file(os.homedir());
  }

  function ordinaryUri() {
    return vscode.window.tabGroups?.activeTabGroup?.activeTab?.input?.uri || vscode.window.activeTextEditor?.document.uri;
  }

  function isNote(uri) {
    const root = configuredFolder() || folder?.canonical;
    return uri?.scheme === 'file' && markdown(uri.fsPath || '') && typeof root === 'string' && path.isAbsolute(root) && within(root, uri.fsPath);
  }

  async function chooseFolder() {
    const attempt = supersede();
    const current = currentFolderUri();
    const entries = [];
    if (current) {
      entries.push({
        label: path.basename(current.fsPath) || current.fsPath,
        description: 'Current',
        detail: current.fsPath,
        uri: current,
        canonical: folder?.uri === current.toString() ? folder.canonical : undefined,
      });
    }
    const seen = new Set(current ? [current.toString()] : []);
    for (const item of recentFolders) {
      if (seen.has(item.uri)) continue;
      seen.add(item.uri);
      const uri = vscode.Uri.parse(item.uri);
      entries.push({
        label: path.basename(uri.fsPath) || uri.fsPath,
        description: 'Recent',
        detail: uri.fsPath,
        uri,
        canonical: item.canonical,
      });
    }
    entries.push({
      label: 'Browse for notes folder…',
      action: 'browse',
      detail: 'Select an Obsidian vault or an ordinary notes folder. Files stay in place.',
    });
    const choice = await vscode.window.showQuickPick(entries, {
      title: 'Choose Notes Folder',
      placeHolder: current
        ? `Current notes folder: ${current.fsPath}`
        : 'Choose a notes folder for note links and backlinks.',
      matchOnDescription: true,
      matchOnDetail: true,
    });
    if (!choice || attempt !== generation) return;
    let uri = choice.uri;
    if (choice.action === 'browse') {
      const defaultUri = await pickerFolder(current);
      if (attempt !== generation) return;
      const choices = await vscode.window.showOpenDialog({
        title: 'Choose notes folder (Obsidian vault or ordinary folder)',
        openLabel: 'Use Notes Folder',
        defaultUri,
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: false,
      });
      uri = choices?.[0];
    }
    if (!uri || attempt !== generation) return;
    const selected = await selectedFolder(uri, choice.canonical);
    let previous;
    if (current) {
      try {
        previous = await selectedFolder(current, folder?.uri === current.toString() ? folder.canonical : undefined);
      } catch (_) {
        if (folder?.uri === current.toString()) previous = folder;
      }
    }
    // Serialize settings writes so a delayed older choice cannot overwrite a newer one.
    folderPublication = folderPublication.catch(() => {}).then(async () => {
      if (attempt !== generation) return;
      const configuration = vscode.workspace.getConfiguration?.('mrw');
      if (configuration?.update && configuredFolder() !== uri.fsPath) {
        await configuration.update('notesFolder', uri.fsPath, vscode.ConfigurationTarget.Workspace);
      }
      if (attempt !== generation) return;
      folder = selected;
      onNotesFolderChanged();
      const distinct = new Set();
      recentFolders = [selected, previous, ...recentFolders]
        .filter(item => {
          if (!validFolder(item) || distinct.has(item.canonical)) return false;
          distinct.add(item.canonical);
          return true;
        })
        .slice(0, 10);
      try {
        await persist();
      } catch (error) {
        throw Error(
          `Notes folder selected: ${uri.fsPath}. Folder history could not be saved: ${error.message}. Choose this folder again to retry.`
        );
      }
      if (attempt === generation) void vscode.window.showInformationMessage(`Notes folder: ${uri.fsPath}`);
    });
    return folderPublication;
  }

  return {
    state,
    candidates,
    getFolder: () => folder,
    supersede,
    isCurrent,
    getGeneration,
    setChooser,
    clearChooser,
    persist,
    canonical,
    configuredFolder,
    folderRoot,
    check,
    grant,
    index,
    snapshot,
    validateOrigin,
    currentFolderUri,
    ordinaryUri,
    isNote,
    chooseFolder,
  };
}

module.exports = { createDocumentScope };
