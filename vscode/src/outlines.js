'use strict';

const path = require('node:path');
const fs = require('node:fs/promises');
const { sourceSnapshot, digest } = require('./navigation');
const { createContinuation, availability } = require('./annotationContinuation');
const { hostStoragePath } = require('./hostStorage');
const { outlineHtml } = require('./outlineHtml');
const { normalize, retainedTextTitle, retainedAtlasInput, savedSourceChoice } = require('./outlineAtlasBridge');
const { createOutlineCompanions } = require('./outlineCompanions');
const { createOutlineMessageHandler } = require('./outlineMessages');
const { registerOutlineCommands } = require('./outlineCommands');
const { registerOutlineImports } = require('./outlineImports');
const { createOutlineServiceApi } = require('./outlineServiceApi');

function registerOutlines({
  vscode,
  context,
  register,
  bridge,
  sourcePlugins,
  show,
  projectRoot,
  ordinaryEditor,
  choosePath,
  changed,
  artifactClients,
  askRetained,
  compareWithLean,
  recorder,
  onMaterial,
  checkDocument,
  readingDestination,
  handleDocumentUri,
  relocateRoute = async value => value,
}) {
  const panels = new Map();
  const retainedViews = new Map();
  const blockedStores = new Set();
  context.subscriptions.push({
    dispose() {
      for (const c of [...panels.values()]) c.panel.dispose?.();
      panels.clear();
    },
  });
  context.subscriptions.push(
    vscode.workspace.onDidCloseTextDocument(document => {
      if (document.isClosed) retainedViews.delete(document.uri.toString());
    })
  );

  let active;
  let busy = false;
  let focusSerial = 0;

  async function freezeReader(c) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        c.storageCheck = undefined;
        reject(new Error('Reader did not confirm its draft state. Keep its text and try again.'));
      }, 5000);
      c.storageCheck = value => {
        clearTimeout(timer);
        c.storageCheck = undefined;
        resolve(value);
      };
      c.panel.webview.postMessage({ type: 'storageCheck' });
    });
  }

  artifactClients?.push({
    async cancelFreeze() {
      for (const c of panels.values()) await c.panel.webview.postMessage({ type: 'storageRelease' });
    },
    async freeze(allowDirty = false) {
      if (busy) throw new Error('Wait for the current reader action before moving artifacts.');
      for (const c of panels.values()) {
        const dirty = await freezeReader(c);
        if (dirty && !allowDirty) {
          throw new Error(
            'Save the unsaved reader annotations before moving or opening an artifact directory. Your text is retained.'
          );
        }
      }
    },
    async release() {
      for (const c of panels.values()) {
        await c.panel.webview.postMessage({ type: 'storageRelease' });
        try {
          await send(c, await bridge({ method: 'outline_load', store: c.store, project_root: c.root, id: c.result.outline.id }));
        } catch (error) {
          await c.panel.webview.postMessage({ type: 'error', message: error.message, writesBlocked: true });
        }
      }
    },
  });

  const current = () => {
    const controller = panels.get(active);
    if (!controller) throw new Error('Retain a document as a source or open a saved source first.');
    return controller;
  };

  const request = (c, method, extra = {}) => ({
    method,
    store: c.store,
    project_root: c.root,
    id: c.result.outline.id,
    revision: c.result.revision,
    ...extra,
  });

  const writable = c => {
    if (c.result?.lifecycle?.state === 'trash') {
      throw new Error('Saved source is in Trash; restore it before editing.');
    }
    if (blockedStores.has(c.store)) {
      throw new Error(
        'Saved source writes are blocked after a failed or uncertain publication. ' +
          'Keep unsaved annotation text and reload the extension host before further private writes.'
      );
    }
  };

  async function locked(action) {
    if (busy) throw new Error('Wait for the current saved source action to finish.');
    busy = true;
    changed.fire();
    try {
      await vscode.commands.executeCommand?.('setContext', 'mrw.outlineBusy', true);
      return await action();
    } finally {
      busy = false;
      changed.fire();
      await vscode.commands.executeCommand?.('setContext', 'mrw.outlineBusy', false);
    }
  }

  function checkPublication(store, result) {
    if (result.blocked) {
      blockedStores.add(store);
      throw new Error(
        `Saved source publication failed: ${result.write_error}. Retained sources remain unchanged. ` +
          'The live view and unsaved annotation text are kept; reload before further private writes.'
      );
    }
  }

  async function storage(editor, root = undefined) {
    root ??= await projectRoot(editor);
    const home = hostStoragePath(vscode, context.storageUri);
    if (!home) throw new Error('Open a local workspace for private saved sources.');
    return { root, store: path.join(home, `outlines-${digest(root)}`) };
  }

  async function send(c, result, clearDraft, annotationSaved = false, deletedAnnotation) {
    checkPublication(c.store, result);
    c.result = result;
    try {
      c.notes = await bridge({ method: 'outline_notes', store: c.store, project_root: c.root, id: result.outline.id });
      c.noteError = null;
    } catch (error) {
      c.notes = null;
      c.noteError = error.message;
    }
    if (c.selected === undefined) c.selected = result.outline.regions.at(-1)?.id;
    c.panel.title = `Source: ${result.outline.source.bibliography.title || path.basename(result.outline.source.path)}`;
    const citationViews = {};
    const citationConfig = vscode.workspace.getConfiguration('mrw');
    const citationRoot = citationConfig.get('notesFolder', '');
    if (citationRoot && vscode.workspace.isTrusted !== false) {
      const cfg = {
        executable: citationConfig.get('citationExecutable', ''),
        bibliography: citationConfig.get('citationBibliography', ''),
        style: citationConfig.get('citationStyle', ''),
        source: citationConfig.get('citationSource', 'auto'),
        zoteroLibraries: citationConfig.get('citationZoteroLibraries', []),
        zoteroConnection: context.workspaceState.get('mrw.zotero.v1', {})?.connection,
        host: vscode.env.remoteName,
      };
      const cfgKey = JSON.stringify([citationRoot, cfg]);
      c.citationCache ||= new Map();
      if (c.citationCacheKey !== cfgKey) {
        c.citationCache.clear();
        c.citationCacheKey = cfgKey;
      }
      const citationsMod = require('./citations');
      for (const note of [...result.outline.annotations, ...result.outline.regions.flatMap(r => r.annotations)]) {
        if (!citationsMod.candidates(note.text).length) continue;
        const cacheKey = note.id + ':' + digest(note.text);
        if (c.citationCache.has(cacheKey)) {
          citationViews[note.id] = c.citationCache.get(cacheKey);
          continue;
        }
        try {
          citationViews[note.id] = await citationsMod.prepare({
            text: note.text,
            file: path.join(citationRoot, 'MRW-source-annotation.md'),
            root: citationRoot,
            configuration: cfg,
          });
        } catch (e) {
          citationViews[note.id] = { citations: {}, status: e.message };
        }
        if (c.citationCache.size >= 256) c.citationCache.clear();
        c.citationCache.set(cacheKey, citationViews[note.id]);
      }
    }
    await c.panel.webview.postMessage({
      type: 'outline',
      citationViews,
      model: result,
      selected: c.selected,
      clearDraft,
      annotationSaved,
      deletedAnnotation,
      proofsHidden: context.workspaceState.get('mrw.readerProofsHidden.v1', false) === true,
      diagramAppearance: context.workspaceState.get('mrw.diagramAppearance.v2', 'theme'),
      orgCapture: !!citationConfig.get('orgCaptureTemplate', ''),
      returnDestination: c.returnContext?.destination || readingDestination?.(c.returnContext?.location || null),
      reference: c.reference,
      readingFocus: c.readingFocus,
      continuations: c.notes?.continuations || [],
      continuationErrors: await availability(vscode, c.notes?.continuations || []),
      notes: c.notes?.links || [],
      noteTargets: c.notes?.targets || {},
      noteError: c.noteError,
      writesBlocked: blockedStores.has(c.store),
    });
    changed.fire();
    return result;
  }

  async function refresh(c) {
    return send(c, await bridge({ method: 'outline_load', store: c.store, project_root: c.root, id: c.result.outline.id }));
  }

  const lifecycle = require('./sourceLifecycle').sourceLifecycle({
    vscode,
    bridge,
    panels,
    refresh,
    freeze: freezeReader,
    storage,
    register,
    locked,
    choice: savedSourceChoice,
    block: location => blockedStores.add(location.store),
    writable: location => writable({ store: location.store }),
  });

  const continuation = createContinuation({
    vscode,
    bridge,
    show,
    refresh,
    publish: async (c, change) => {
      writable(c);
      let result;
      try {
        result = await bridge({
          method: 'outline_continue_note',
          store: c.store,
          project_root: c.root,
          id: c.result.outline.id,
          revision: c.notes.revision,
          change,
        });
      } catch (error) {
        if (error.code !== 'ACTION_REJECTED') blockedStores.add(c.store);
        throw error;
      }
      if (result.blocked) {
        blockedStores.add(c.store);
        throw Error(
          'Continuation publication failed: ' +
            result.write_error +
            '. The transfer can be recovered after reload. Do not paste again.'
        );
      }
      return refresh(c);
    },
  });

  async function writeMutation(c, change) {
    writable(c);
    let result;
    try {
      result = await bridge(request(c, 'outline_mutate', { change }));
    } catch (error) {
      if (error.code !== 'ACTION_REJECTED') blockedStores.add(c.store);
      throw error;
    }
    checkPublication(c.store, result);
    return result;
  }

  async function mutate(c, change, clearDraft) {
    const result = await writeMutation(c, change);
    const deleted = change.kind === 'remove_annotation' ? { region: change.region, id: change.id } : undefined;
    const saved = await send(c, result, clearDraft, change.kind === 'annotation', deleted);
    if (change.kind === 'annotation') vscode.window.setStatusBarMessage('MRW: Submitted note saved.', 6000);
    if (deleted) vscode.window.setStatusBarMessage('MRW: Reader note deleted.', 6000);
    return saved;
  }

  async function openDocument(c, artifact = null, pinned, viewColumn = vscode.ViewColumn.One, onOpened) {
    const result = pinned || (await bridge(request(c, 'outline_document', { artifact })));
    const uri = await show(
      artifact ? result.text : result.text.replace(/^\uFEFF/u, ''),
      artifact ? 'Retained artifact' : retainedTextTitle(c.result.outline),
      undefined,
      { viewColumn }
    );
    if (!artifact) {
      retainedViews.set(uri.toString(), {
        id: c.result.outline.id,
        revision: result.source_revision,
        textRevision: digest(normalize(result.text)),
      });
    }
    if (pinned) {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.document.uri.toString() !== uri.toString()) {
        throw new Error('The retained view lost focus; follow the reference again.');
      }
      const range = new vscode.Range(...pinned.start, ...pinned.end);
      if (!editor.document.validateRange(range).isEqual(range)) {
        throw new Error('Referenced retained range is unavailable.');
      }
      editor.selection = new vscode.Selection(range.start, range.end);
      editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    }
    // Publish the exact Return route when the selection is ready, before the
    // write lock and outer editor action finish their asynchronous cleanup.
    onOpened?.(uri);
  }

  async function navigate(c, extra) {
    const result = await bridge(request(c, 'outline_navigation', { region: null, context: null, statement: false, ...extra }));
    if (result.retained) return openDocument(c, null, result);
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(result.path));
    const version = document.version;
    const observed = await sourceSnapshot(result.path);
    if (
      document.isDirty ||
      document.version !== version ||
      observed.path !== result.path ||
      observed.revision !== result.source_revision ||
      digest(normalize(document.getText())) !== result.text_revision
    ) {
      throw new Error('Original source or editor content changed. The saved source was not remapped; open its retained source.');
    }
    const range = new vscode.Range(...result.start, ...result.end);
    if (!document.validateRange(range).isEqual(range)) throw new Error('The pinned source range is unavailable.');
    const editor = await vscode.window.showTextDocument(document, { preview: false, viewColumn: vscode.ViewColumn.One });
    if (document.version !== version || document.isDirty) {
      throw new Error('The source changed while opening; the pinned selection remains retained.');
    }
    editor.selection = new vscode.Selection(range.start, range.end);
    editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  }

  let messageHandler;

  async function display(result, store, root, reference = null, presentation = {}) {
    if (result.blocked) {
      blockedStores.add(store);
      throw new Error(`Saved source publication failed: ${result.write_error}. Reload before further private writes.`);
    }
    const id = result.outline.id;
    let c = panels.get(id);
    if (c && (c.store !== store || c.root !== root)) {
      throw new Error(
        'This saved source identity is already open in a different private-storage scope. Close that reader before opening this reference.'
      );
    }
    if (!c) {
      // Restart can leave a stale webview tab focused in the research group.
      // Beside would then keep creating additional empty editor groups.
      const column = [...panels.values()].find(p => p.panel.viewColumn)?.panel.viewColumn || vscode.ViewColumn.Two;
      const panel = vscode.window.createWebviewPanel('mrw.sourceOutline', 'Saved source', column, {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [],
      });
      c = { panel, result, store, root, selected: result.outline.regions.at(-1)?.id, pending: 0, disposed: false };
      panels.set(id, c);
      const disposables = [
        panel.webview.onDidReceiveMessage(value => {
          const action = () => messageHandler.message(c, value);
          return recorder?.operations &&
            [
              'ask_ai',
              'edit',
              'continue_annotation',
              'delete_annotation',
              'link_note',
              'reading_return',
              'render_diagram',
              'stacks_citation',
            ].includes(value?.type)
            ? recorder.operations.run('reader.' + value.type, action)
            : action();
        }),
        panel.onDidChangeViewState(event => {
          if (event.webviewPanel.active) active = id;
          if (event.webviewPanel.visible && !c.pending) void panel.webview.postMessage({ type: 'idle' });
        }),
      ];
      disposables.push(
        panel.onDidDispose(() => {
          c.disposed = true;
          c.storageCheck?.(false);
          c.returnContext?.release();
          panels.delete(id);
          if (active === id) active = undefined;
          for (const d of disposables.splice(0)) d?.dispose?.();
          changed.fire();
        })
      );
      // Trusted bundled code only: no source/annotation text enters this HTML.
      // Inline the nonce script so offline WSL use needs no resource fetch.
      try {
        const support = [];
        for (const name of [
          'media/markdown-it/markdown-it.js',
          'media/katex/katex.min.js',
          'media/katex/auto-render.min.js',
          'src/mathNegation.js',
          'src/annotationView.js',
          'src/atlasPreview.js',
        ]) {
          support.push(await fs.readFile(path.join(context.extensionPath, name), 'utf8'));
        }
        for (const name of ['sourceReader.js', 'sourceRendering.js']) {
          support.push(await fs.readFile(path.join(context.extensionPath, 'src', name), 'utf8'));
        }
        if (result.outline.published) {
          support.push(await fs.readFile(path.join(context.extensionPath, 'src/xyMatrix.js'), 'utf8'));
          support.push(await fs.readFile(path.join(context.extensionPath, 'src/stacksView.js'), 'utf8'));
        }
        const diagramStyle = await fs.readFile(path.join(context.extensionPath, 'media', 'diagram-theme.css'), 'utf8');
        const viewScript = await fs.readFile(path.join(context.extensionPath, 'src', 'outlineView.js'), 'utf8');
        if (c.disposed) return c;
        panel.webview.html = outlineHtml(viewScript, support, diagramStyle, {
          frameOrigins: result.outline.published?.online?.origins || [],
        });
      } catch (error) {
        panel.dispose?.();
        throw error;
      }
    } else {
      c.panel.reveal(c.panel.viewColumn);
    }
    c.returnContext?.release();
    c.returnContext = presentation.returnContext;
    c.reference = reference;
    if (reference) c.selected = reference.region;
    c.readingFocus = presentation.reading
      ? { serial: ++focusSerial, region: reference?.status === 'changed or removed' ? null : reference?.region || null }
      : undefined;
    active = id;
    onMaterial?.({ root: c.root, outline: id, region: c.selected });
    recorder?.record('navigation.source_open', {
      outline: id,
      region: c.selected,
      source_revision: result.outline.source.revision,
    });
    await send(c, result);
    return c;
  }

  const companions = createOutlineCompanions({
    vscode,
    context,
    register,
    bridge,
    request,
    storage,
    display,
    openDocument,
    send,
    writable,
    blockedStores,
    locked,
    current,
    askRetained,
    continuation,
    handleDocumentUri,
    relocateRoute,
  });

  messageHandler = createOutlineMessageHandler({
    vscode,
    context,
    bridge,
    request,
    writable,
    blockedStores,
    locked,
    send,
    refresh,
    mutate,
    openDocument,
    navigate,
    lifecycle,
    continuation,
    companions,
    compareWithLean,
    recorder,
    onMaterial,
    setActive: id => {
      active = id;
    },
  });

  const commands = registerOutlineCommands({
    vscode,
    register,
    bridge,
    request,
    storage,
    display,
    openDocument,
    send,
    refresh,
    mutate,
    writeMutation,
    writable,
    checkPublication,
    blockedStores,
    locked,
    current,
    retainedViews,
    ordinaryEditor,
    choosePath,
    checkDocument,
    lifecycle,
  });

  registerOutlineImports({
    vscode,
    register,
    bridge,
    sourcePlugins,
    request,
    storage,
    writable,
    blockedStores,
    display,
    locked,
    current,
    markdown: commands.markdown,
    chooseTarget: companions.chooseTarget,
    mutate,
  });

  return createOutlineServiceApi({
    vscode,
    context,
    bridge,
    panels,
    getActive: () => active,
    request,
    storage,
    display,
    openDocument,
    writable,
    blockedStores,
    locked,
    readingDestination,
    commands,
  });
}

module.exports = { registerOutlines, outlineHtml, normalize, retainedAtlasInput };
