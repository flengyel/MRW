'use strict';

const path = require('node:path');
const { randomUUID } = require('node:crypto');
const model = require('./studyModel');
const scheduler = require('./studyScheduler');
const documentStudy = require('./studyDocument');
const files = require('./studyFiles');
const { hash } = require('./studyHistory');

const RECENT_KEY = 'mrw.lightStudy.recent.v1';

function createStudyStore({ context, recorder, io, home, lifecycle, send }) {
  let loaded = false;
  let loading;
  let queue = Promise.resolve();
  let saveTail = Promise.resolve();
  const dirty = new Set();
  const draftTimers = new Map();
  const durable = new Map();
  const studies = new Map();

  const stateOf = s => lifecycle.state(typeof s === 'string' ? s : s.id);
  const activeStudy = s => stateOf(s) === 'active';
  const recent = () => (context.workspaceState.get(RECENT_KEY) || []).filter(r => stateOf(r.id) === 'active');
  const identityRoot = root => context.mrwIdentityRoot?.(root) || root;
  const sourceKey = s =>
    s.sourceKey || hash(JSON.stringify({ root: identityRoot(s.root), sources: model.signature(s.passages) }));

  async function updateIndex() {
    const rows = [...studies.values()]
      .filter(activeStudy)
      .sort((a, b) => b.updated.localeCompare(a.updated))
      .slice(0, 30)
      .map(s => ({
        id: s.id,
        title: s.title,
        document: s.document?.uri,
        sources: s.passages.length,
        unfinished: !!s.current && !s.current.finished,
      }));
    await context.workspaceState.update(RECENT_KEY, rows);
  }

  function resumeChoices(now) {
    const recentIDs = new Set(recent().map(row => row.id));
    const rows = [];
    for (const study of studies.values()) {
      if (!activeStudy(study)) continue;
      // A shared question is listed under its owner. Document studies are read-only.
      const due = scheduler.scheduledReviews(study.document ? [] : study.questions, now);
      const unfinishedAttempt = Boolean(study.current && !study.current.finished);
      const unresolvedQuestion = typeof study.unresolved === 'string' && study.unresolved.trim() !== '';
      const unfinishedWork = unfinishedAttempt || unresolvedQuestion;
      if (!due.count && !unfinishedWork && !recentIDs.has(study.id)) continue;
      const description = [];
      if (due.count) description.push(due.count + ' due for spaced review');
      if (unfinishedAttempt) description.push('Unfinished attempt');
      if (unresolvedQuestion) description.push('Unresolved question');
      rows.push({
        label: study.title,
        id: study.id,
        description: description.join(' · '),
        earliest: due.earliest,
        unfinishedWork,
        updated: study.updated,
      });
    }
    return rows.sort(
      (a, b) =>
        a.earliest - b.earliest ||
        Number(b.unfinishedWork) - Number(a.unfinishedWork) ||
        b.updated.localeCompare(a.updated) ||
        a.id.localeCompare(b.id)
    );
  }

  function normalizeDrafts(s) {
    if (!s.formEpoch) {
      s.formEpoch = randomUUID();
      dirty.add(s.id);
    }
    if (s.formDraft && !s.formDraft.draftId) {
      s.formDraft.draftId = randomUUID();
      dirty.add(s.id);
    }
  }

  function clearForm(s) {
    s.formDraft = null;
    s.formEpoch = randomUUID();
  }

  async function finishForm(s, write) {
    const draft = s.formDraft;
    const epoch = s.formEpoch;
    clearForm(s);
    try {
      await write();
    } catch (e) {
      s.formDraft = draft;
      s.formEpoch = epoch;
      dirty.add(s.id);
      await send('Question draft kept after the failed save. ' + e.message);
      throw e;
    }
  }

  function enqueue(job) {
    const next = queue.then(job);
    queue = next.catch(() => {});
    return next;
  }

  function schedule(s) {
    dirty.add(s.id);
    clearTimeout(draftTimers.get(s.id));
    const timer = setTimeout(() => {
      draftTimers.delete(s.id);
      void enqueue(flushDirty).catch(e => recorder.failure(e));
    }, 600);
    timer.unref?.();
    draftTimers.set(s.id, timer);
  }

  function stopTimers() {
    for (const timer of draftTimers.values()) clearTimeout(timer);
    draftTimers.clear();
  }

  async function readOwner(id) {
    if (['deleted', 'deleting'].includes(stateOf(id))) throw Error('The linked study was deleted.');
    if (studies.has(id)) return studies.get(id);
    if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('Pending question owner identity is invalid.');
    let owner = JSON.parse(await io.readFile(path.join(home, id + '.json'), 'utf8'));
    if (context.mrwRebase) owner = context.mrwRebase(owner);
    if (owner.version !== 2 || owner.id !== id || !Array.isArray(owner.questions)) {
      throw new Error('Pending question owner is unavailable.');
    }
    durable.set(id, structuredClone(owner));
    normalizeDrafts(owner);
    studies.set(id, owner);
    return owner;
  }

  async function loadProblemOwners(s) {
    s.missingProblems = [];
    for (const link of s.problemLinks || []) {
      try {
        const owner = await readOwner(link.owner);
        if (owner.root !== s.root) throw Error('Associated problem belongs to another project.');
        if (!owner.questions.some(q => q.id === link.question && q.revision === link.revision)) {
          throw Error('Associated problem revision is unavailable.');
        }
      } catch (e) {
        s.missingProblems.push({ owner: link.owner, question: link.question, message: e.message });
        recorder.record('operation.error', { operation: 'problem.restore', message: e.message });
      }
    }
  }

  function passagesFor(s) {
    const pending = s.documentContext?.passage;
    return pending && !s.passages.some(p => p.reference === pending.reference) ? [pending, ...s.passages] : s.passages;
  }

  function eligible(s, inspection = false) {
    if (!inspection && !activeStudy(s)) return [];
    if (s.document) {
      const bank = [...s.questions];
      for (const link of s.problemLinks || []) {
        if (link.supersededBy || studies.get(link.owner)?.root !== s.root || (!inspection && !activeStudy(link.owner))) {
          continue;
        }
        const q = studies.get(link.owner)?.questions.find(item => item.id === link.question && item.revision === link.revision);
        if (q && !bank.some(old => documentStudy.sameQuestion(old, q))) bank.push(q);
      }
      return bank;
    }
    const pins = new Set(model.signature(s.passages).map(p => JSON.stringify(p)));
    const bank = [];
    for (const owner of studies.values()) {
      if (inspection || (!owner.document && owner.root === s.root && activeStudy(owner))) {
        for (const q of owner.questions) {
          if (
            q.references.every(ref => {
              const p = owner.passages.find(item => item.reference === ref);
              return p && pins.has(JSON.stringify(model.signature([p])[0]));
            })
          ) {
            bank.push(q);
          }
        }
      }
    }
    return bank;
  }

  function persist(s, patch = {}) {
    dirty.add(s.id);
    s.updated = new Date().toISOString();
    const snapshot = JSON.stringify({ ...s, ...patch }, null, 2) + '\n';
    const job = saveTail.then(async () => {
      try {
        await lifecycle.assertCurrent(s.id);
        const dest = path.join(home, s.id + '.json');
        await files.write(
          io,
          dest,
          context.mrwStore ? JSON.stringify(context.mrwStore(JSON.parse(snapshot)), null, 2) + '\n' : snapshot
        );
        durable.set(s.id, JSON.parse(snapshot));
        if (JSON.stringify(s, null, 2) + '\n' === snapshot) dirty.delete(s.id);
        await updateIndex();
      } catch (e) {
        recorder.failure(e);
        await send('Study save failed; keep this view open or copy your draft. ' + e.message);
        throw e;
      }
    });
    saveTail = job.catch(() => {});
    return job;
  }

  async function recoverOwners(s) {
    if (!s.pendingOwners?.length) return;
    // This checkpoint is the authority: outcome plus exact question-owner intent.
    // It precedes every owner write, including retries after interrupted saves.
    await persist(s);
    for (const intent of s.pendingOwners) {
      const owner = await readOwner(intent.owner);
      const index = owner.questions.findIndex(q => q.id === intent.question && q.revision === intent.revision);
      if (index < 0) throw new Error('Pending review question is unavailable; recovery is preserved.');
      const disk = JSON.parse(await io.readFile(path.join(home, owner.id + '.json'), 'utf8'));
      if (hash(JSON.stringify(disk)) !== hash(JSON.stringify(durable.get(owner.id)))) {
        throw new Error('Question owner changed after a pending write; recovery and the newer checkpoint are preserved.');
      }
      const current = hash(JSON.stringify(owner.questions[index]));
      const after = hash(JSON.stringify(intent.after));
      if (current === intent.before) {
        owner.questions[index] = structuredClone(intent.after);
        dirty.add(owner.id);
      } else if (current !== after) {
        throw new Error('Question changed after a pending review; both records are preserved for recovery.');
      }
      await persist(owner);
    }
    const completed = s.pendingOwners;
    s.pendingOwners = [];
    try {
      await persist(s);
    } catch (e) {
      s.pendingOwners = completed;
      dirty.add(s.id);
      throw e;
    }
    recorder.record(
      'review.recovery',
      {
        operations: completed.map(i => i.id),
        owners: completed.map(i => i.owner),
        meaning: 'Checkpointed derived question state reconciled exactly once.',
      },
      'derived_estimate',
      model.identity(s)
    );
  }

  async function reconcilePending() {
    for (const s of [...studies.values()]) await recoverOwners(s);
  }

  async function persistOwners(s) {
    const bank = new Set(eligible(s));
    s.pendingOwners ||= [];
    for (const owner of studies.values()) {
      if (owner === s) continue;
      for (const q of owner.questions.filter(item => bank.has(item))) {
        const before = durable.get(owner.id)?.questions.find(old => old.id === q.id && old.revision === q.revision);
        if (!before) throw new Error('Shared question lacks its preceding owner checkpoint.');
        if (hash(JSON.stringify(before)) === hash(JSON.stringify(q))) continue;
        dirty.add(owner.id);
        if (!s.pendingOwners.some(i => i.owner === owner.id && i.question === q.id && i.revision === q.revision)) {
          s.pendingOwners.push({
            id: randomUUID(),
            owner: owner.id,
            question: q.id,
            revision: q.revision,
            before: hash(JSON.stringify(before)),
            after: structuredClone(q),
          });
        }
      }
    }
    if (s.pendingOwners.length) await recoverOwners(s);
    else await persist(s);
  }

  async function flushDirty() {
    await reconcilePending();
    for (const id of [...dirty]) {
      const s = studies.get(id);
      if (s) await persist(s);
    }
    await saveTail;
  }

  async function restore() {
    if (!home) throw new Error('Open a folder to save study continuity.');
    await recorder.init();
    await io.mkdir(home, { recursive: true, mode: 0o700 });
    await lifecycle.load();
    // Recent is a disposable locator, not the inventory or deletion authority.
    // Read every study, including archived work and shared owners outside 30 recents.
    for (const name of await io.readdir(home)) {
      if (!/^[a-f0-9]{64}\.json$/.test(name)) continue;
      const id = name.slice(0, 64);
      if (['deleted', 'deleting'].includes(stateOf(id))) continue;
      let s = await files.json(io, path.join(home, name));
      if (context.mrwRebase) s = context.mrwRebase(s);
      if (s.version !== 2 || s.id !== id || !Array.isArray(s.questions) || !Array.isArray(s.passages)) {
        throw Error('Saved study is invalid; its files are preserved.');
      }
      durable.set(id, structuredClone(s));
      normalizeDrafts(s);
      studies.set(id, s);
    }
    await lifecycle.recover(studies);
    await updateIndex();
    for (const s of [...studies.values()]) await loadProblemOwners(s);
    loaded = true;
    try {
      await reconcilePending();
    } catch (e) {
      recorder.failure(e);
    }
  }

  function load() {
    if (loaded) return Promise.resolve();
    if (!loading) {
      loading = restore().catch(e => {
        loading = undefined;
        throw e;
      });
    }
    return loading;
  }

  return {
    studies,
    dirty,
    durable,
    stateOf,
    activeStudy,
    recent,
    identityRoot,
    sourceKey,
    updateIndex,
    resumeChoices,
    load,
    persist,
    eligible,
    normalizeDrafts,
    clearForm,
    finishForm,
    enqueue,
    schedule,
    stopTimers,
    reconcilePending,
    persistOwners,
    flushDirty,
    passagesFor,
    waitQueue: () => queue,
    waitSaveTail: () => saveTail,
  };
}

module.exports = { createStudyStore };
