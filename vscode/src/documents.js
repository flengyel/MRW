'use strict';

// Ordinary host documents have their own scope and return pin. No retained-store
// authority, source import, ordinary-file writer or persistent note index lives here.
const { markdown } = require('./documentLinks');
const { createNoteRefresh } = require('./noteRefresh');
const { createRecentNotes } = require('./recentNotes');
const { createObsidianNote } = require('./obsidianNotes');
const { createDocumentScope } = require('./documentScope');
const { createDocumentDisplay } = require('./documentDisplay');
const { createDocumentNavigation } = require('./documentNavigation');
const { createDocumentObsidian } = require('./documentObsidian');

function createDocuments({
  vscode,
  context,
  register,
  trackLocation,
  onMarkdown = async () => {},
  onDisplayed = () => {},
  onNavigated = async () => {},
  onNotesFolderChanged = () => {},
  resolveReferences,
  savedDocuments,
  sourcePlugins,
  followNotebookResult,
  followFromAtlas,
  obsidianNote = createObsidianNote,
}) {
  const scope = createDocumentScope({
    vscode,
    context,
    resolveReferences,
    onNotesFolderChanged,
  });

  const noteRefresh = createNoteRefresh({ vscode, context, check: scope.check, isNote: scope.isNote });
  const notes = createRecentNotes({
    vscode,
    context,
    folderRoot: scope.folderRoot,
    authorize: scope.check,
    eligible: uri => uri?.scheme === 'file' && /\.(md|markdown|pdf|txt|tex|org|rst|lean|ipynb)$/i.test(uri.fsPath),
  });

  const displayController = createDocumentDisplay({
    vscode,
    scope,
    noteRefresh,
    notes,
    trackLocation,
    onMarkdown,
    onDisplayed,
    onNavigated,
    savedDocuments,
  });

  const navigation = createDocumentNavigation({
    vscode,
    scope,
    display: displayController.display,
    repairSupersededDisplay: displayController.repairSupersededDisplay,
    onNavigated,
    sourcePlugins,
    followNotebookResult,
    followFromAtlas,
  });

  const obsidian = createDocumentObsidian({
    vscode,
    context,
    scope,
    display: displayController.display,
    onNavigated,
    obsidianNote,
  });

  register('mrw.newZettel', obsidian.newZettel);
  register('mrw.recentNotes', value =>
    obsidian.withNoteOrigin(
      value,
      async ({ attempt, pending, validate }) =>
        notes.recent({
          validate,
          openSelected: async (uri, expectedPath, position) => {
            // Recent entries record a location; they never grant access or redirect it.
            await scope.check(uri);
            validate();
            if (!(await displayController.display(uri, position, attempt, validate, { exactLocation: false, expectedPath }))) {
              return;
            }
            if (pending) scope.state.origin = pending.location;
            scope.state.last = uri.toString();
            await scope.persist();
            await onNavigated();
          },
        }),
      { optionalOrigin: true }
    )
  );
  register('mrw.copyDocumentLink', obsidian.copyLink);
  register('mrw.openDocumentInObsidian', obsidian.openInObsidian);
  register('mrw.openDocument', displayController.open);
  register('mrw.chooseNotesFolder', scope.chooseFolder);
  register('mrw.followDocumentLink', navigation.followAtCursor);
  register('mrw.showBacklinks', navigation.showBacklinks);

  const selectionChanged = vscode.window.onDidChangeTextEditorSelection?.(event => {
    const doc = event.textEditor?.document;
    const range = event.selections?.[0];
    if (!range || !doc || doc.isClosed || doc.uri.scheme !== 'file' || !markdown(doc.uri.fsPath)) return;
    const uri = doc.uri.toString();
    const version = doc.version;
    const readSelection = () =>
      doc.isClosed || doc.version !== version ? undefined : scope.snapshot(doc, doc.offsetAt(range.start), doc.offsetAt(range.end));
    if (uri !== scope.state.last) {
      if (event.textEditor === vscode.window.activeTextEditor) {
        void notes
          .rememberPosition(uri, readSelection, { verifyEntry: true })
          .catch(error => vscode.window.showErrorMessage(`MRW: ${error.message}`));
      }
      return;
    }
    scope.state.lastLocation = readSelection();
    if (scope.state.latestDisplay?.uri.toString() === scope.state.last) {
      scope.state.latestDisplay.location = scope.state.lastLocation;
    }
    displayController.rememberRecentPosition();
    void scope.persist().catch(error => vscode.window.showErrorMessage(`MRW: ${error.message}`));
  });
  if (selectionChanged) context.subscriptions.push(selectionChanged);

  register('mrw.reopenDocument', async () => {
    if (!scope.state.last) throw new Error('No document has been opened here. Use Open Document.');
    if (
      await displayController.display(vscode.Uri.parse(scope.state.last), scope.state.lastLocation, scope.supersede(), undefined, {
        exactLocation: false,
      })
    ) {
      await scope.persist();
    }
  });

  return {
    check: scope.check,
    grant: scope.grant,
    follow: navigation.follow,
    resolveAtlasNote: navigation.resolveAtlasNote,
    changed: displayController.changed,
    isNote: scope.isNote,
    openInObsidian: obsidian.openInObsidian,
    copyLink: obsidian.copyLink,
    handleUri: obsidian.handleUri,
    openLinkedDocument: displayController.openLinkedDocument,
    noteActions: obsidian.noteActions,
    watchNotes: noteRefresh.start,
    returnToDocument: displayController.returnToDocument,
    restoreLatest: displayController.repairSupersededDisplay,
    hasOrigin: () => !!scope.state.origin,
    supersede: scope.supersede,
  };
}

module.exports = { createDocuments };
