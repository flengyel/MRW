'use strict';

const path = require('node:path');
const { randomUUID } = require('node:crypto');
const model = require('./studyModel');
const documentStudy = require('./studyDocument');
const { digests } = require('./studyLifecycle');

function createStudyLifecycleController({
  vscode,
  store,
  lifecycle,
  recorder,
  io,
  guards,
  getPanel,
  getActive,
  closeActivePanel,
  open,
  send,
}) {
  let checkpoint;

  function resolveCheckpoint(m) {
    if (checkpoint && m.token === checkpoint.token && m.study === checkpoint.study) {
      checkpoint.resolve(m);
      checkpoint = undefined;
    }
  }

  async function checkpointView(s) {
    const panel = getPanel();
    if (!panel || !store.activeStudy(s)) return;
    const token = randomUUID();
    let timer;
    try {
      const response = new Promise((resolve, reject) => {
        checkpoint = { token, study: s.id, resolve };
        timer = setTimeout(
          () =>
            reject(
              Error('The study view did not finish saving its draft. Reopen the view and retry; no lifecycle change was made.')
            ),
          5000
        );
      });
      await panel.webview.postMessage({ type: 'checkpoint_study', study: s.id, token });
      const m = await response;
      if (m.present === false) {
        s.formEpoch = randomUUID();
        store.dirty.add(s.id);
        return;
      }
      guards.checkAttempt(s, m);
      guards.checkForm(s, m);
      guards.checkHelp(s, m);
      if (m.form && Buffer.byteLength(JSON.stringify(m.form)) > 64 * 1024) {
        throw Error('Question draft exceeds 64 KiB; keep or copy it before archiving.');
      }
      if (m.helpDraft && Buffer.byteLength(JSON.stringify(m.helpDraft)) > 96 * 1024) {
        throw Error('Response draft exceeds 96 KiB; keep or copy it before archiving.');
      }
      if (typeof m.draft === 'string' && Buffer.byteLength(m.draft) > 64 * 1024) {
        throw Error('Attempt draft exceeds 64 KiB; keep or copy it before archiving.');
      }
      if (typeof m.unresolvedDraft === 'string' && m.unresolvedDraft.length > 8192) {
        throw Error('Unresolved question exceeds 8192 characters; keep or copy it before archiving.');
      }
      guards.keepControls(s, m);
      if (m.form && Buffer.byteLength(JSON.stringify(m.form)) <= 64 * 1024) s.formDraft = structuredClone(m.form);
      if (s.current && !s.current.finished && typeof m.draft === 'string' && Buffer.byteLength(m.draft) <= 64 * 1024) {
        s.current.draft = m.draft;
        s.current.paper = !!m.paper;
      }
      // Also invalidate messages queued before a cancelled or failed action.
      s.formEpoch = randomUUID();
    } finally {
      clearTimeout(timer);
      checkpoint = undefined;
    }
  }

  async function settle(s) {
    await checkpointView(s);
    store.stopTimers();
    await store.flushDirty();
    await recorder.flush();
    if (recorder.gap) throw Error(recorder.gap);
  }

  async function transition(s, state) {
    await lifecycle.change(s.id, state, store.sourceKey(s));
    await store.updateIndex();
    recorder.record('study.' + state, { state }, 'observed_action', { study: s.id });
    await send(
      state === 'active'
        ? 'Study restored.'
        : state === 'archived'
          ? 'Study archived. Reviews are suspended.'
          : 'Study moved to Trash.'
    );
  }

  async function chooseStudy(item, states, prompt) {
    await store.load();
    if (item?.study) {
      const s = store.studies.get(item.study);
      if (!s || !states.includes(store.stateOf(s))) throw Error('This study is unavailable for that action.');
      return s;
    }
    const rows = [...store.studies.values()]
      .filter(s => states.includes(store.stateOf(s)))
      .map(s => ({ label: s.title, description: store.stateOf(s), study: s.id }));
    if (!rows.length) {
      await vscode.window.showInformationMessage('No studies in this list.');
      return;
    }
    const choice = await vscode.window.showQuickPick(rows, { placeHolder: prompt });
    return store.studies.get(choice?.study);
  }

  async function changeStudy(item, action) {
    const states = action === 'archive' ? ['active'] : action === 'restore' ? ['archived', 'trashed'] : ['active', 'archived'];
    const s = await chooseStudy(
      item,
      states,
      action === 'archive' ? 'Archive study' : action === 'restore' ? 'Restore study' : 'Move study to Trash'
    );
    if (!s) return;
    try {
      await settle(s);
      if (action === 'trash') {
        const choice = await vscode.window.showWarningMessage(
          'Move “' + s.title + '” to Trash?',
          {
            modal: true,
            detail:
              'Preserves its questions, drafts, attempts, responses, history and scheduling state for Undo or Restore. Reviews stop. Sources, annotations and ordinary files are unaffected.',
          },
          'Move to Trash'
        );
        if (choice !== 'Move to Trash') return;
      }
      const state = action === 'archive' ? 'archived' : action === 'restore' ? lifecycle.get(s.id)?.previous || 'active' : 'trashed';
      await transition(s, state);
      if (action === 'trash') {
        const token = lifecycle.get(s.id).epoch;
        // A notification must not hold the study action queue until dismissed.
        void vscode.window
          .showInformationMessage('Study moved to Trash.', 'Undo')
          .then(answer => {
            if (answer === 'Undo') {
              return store.enqueue(async () => {
                if (store.stateOf(s) === 'trashed' && lifecycle.get(s.id)?.epoch === token) {
                  await transition(s, lifecycle.get(s.id).previous || 'active');
                }
              });
            }
          })
          .catch(e => recorder.failure(e));
      }
    } finally {
      await send();
    }
  }

  function sharedTransfers(s) {
    const transfers = [];
    for (const other of store.studies.values()) {
      if (other === s || ['deleted', 'deleting'].includes(store.stateOf(other))) continue;
      const pins = new Set(model.signature(other.passages).map(p => JSON.stringify(p)));
      const questions = s.questions.filter(
        q =>
          (other.problemLinks || []).some(l => l.owner === s.id && l.question === q.id && l.revision === q.revision) ||
          documentStudy.sameQuestion(other.current?.question, q) ||
          (!other.document &&
            q.references.every(ref => {
              const p = s.passages.find(item => item.reference === ref);
              return p && pins.has(JSON.stringify(model.signature([p])[0]));
            }))
      );
      if (questions.length) transfers.push({ other, questions });
    }
    return transfers;
  }

  async function permanentlyDelete(item) {
    const s = await chooseStudy(item, ['trashed'], 'Permanently delete a study from Trash');
    if (!s) return;
    try {
      await settle(s);
      const scope = await recorder.deletionScope(s.id);
      const transfers = sharedTransfers(s);
      const candidates = digests(s, scope.snapshots);
      const others = [...store.studies.values()].filter(o => o !== s);
      const kept = digests(others, scope.retained);
      for (const { questions } of transfers) digests(questions, kept);
      await recorder.retainReferencedSnapshots(kept);
      const blobs = new Set(
        (
          await io.readdir(path.join(recorder.directory, 'snapshots')).catch(e => {
            if (e.code === 'ENOENT') return [];
            throw e;
          })
        )
          .filter(n => /^[a-f0-9]{64}\.json$/.test(n))
          .map(n => n.slice(0, 64))
      );
      const owned = [...candidates].filter(id => blobs.has(id));
      const shared = `${owned.filter(id => kept.has(id)).length} shared snapshots remain. `;
      const choice = await vscode.window.showWarningMessage(
        'Permanently delete “' + s.title + '”?',
        {
          modal: true,
          detail: `Removes this study’s ${s.questions.length} question revisions, attempts, drafts, responses, scheduling state, ${scope.events.length} history events and ${owned.filter(id => !kept.has(id)).length} unshared snapshots. ${transfers.length} other studies retain shared questions. ${shared}Shared sources, source annotations, ordinary files and other studies remain. Shared history batches are removed when their directory is available; deletion markers suppress late arrivals. Exports, backups and disconnected copies are outside this deletion. This cannot be undone.`,
        },
        'Permanently Delete'
      );
      if (choice !== 'Permanently Delete') return;
      // Retain exact shared question revisions in surviving owners before the
      // deletion intent. Retrying after interruption is harmless and preserves
      // current answers/cards; no recall observation is generated.
      for (const { other, questions } of transfers) {
        for (const q of questions) {
          if (!other.questions.some(old => documentStudy.sameQuestion(old, q))) {
            other.questions.push(structuredClone(q));
          }
        }
        other.problemLinks = (other.problemLinks || []).filter(
          l => !(l.owner === s.id && questions.some(q => q.id === l.question && q.revision === l.revision))
        );
        await store.persist(other);
      }
      await lifecycle.beginDelete(s.id, store.sourceKey(s), candidates);
      await getPanel()?.webview.postMessage({ type: 'study_deleted', study: s.id });
      if (getActive() === s) {
        // Remove local webview draft caches before disposing; none is a recovery
        // authority once the durable deletion intent exists.
        closeActivePanel();
      }
      store.dirty.delete(s.id);
      store.durable.delete(s.id);
      store.studies.delete(s.id);
      await store.updateIndex();
      await lifecycle.finishDelete(s.id, store.studies);
      await vscode.window.showInformationMessage('Study permanently deleted.');
    } catch (e) {
      if (['deleting', 'deleted'].includes(store.stateOf(s))) {
        store.dirty.delete(s.id);
        store.studies.delete(s.id);
        if (getActive() === s) {
          await getPanel()?.webview.postMessage({ type: 'study_deleted', study: s.id });
          closeActivePanel();
        }
        await store.updateIndex();
        throw Error(
          'Deletion is incomplete. Run Show Deleted Studies to retry cleanup, or reopen the workspace. ' + e.message
        );
      }
      throw e;
    } finally {
      await send();
    }
  }

  async function showStudies(state) {
    await store.load();
    await lifecycle.recover(store.studies);
    await store.updateIndex();
    const s = await chooseStudy(null, [state], state === 'archived' ? 'Archived studies' : 'Deleted studies (Trash)');
    if (!s) return;
    const action = await vscode.window.showQuickPick(
      [
        { label: 'Inspect study', action: 'inspect' },
        { label: 'Restore study', action: 'restore' },
        {
          label: state === 'trashed' ? 'Permanently delete study…' : 'Delete study…',
          action: state === 'trashed' ? 'permanent' : 'trash',
        },
      ],
      { placeHolder: s.title }
    );
    if (action?.action === 'inspect') await open(s, 'inspect');
    else if (action?.action === 'permanent') await permanentlyDelete({ study: s.id });
    else if (action) await changeStudy({ study: s.id }, action.action);
  }

  return { resolveCheckpoint, settle, transition, changeStudy, permanentlyDelete, showStudies };
}

module.exports = { createStudyLifecycleController };
