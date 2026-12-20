'use strict';

const fs = require('node:fs/promises');
const nodeFs = require('node:fs');
const path = require('node:path');
const { protectedText } = require('./navigation');

function createHostRuntime({ hostVscode, moveHost, moveSession, context, runBridge, StudyHistory }) {
  // Only MRW sees this facade; no instrumentation of other extensions' dialogs.
  const dialogs = new Set(['showInputBox', 'showQuickPick', 'showOpenDialog', 'showSaveDialog', 'showWarningMessage']);
  const nativeWindow = moveHost.guardWindow(hostVscode.window, moveSession);
  let recorder;

  const windowFacade = new Proxy(
    {},
    {
      get(_target, key) {
        const value = Reflect.get(nativeWindow, key, nativeWindow);
        if (!dialogs.has(key) || typeof value !== 'function') return value;
        return async (...args) => {
          const result = await value.apply(nativeWindow, args);
          if (result === undefined || (Array.isArray(result) && !result.length)) recorder?.operations.cancel();
          return result;
        };
      },
    }
  );

  const workspaceFacade = moveHost.hostFacade(hostVscode.workspace, {
    get(target, key) {
      const value = target[key];
      if (typeof value === 'function' && String(key).startsWith('onDid')) {
        return (fn, ...args) => value.call(target, moveSession.guardEvent(fn), ...args);
      }
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });

  const vscode = { ...hostVscode, workspace: workspaceFacade, window: windowFacade };
  const software = JSON.parse(nodeFs.readFileSync(path.join(context.extensionPath, 'media/build-info.json'), 'utf8'));
  const origin =
    context.extensionMode !== undefined && context.extensionMode === vscode.ExtensionMode?.Test
      ? 'automated_test'
      : context.extensionMode !== undefined && context.extensionMode === vscode.ExtensionMode?.Development
        ? 'developer_fixture'
        : 'production';

  recorder = new StudyHistory(
    path.join(context.storageUri?.fsPath || context.globalStorageUri?.fsPath || '/tmp/mrw-unavailable-storage', 'study-history-v1'),
    software,
    { origin, onGap: message => vscode.window.setStatusBarMessage?.('MRW: ' + message) }
  );
  if (context.globalStorageUri?.fsPath) {
    recorder.shared = new (require('./sharedHistory').SharedHistory)(
      path.join(recorder.directory, 'sharing-v1'),
      path.join(context.globalStorageUri.fsPath, 'history-host-v1'),
      {
        onStatus: message => {
          if (message) vscode.window.setStatusBarMessage?.('MRW: ' + message);
        },
      }
    );
  }
  context.subscriptions.push({
    dispose() {
      void recorder.close();
    },
  });

  const registered = [];
  const register = (name, action) => {
    registered.push(name);
    return context.subscriptions.push(
      vscode.commands.registerCommand(name, async (...args) => {
        try {
          if (!vscode.workspace.isTrusted) throw new Error('This action requires a trusted workspace.');
          if (['mrw.moveWorkspace', 'mrw.recoverWorkspaceMove'].includes(name)) {
            void recorder.init();
            return await recorder.operations.run(name, () => action(...args));
          }
          return await moveSession.run(async () => {
            void recorder.init();
            return await recorder.operations.run(name, () => action(...args));
          });
        } catch (error) {
          void vscode.window.showErrorMessage(`MRW: ${error.message}`);
        }
      })
    );
  };

  const rawBridge = async (request, options) => {
    if (!vscode.workspace.isTrusted) throw new Error('This action requires a trusted workspace.');
    await moveSession.ready;
    moveSession.assertWritable();
    const operation = 'bridge.' + request.method;
    const identity = {
      ...recorder.context,
      source_record: { outline: request.id, reference: request.reference, revision: request.source_revision || request.revision },
    };
    return recorder.operations.run(
      operation,
      () => runBridge(context.extensionPath, vscode.workspace.getConfiguration('mrw').get('pythonExecutable', 'python3'), request, options),
      identity
    );
  };

  async function choosePath(title, directory = false) {
    const choices = await vscode.window.showOpenDialog({
      title,
      canSelectMany: false,
      canSelectFiles: !directory,
      canSelectFolders: directory,
    });
    if (!choices) return undefined;
    if (choices[0].scheme !== 'file') throw new Error('Select a local file on the extension host.');
    return choices[0].fsPath;
  }

  function ordinaryEditor() {
    const editor = vscode.window.activeTextEditor;
    if (
      !editor ||
      editor.document.uri.scheme !== 'file' ||
      /\.(ipynb|pdf)$/i.test(editor.document.uri.path) ||
      protectedText(editor.document.getText())
    ) {
      throw new Error('Focus an ordinary text source or note. Use Inspect for retained records.');
    }
    return editor;
  }

  async function projectRoot(editor) {
    let folder = editor && vscode.workspace.getWorkspaceFolder(editor.document.uri);
    if (!folder) {
      const folders = vscode.workspace.workspaceFolders || [];
      if (folders.length === 1) folder = folders[0];
      else if (folders.length > 1) folder = await vscode.window.showWorkspaceFolderPick();
    }
    if (!folder || folder.uri.scheme !== 'file') throw new Error('Open a local project folder.');
    return fs.realpath(folder.uri.fsPath);
  }

  function registerCoverageTracking() {
    const refreshCoverage = () => {
      recorder.coverage = [
        ...registered.map(id => ({
          id,
          status: vscode.workspace.isTrusted ? 'available' : 'unavailable',
          prerequisites: /Zotero|Lean|Obsidian|Notebook|Emacs|runSelector|inspectSelector/.test(id)
            ? 'configuration/companion readiness unchecked'
            : 'entry point registered',
        })),
        ...[
          'ask_ai',
          'copy_companion',
          'capture_emacs',
          'edit',
          'continue_annotation',
          'delete_annotation',
          'link_note',
          'reading_return',
          'render_diagram',
          'stacks_citation',
        ].map(action => ({
          id: 'reader.' + action,
          status: 'available',
          prerequisites: 'reader must be open; action guards apply',
        })),
        ...[
          'inspect',
          'delete',
          'restore',
          'restore_all',
          'update_summary',
          'proposal',
          'edit',
          'ask',
          'stacks_page',
          'stacks_citation',
          'source',
          'published',
          'upstream',
        ].map(action => ({
          id: 'proofGraph.' + action,
          status: 'available',
          prerequisites: 'graph must be open; action guards apply',
        })),
        {
          id: 'bridge.document_render_diagram',
          status: 'available',
          prerequisites: 'Markdown preview render action; host TeX/bwrap unchecked',
        },
        { id: 'selector.playback', status: 'uninstrumented' },
        { id: 'study.typing', status: 'uninstrumented' },
      ];
      if (recorder.started) recorder.record('usage.coverage', { features: recorder.coverage }, 'observed_action', {});
    };
    refreshCoverage();
    for (const hook of [vscode.workspace.onDidChangeConfiguration, vscode.workspace.onDidGrantWorkspaceTrust]) {
      if (hook) context.subscriptions.push(hook.call(vscode.workspace, refreshCoverage));
    }
  }

  return {
    vscode,
    software,
    recorder,
    register,
    rawBridge,
    choosePath,
    ordinaryEditor,
    projectRoot,
    registerCoverageTracking,
  };
}

module.exports = { createHostRuntime };
