'use strict';

const hostVscode = require('vscode');
const { runBridge } = require('./bridge');
const { StudyHistory } = require('./studyHistory');
const { createHostRuntime } = require('./hostRuntime');
const { createRecordViews } = require('./recordViews');
const { registerReturnMarkers } = require('./returnMarkers');
const { registerRecordReviewCommands } = require('./recordReviewCommands');
const { registerLeanStudy } = require('./leanStudy');
const { registerAssistance } = require('./assistance');
const { registerOutlines } = require('./outlines');
const { registerSourcePlugins } = require('./sourcePlugins');
const { registerReadingOutline, trackLocation } = require('./readingOutline');
const { registerProofGraph } = require('./proofGraph');
const { registerProofStudy } = require('./proofStudy');
const { registerAtlas } = require('./atlas');
const { registerActiveStudy } = require('./activeStudy');
const { createArtifactStorage } = require('./artifactStorage');

let deactivateAction = async () => {};

function activate(nativeContext) {
  const moveHost = require('./workspaceMoveHost');
  const moveSession = moveHost.session(hostVscode, nativeContext);
  const context = moveSession.context;

  if (moveSession.blocked) {
    moveHost.registerWorkspaceMove({
      vscode: hostVscode,
      context,
      session: moveSession,
      register: (id, fn) =>
        context.subscriptions.push(
          hostVscode.commands.registerCommand(id, async () => {
            try {
              return await fn();
            } catch (e) {
              void hostVscode.window.showErrorMessage(e.message);
            }
          })
        ),
    });
    void hostVscode.window.showWarningMessage('MRW workspace relocation needs attention. Run MRW: Recover Workspace Move.');
    return { extendMarkdownIt: md => md };
  }

  const runtime = createHostRuntime({ hostVscode, moveHost, moveSession, context, runBridge, StudyHistory });
  const { vscode, software, recorder, register, rawBridge, choosePath, ordinaryEditor, projectRoot } = runtime;

  // Welcome buttons disappear when a tree gains rows or a message. Keep this
  // native command view empty so document/study updates never replace buttons.
  context.subscriptions.push(
    vscode.window.registerTreeDataProvider('mrw.commands', {
      getChildren: () => [],
      getTreeItem: item => item,
    })
  );

  const changed = new vscode.EventEmitter();
  const artifactClients = [];
  const services = {};

  require('./workspaceSetup').registerWorkspaceSetup({
    vscode,
    register,
    registeredSources: moveSession.registeredSources,
    resolveDefault: moveSession.defaultWorkspace,
    beforeSwitch: async () => {
      if (moveHost.hasDirty(vscode)) throw Error('Save your unsaved documents before switching workspaces.');
      const settled = [];
      try {
        for (const client of artifactClients) {
          try {
            await client.freeze(false);
            settled.push(client);
          } catch (e) {
            await client.cancelFreeze?.();
            throw e;
          }
        }
        await services.study.prepareMove();
        await recorder.flush();
        if (recorder.gap) throw Error(recorder.gap);
      } finally {
        for (const client of settled) await client.release();
      }
    },
  });

  require('./historyCommands').registerHistory({ vscode, context, register, recorder });
  const artifactStorage = createArtifactStorage({ vscode, context, rawBridge });
  const bridge = artifactStorage.bridge;
  const recordViews = createRecordViews({ vscode, context, changed });
  const { show } = recordViews;

  const { review, numberInput } = registerRecordReviewCommands({
    vscode,
    register,
    bridge,
    recordViews,
    ordinaryEditor,
    choosePath,
  });

  registerReturnMarkers({
    vscode,
    context,
    register,
    projectRoot,
    ordinaryEditor,
    choosePath,
    changed,
    numberInput,
  });

  const assistanceRows = registerAssistance({
    vscode,
    context,
    register,
    bridge,
    show,
    projectRoot,
    changed,
    review,
    ordinaryEditor,
    choosePath,
    getReview: recordViews.getCurrentReview,
    artifactClients,
  });

  const sourcePlugins = registerSourcePlugins({ vscode, register, rawBridge });
  const correspondence = require('./correspondence').registerCorrespondence({
    vscode,
    context,
    register,
    bridge,
    rawBridge,
    projectRoot,
    artifactClients,
    show,
    choosePath,
  });

  const outlineRows = registerOutlines({
    sourcePlugins,
    vscode,
    context,
    register,
    bridge,
    show,
    projectRoot,
    changed,
    ordinaryEditor,
    choosePath,
    artifactClients,
    askRetained: assistanceRows.askRetained,
    compareWithLean: correspondence.begin,
    recorder,
    onMaterial: recordViews.onMaterial,
    checkDocument: uri => services.reading.checkFile(uri),
    readingDestination: location => services.reading.returnDestination(location),
    handleDocumentUri: async uri =>
      (await services.notebooks.handleUri(uri)) ||
      (await services.zotero.handleUri(uri)) ||
      services.reading.handleDocumentUri(uri),
    relocateRoute: moveSession.rebaseRoute,
  });
  services.outlines = outlineRows;

  services.reading = registerReadingOutline({
    vscode,
    context,
    register,
    followReference: outlineRows.followReference,
    compile: rawBridge,
    sourcePlugins,
    openBundledNote: outlineRows.openBundledNote,
    followNotebookResult: uri => services.notebooks.handleUri(uri, { showActions: false }),
    returnFromAtlas: () => services.atlas?.returnFromCapture(),
    followFromAtlas: editor => services.atlas.followFromCapture(editor),
    savedDocuments: outlineRows.savedDocuments,
    resolveReferences: outlineRows.resolveReferenceIdentities,
    onReturnChanged: outlineRows.updateReturnDestinations,
    onDocumentChange: event => services.study.documentChanged(event),
  });

  require('./companionTools').registerCompanionTools({
    vscode,
    register,
    openSimplicialFibers: services.reading.openSimplicialFibers,
  });
  require('./justification').registerJustification({
    vscode,
    context,
    register,
    bridge,
    rawBridge,
    projectRoot,
    reading: services.reading,
    show,
    artifactClients,
    recorder,
    selectPassages: root => outlineRows.selectStudyPrerequisites(root, []),
  });

  services.notebooks = require('./notebookResults').registerNotebookResults({
    vscode,
    context,
    register,
    bridge: rawBridge,
    show,
    recorder,
  });
  services.zotero = require('./zotero').registerZotero({
    vscode,
    context,
    register,
    reading: services.reading,
    show,
    onCancel: () => recorder.operations.cancel(),
  });

  registerLeanStudy({
    vscode,
    context,
    register,
    trackLocation,
    readingLocation: () => services.reading.currentLocation(),
    returnToDocument: location => vscode.commands.executeCommand('mrw.returnToReadingOutline', { retained: true, location }),
  });

  const openProofGraph = registerProofGraph({
    vscode,
    context,
    register,
    bridge: rawBridge,
    projectRoot,
    choosePath,
    show,
    askProof: assistanceRows.askProof,
    followPinned: outlineRows.followPinned,
    readPinned: outlineRows.readPinned,
    recorder,
    onMaterial: recordViews.onMaterial,
  });

  require('./selectorController').registerSelectorKernel({
    vscode,
    context,
    register,
    show,
  });

  const { checkFile } = services.reading;
  require('./readingOverview').registerReadingOverview({ vscode, context, register, bridge, projectRoot, checkFile });
  require('./bookSampler').registerBookSampler({
    vscode,
    context,
    register,
    bridge,
    projectRoot,
    checkFile,
    followPinned: outlineRows.followPinned,
    openDocument: services.reading.openLinkedDocument,
  });
  require('./mathNews').registerMathNews({ vscode, context, register, bridge, acquire: rawBridge, projectRoot, checkFile });

  services.atlas = registerAtlas({
    vscode,
    context,
    register,
    bridge: rawBridge,
    projectRoot,
    choosePath,
    openProofGraph,
    readPassage: outlineRows.studyPassage,
    compareWithLean: correspondence.begin,
    recorder,
    resolveAtlasNote: services.reading.resolveAtlasNote,
    retainAtlasSelection: outlineRows.retainAtlasSelection,
    openAtlasPassage: outlineRows.openAtlasPassage,
  });

  artifactStorage.registerCommands({ register, clients: artifactClients, projectRoot, changed });

  registerProofStudy({
    vscode,
    context,
    register,
    bridge: rawBridge,
    projectRoot,
    choosePath,
    selectPassages: outlineRows.selectStudyPassages,
    readPassage: outlineRows.studyPassage,
    recorder,
    startStudy: (...args) => services.study.start(...args),
  });

  services.study = registerActiveStudy({
    vscode,
    context,
    register,
    recorder,
    projectRoot,
    show,
    bridge: rawBridge,
    readPassage: outlineRows.studyPassage,
    followPassage: outlineRows.followPinned,
    returnToDocument: (origin, fileOnly) => services.reading.returnToStudy(origin, fileOnly),
    selectPrerequisites: outlineRows.selectStudyPrerequisites,
    loadExample: outlineRows.loadStudyExample,
    getCurrent: async (root, invocation) => {
      const editor = invocation?.editor;
      if (
        editor?.document.uri.scheme === 'file' &&
        !invocation.range.isEmpty &&
        !editor.document.uri.fsPath.endsWith('.mrw-proof.json') &&
        !editor.document.uri.fsPath.endsWith('.mrw-study.json')
      ) {
        return outlineRows.captureStudySelection(root, invocation);
      }
      const currentMaterial = recordViews.getCurrentMaterial();
      if (currentMaterial?.root === root && currentMaterial.reference) {
        return outlineRows.studyPassage(currentMaterial.reference, root);
      }
      if (currentMaterial?.root === root && currentMaterial.outline) {
        return outlineRows.currentStudyPassage(root);
      }
      return null;
    },
  });

  moveHost.registerWorkspaceMove({
    vscode,
    context,
    register,
    session: moveSession,
    clients: artifactClients,
    study: services.study,
    recorder,
    bridge: request =>
      runBridge(context.extensionPath, vscode.workspace.getConfiguration('mrw').get('pythonExecutable', 'python3'), request, {
        timeout: 300000,
      }),
  });

  runtime.registerCoverageTracking();
  deactivateAction = async () => {
    if (!moveSession.frozen) {
      await services.study.flush();
      await recorder.close();
    }
  };
  context.subscriptions.push(changed);
  void moveSession.restoreTabs().catch(e => vscode.window.showErrorMessage('MRW: ' + e.message));

  // Activation registers UI and checks local relocation authority. No source acquisition or network access.
  const inspection = require('./inspection').createInspection({
    version: software.version,
    scope:
      vscode.workspace.workspaceFile?.toString() ||
      vscode.workspace.workspaceFolders?.map(f => f.uri.toString()).join('|') ||
      'no-workspace',
    storageRoots: artifactStorage.inspectionRoots,
    usage: options => require('./featureInspection').featureUse(recorder, options),
  });
  return { extendMarkdownIt: services.reading.extendMarkdownIt, mrwInspection: inspection };
}

module.exports = { activate, deactivate: () => deactivateAction() };
