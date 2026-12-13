'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const model = require('./studyModel');
const scheduler = require('./studyScheduler');
const { outlineHtml } = require('./outlineHtml');
const { StudyLifecycle } = require('./studyLifecycle');
const { hash } = require('./studyHistory');
const { createStudyStore } = require('./studyStore');
const { createStudyDocumentCompat } = require('./studyDocumentCompat');
const { createStudyHistoryExport } = require('./studyHistoryExport');
const { createStudyMessageHandlers } = require('./studyMessageHandlers');
const { createStudyLifecycleController } = require('./studyLifecycleController');

function registerActiveStudy({
  vscode,
  context,
  register,
  recorder,
  projectRoot,
  show,
  bridge,
  getCurrent,
  readPassage,
  followPassage,
  selectPrerequisites,
  loadExample,
  returnToDocument,
  io = fs,
}) {
  let active;
  let panel;
  const home = context.storageUri && path.join(context.storageUri.fsPath, 'active-studies-v1');
  const lifecycle = new StudyLifecycle(home, recorder, io);
  recorder.lifecycleDirectory = home;

  const store = createStudyStore({
    context,
    recorder,
    io,
    home,
    lifecycle,
    send: notice => send(notice),
  });

  const documentCompat = createStudyDocumentCompat({
    store,
    recorder,
    returnToDocument,
    send: notice => send(notice),
  });

  const historyExport = createStudyHistoryExport({
    vscode,
    store,
    recorder,
    show,
    io,
  });

  function syncContext() {
    if (active) recorder.setContext(model.identity(active));
  }

  async function send(notice = '') {
    if (!panel || !active) return;
    syncContext();
    const questions = store.eligible(active, !store.activeStudy(active));
    const dueCount = active.document || !store.activeStudy(active) ? 0 : scheduler.scheduledReviews(questions, Date.now()).count;
    await panel.webview.postMessage({
      type: 'active_study',
      deletedStudies: [...lifecycle.records.values()]
        .filter(r => ['deleted', 'deleting'].includes(r.state))
        .map(r => r.id),
      study: {
        ...active,
        lifecycle: lifecycle.get(active.id) || null,
        lifecycleStatus: store.stateOf(active),
        returnOrigin: documentCompat.problemReturn(active),
        passages: store.passagesFor(active),
        questions,
        dueCount,
      },
      gap: recorder.gap,
      notice,
      scheduler: scheduler.IDENTITY,
    });
  }

  function closeActivePanel() {
    active = undefined;
    recorder.setContext({});
    const old = panel;
    panel = undefined;
    old?.dispose();
  }

  const handlers = createStudyMessageHandlers({
    vscode,
    store,
    lifecycle,
    recorder,
    bridge,
    io,
    getActive: () => active,
    syncContext,
    send,
    startStudy,
    selectPrerequisites,
    followPassage,
    returnToDocument,
    documentAction: documentCompat.documentAction,
    inspect: historyExport.inspect,
    exportHistory: historyExport.exportHistory,
  });

  const lifecycleController = createStudyLifecycleController({
    vscode,
    store,
    lifecycle,
    recorder,
    io,
    guards: handlers.guards,
    getPanel: () => panel,
    getActive: () => active,
    closeActivePanel,
    open,
    send,
  });

  function receive(m) {
    // A lifecycle command waits for this explicit webview checkpoint while
    // holding the action queue. Resolving it here avoids a queue deadlock.
    if (m?.type === 'lifecycle_checkpoint') {
      lifecycleController.resolveCheckpoint(m);
      return Promise.resolve();
    }
    return store.enqueue(() => handlers.handleMessage(m));
  }

  async function open(s, reason) {
    if (active && active.id !== s.id) {
      await store.persist(active);
      recorder.record('source.change', {
        from: active.id,
        to: s.id,
        unfinished: !!active.current && !active.current.finished,
      });
    }
    if (['deleted', 'deleting'].includes(store.stateOf(s))) throw Error('This study was deleted.');
    active = s;
    syncContext();
    recorder.record(reason === 'resume' ? 'study.resume' : 'study.open', {
      restored_attempt: s.current?.id,
      has_draft: !!s.current?.draft,
    });
    if (!panel) {
      const created = vscode.window.createWebviewPanel(
        'mrw.proofStudy',
        'Study: ' + s.title,
        vscode.ViewColumn.Active || 1,
        { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] }
      );
      panel = created;
      const disposables = [
        created.onDidChangeViewState?.(e => {
          if (!active) return;
          recorder.record(e.webviewPanel.active ? 'navigation.study_return' : 'navigation.study_away', {
            exposure_opportunity: !!e.webviewPanel.active,
          });
        }),
        created.webview.onDidReceiveMessage(m => {
          const job = receive(m)
            .catch(async e => {
              await panel?.webview.postMessage({ type: 'study_error', message: e.message });
            })
            .finally(() => {
              if (!['draft', 'form_draft', 'report_draft', 'help_draft'].includes(m?.type)) {
                return panel?.webview.postMessage({ type: 'study_idle' });
              }
            });
          return job;
        }),
      ];
      disposables.push(
        created.onDidDispose(() => {
          store.stopTimers();
          if (active) {
            recorder.record('session.pause', { reason: 'study-view-closed' });
            store.dirty.add(active.id);
          }
          if (panel === created) panel = undefined;
          for (const d of disposables.splice(0)) d?.dispose?.();
          void store.enqueue(store.flushDirty).catch(e => recorder.failure(e));
        })
      );
      try {
        const support = await Promise.all(
          ['media/katex/katex.min.js', 'media/katex/auto-render.min.js', 'src/mathNegation.js', 'src/annotationView.js'].map(
            f => fs.readFile(path.join(context.extensionPath, f), 'utf8')
          )
        );
        const viewScript = await io.readFile(path.join(context.extensionPath, 'src/activeStudyView.js'), 'utf8');
        if (panel !== created) return;
        created.webview.html = outlineHtml(viewScript, support, '', { kind: 'study' });
      } catch (error) {
        created.dispose?.();
        throw error;
      }
    } else {
      panel.reveal();
    }
    panel.title = (s.document ? 'Saved work: ' : 'Study: ') + s.title;
    await send();
  }

  context.subscriptions.push({
    dispose() {
      panel?.dispose?.();
      panel = undefined;
    },
  });

  async function startStudy(passages, root, title, prepare) {
    await store.load();
    const created = model.createStudy(passages, store.identityRoot(root), title);
    const key = created.id;
    created.root = root;
    const matches = [...store.studies.values()].filter(s => store.sourceKey(s) === key);
    let s = matches.filter(store.activeStudy).sort((a, b) => b.updated.localeCompare(a.updated))[0];
    if (!s) {
      const retained = matches.find(item => ['archived', 'trashed'].includes(store.stateOf(item)));
      const deleted = [...lifecycle.records.values()].some(r => r.sourceKey === key);
      if (retained || deleted) {
        const choice = await vscode.window.showQuickPick(
          [
            ...(retained
              ? [{ label: 'Restore saved study', action: 'restore', description: retained.title + ' · ' + store.stateOf(retained) }]
              : []),
            { label: 'Start new study', action: 'new', description: 'Use a distinct identity for the same material.' },
          ],
          {
            placeHolder: retained
              ? 'This material has a ' + store.stateOf(retained) + ' study.'
              : 'The earlier study was deleted. Start new work explicitly.',
          }
        );
        if (!choice) return;
        if (choice.action === 'restore') {
          await lifecycleController.settle(retained);
          await lifecycleController.transition(retained, 'active');
          await open(retained, 'resume');
          return retained;
        }
        created.id = hash(key + ':' + randomUUID());
        created.sourceKey = key;
      }
      s = created;
      if (prepare) prepare(s);
    }
    store.normalizeDrafts(s);
    store.studies.set(s.id, s);
    await store.persist(s);
    await open(s, 'open');
    return s;
  }

  function registerQueued(name, fn) {
    register(name, (...args) => store.enqueue(() => fn(...args)));
  }

  registerQueued('mrw.archiveStudy', item => lifecycleController.changeStudy(item, 'archive'));
  registerQueued('mrw.restoreStudy', item => lifecycleController.changeStudy(item, 'restore'));
  registerQueued('mrw.deleteStudy', item => lifecycleController.changeStudy(item, 'trash'));
  registerQueued('mrw.permanentlyDeleteStudy', lifecycleController.permanentlyDelete);
  registerQueued('mrw.showArchivedStudies', () => lifecycleController.showStudies('archived'));
  registerQueued('mrw.showDeletedStudies', () => lifecycleController.showStudies('trashed'));

  register('mrw.studyCurrent', async supplied => {
    const editor = vscode.window.activeTextEditor;
    const invocation = editor && {
      editor,
      document: editor.document,
      version: editor.document.version,
      range: editor.selection,
    };
    const root = await projectRoot(editor);
    const selected = supplied?.reference ? await readPassage(supplied.reference, root) : await getCurrent(root, invocation);
    if (!selected) {
      throw new Error('Select a passage in the source reader, a cited graph claim, or ordinary saved text.');
    }
    return store.enqueue(() => startStudy([selected], root, selected.label));
  });

  registerQueued('mrw.openStudyExample', async () => {
    if (!loadExample) throw new Error('The offline example is unavailable in this host.');
    const { root, passage } = await loadExample();
    await store.load();
    const s = await startStudy([passage], root, 'Example: sums of odd integers', study => {
      study.practice = true;
      study.questions = require('./studyExample')
        .questions(passage.reference)
        .map(q => model.question(q, [passage]));
    });
    if (!s) return;
    recorder.record('example.open', { attribution: 'Codex companion (OpenAI)', license: 'CC0-1.0' });
    await store.persist(s);
    await send();
  });

  registerQueued('mrw.resumeStudy', async item => {
    await store.load();
    let id = item?.study;
    if (!id) {
      const choices = store.resumeChoices(Date.now());
      const picked =
        choices.length === 1
          ? choices[0]
          : await vscode.window.showQuickPick(choices, {
              placeHolder: 'Resume a study or return to questions due for spaced review',
            });
      id = picked?.id;
    }
    const s = store.studies.get(id);
    if (s && !store.activeStudy(s)) {
      throw Error('This study is ' + store.stateOf(s) + '. Use Show Archived Studies or Show Deleted Studies.');
    }
    if (s) await open(s, 'resume');
    else if (id) throw new Error('This study is unavailable; its history is preserved.');
  });

  registerQueued('mrw.inspectStudyHistory', historyExport.inspect);
  registerQueued('mrw.exportStudyHistory', historyExport.exportHistory);

  return {
    prepareMove: () =>
      store.enqueue(async () => {
        if (active) await lifecycleController.settle(active);
        await store.flushDirty();
        await store.waitSaveTail();
      }),
    start: (...args) => store.enqueue(() => startStudy(...args)),
    documentChanged: documentCompat.documentChanged,
    flush: async () => {
      store.stopTimers();
      await store.waitQueue();
      if (active) store.dirty.add(active.id);
      await store.flushDirty();
    },
    receive,
    get active() {
      return active;
    },
    hasRecent: () => store.recent().length > 0,
  };
}

module.exports = { registerActiveStudy };
