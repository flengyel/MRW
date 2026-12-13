'use strict';

const path = require('node:path');
const { randomUUID } = require('node:crypto');
const model = require('./studyModel');
const scheduler = require('./studyScheduler');
const help = require('./studyHelp');
const documentStudy = require('./studyDocument');

function createStudyMessageHandlers({
  vscode,
  store,
  lifecycle,
  recorder,
  bridge,
  io,
  getActive,
  syncContext,
  send,
  startStudy,
  selectPrerequisites,
  followPassage,
  returnToDocument,
  documentAction,
  inspect,
  exportHistory,
}) {
  const settings = () => {
    const c = vscode.workspace.getConfiguration('mrw');
    return {
      questions: c.get('studyQuestions', 3),
      minutes: c.get('studyMinutes', 5),
      newQuestions: c.get('studyNewQuestions', 1),
    };
  };

  function reportDraft(r) {
    return {
      outcome: ['unaided_success', 'help_dependent', 'unresolved', 'unassessed'].includes(r.outcome)
        ? r.outcome
        : 'unassessed',
      assessor: 'reader',
      consulted: [true, false, null].includes(r.consulted) ? r.consulted : null,
      correction: !!r.correction,
    };
  }

  function keepControls(s, m) {
    if (m.reportDraft && s.current && m.attempt === s.current.id) {
      s.current.reportDraft = reportDraft(m.reportDraft);
    }
    if (m.helpDraft && s.helpDraft && Buffer.byteLength(JSON.stringify(m.helpDraft)) <= 96 * 1024) {
      for (const key of ['text', 'author', 'origin']) {
        if (typeof m.helpDraft[key] === 'string') s.helpDraft[key] = m.helpDraft[key];
      }
      if (Object.hasOwn(m.helpDraft, 'request') && m.helpDraft.request !== s.helpDraft.request) {
        help.associate(s, s.helpDraft, m.helpDraft.request);
      }
    }
    if (typeof m.unresolvedDraft === 'string' && m.unresolvedDraft.length <= 8192) {
      s.unresolved = m.unresolvedDraft;
    }
    store.dirty.add(s.id);
  }

  function messageStudy(m) {
    const s = store.studies.get(m.study);
    if (!s) {
      throw new Error(
        ['deleted', 'deleting'].includes(store.stateOf(m.study))
          ? 'This study was deleted.'
          : 'Study identity is unavailable; no draft was redirected.'
      );
    }
    if (m.formEpoch !== s.formEpoch) throw Error('Study draft checkpoint changed; stale message rejected.');
    if (m.lifecycleEpoch !== lifecycle.get(s.id)?.epoch) throw Error('Study state changed; stale message rejected.');
    if (!store.activeStudy(s) && !['source', 'history', 'export', 'document_return', 'document_open'].includes(m.type)) {
      throw Error('Restore this study before changing it.');
    }
    return s;
  }

  function checkAttempt(s, m, expected = s.current?.id || null) {
    if (!Object.hasOwn(m, 'attempt') || m.attempt !== expected) {
      throw new Error('Attempt changed; the original work remains saved.');
    }
  }

  function checkForm(s, m) {
    if (m.formEpoch !== s.formEpoch) throw new Error('Question draft changed; stale message rejected.');
    const form = m.form;
    if (form !== undefined && form !== null) {
      if (typeof form.draftId !== 'string' || m.formDraftId !== form.draftId) {
        throw new Error('Question draft identity is unavailable.');
      }
      if (s.formDraft && s.formDraft.draftId !== form.draftId) {
        throw new Error('Retain or cancel the pending question draft first.');
      }
    } else if (
      s.formDraft
        ? m.formDraftId !== s.formDraft.draftId
        : m.formDraftId !== null && !(m.type === 'form_cancel' && typeof m.formDraftId === 'string')
    ) {
      throw new Error('Question draft identity changed.');
    }
  }

  function checkHelp(s, m, value = m.helpDraft) {
    const expected = s.helpDraft?.id || null;
    if (m.helpDraftId !== expected) throw new Error('Response draft changed; stale message rejected.');
    if (value && (!s.helpDraft || value.id !== expected || value.attempt !== s.helpDraft.attempt)) {
      throw new Error('Response draft identity changed.');
    }
  }

  function beginAttempt(s, q, reason) {
    if (s.current && !s.current.finished) {
      throw new Error('Record an outcome or skip before changing questions; Pause preserves unfinished work.');
    }
    if (s.helpDraft) throw new Error('Retain or discard the help response draft before starting another question.');
    if (s.formDraft) throw new Error('Save or cancel the question draft before starting another question.');
    store.clearForm(s);
    help.archive(s);
    s.helpVisible = [];
    s.problemRevision = q.revision;
    s.solutionReview = null;
    model.begin(s, q, reason, recorder);
    if (s.documentContext) s.current.documentReturn = structuredClone(s.documentContext.origin);
  }

  async function offerNext() {
    const s = getActive();
    if (s.current && !s.current.finished) throw new Error('Finish or skip this attempt first; Pause preserves it.');
    if (!s.block) s.block = model.block(settings());
    const bank = store
      .eligible(s)
      .filter(q => !s.document || (q.kept && ['definition', 'hypotheses', 'missing_step', 'argument'].includes(q.activity)));
    const now = Date.now();
    const candidates = s.block.dueOnly ? bank.filter(q => scheduler.scheduledDueAt(q) <= now) : bank;
    const decision = scheduler.select(candidates, s.block, now);
    if (decision.question) {
      beginAttempt(s, decision.question, decision.reason);
      await store.persist(s);
    } else {
      for (const q of store.eligible(s).filter(item => !item.retired)) {
        recorder.record('review.defer', { question: q.id, revision: q.revision, reason: decision.reason });
      }
      recorder.record('block.stop', { reason: decision.reason, completed: s.block.completed, block: s.block.id });
    }
    await send(
      decision.question
        ? ''
        : decision.reason === 'none-due'
          ? 'No question is due here. Add one, return to the source, or start another block.'
          : 'Block complete. Continue when you choose.'
    );
  }

  async function copyHelp(purpose, adaptation = null) {
    const s = getActive();
    const a = s.current;
    const latest = a?.submissions.at(-1);
    let submitted = null;
    if (latest) {
      try {
        await recorder.flush();
        submitted = JSON.parse(await io.readFile(path.join(recorder.directory, 'snapshots', latest.snapshot + '.json'), 'utf8'));
      } catch {
        /* Missing snapshot stays explicit in the handoff. */
      }
    }
    const q = store.eligible(s).find(item => item.revision === s.problemRevision);
    s.helpRequests ||= [];
    const scope = {
      ...s,
      passages:
        purpose === 'questions'
          ? store.passagesFor(s)
          : q
            ? s.passages.filter(p => q.references.includes(p.reference))
            : s.passages,
      ...(q && s.solutionReview?.open ? { reviewedProblem: q } : {}),
      ...(q && !documentStudy.sameQuestion(q, a?.question) ? { current: null, reviewedProblem: q } : {}),
    };
    let text = model.questionHandoff(scope, purpose, submitted);
    if (purpose !== 'questions') {
      const requestId = randomUUID();
      text +=
        '\n\nRequest association: ' +
        requestId +
        '\nAttempt: ' +
        (scope.current?.id || 'none') +
        '\nLatest submission: ' +
        (scope.current?.submissions.at(-1)?.event || 'none') +
        '\nReturn ordinary prose for explicit review and retention in MRW.';
      await vscode.env.clipboard.writeText(text);
      help.request(scope, purpose, text, recorder, adaptation, requestId);
      await store.persist(s);
    } else {
      await vscode.env.clipboard.writeText(text);
      recorder.record('handoff.copy', { purpose, snapshot: recorder.snapshot({ text }) });
    }
    await send('Handoff copied. Paste into Codex; then use Paste companion response here.');
  }

  async function handleMessage(m) {
    if (!m || typeof m !== 'object') return;
    if (m.type === 'ready') {
      await send();
      return;
    }
    const s = messageStudy(m);
    await lifecycle.assertCurrent(s.id);
    if (['form_draft', 'draft', 'report_draft', 'help_draft'].includes(m.type)) {
      if (m.type === 'help_draft') {
        checkAttempt(s, m, s.helpDraft?.attempt ?? null);
        checkHelp(s, m, m.response);
        keepControls(s, { helpDraft: m.response });
      } else {
        checkAttempt(s, m);
        if (m.type === 'form_draft') {
          checkForm(s, m);
          if (m.form !== null && Buffer.byteLength(JSON.stringify(m.form)) <= 64 * 1024) {
            s.formDraft = structuredClone(m.form);
          } else if (m.form !== null) {
            throw new Error('Question draft exceeds 64 KiB.');
          }
        }
        if (m.type === 'draft') {
          if (!s.current || s.current.finished || typeof m.text !== 'string' || Buffer.byteLength(m.text) > 64 * 1024) {
            throw new Error('This attempt no longer accepts draft changes.');
          }
          s.current.draft = m.text;
          s.current.paper = !!m.paper;
        }
        if (m.type === 'report_draft') {
          if (!s.current) throw new Error('No matching outcome draft.');
          s.current.reportDraft = reportDraft(m.report || {});
        }
      }
      store.schedule(s);
      return;
    }
    if (s !== getActive()) throw new Error('This study changed. Earlier work remains with its source.');
    checkAttempt(s, m);
    checkForm(s, m);
    checkHelp(s, m);
    // Retired document forms remain readable. Accept late draft checkpoints,
    // but never let a stale webview create questions, attempts or schedules.
    if (s.document && !['pause', 'source', 'history', 'export', 'document_return', 'document_open'].includes(m.type)) {
      // A previous renderer can bundle its latest prose with Save after cancelling
      // its debounce timer. Checkpoint that prose without performing the action.
      if (m.form || m.helpDraft || m.reportDraft || typeof m.draft === 'string' || typeof m.unresolvedDraft === 'string') {
        keepControls(s, m);
        if (m.form && Buffer.byteLength(JSON.stringify(m.form)) <= 64 * 1024) s.formDraft = structuredClone(m.form);
        if (typeof m.draft === 'string' && s.current && !s.current.finished && Buffer.byteLength(m.draft) <= 64 * 1024) {
          s.current.draft = m.draft;
        }
        await store.persist(s);
      }
      throw new Error('Document problem forms have been removed. Saved work remains available.');
    }
    if (['outcome', 'admit', 'retire', 'question_save', 'solution_save', 'problem_later', 'problem_unkeep'].includes(m.type)) {
      await store.reconcilePending();
    }
    if (m.type === 'adaptation' && m.offer !== s.current?.adaptation?.event) {
      throw new Error('This adaptation offer changed; the obsolete choice was rejected.');
    }
    if (m.type === 'effort_response' && m.offer !== s.current?.effortOffer?.id) {
      throw new Error('This effort offer changed; the response was not recorded.');
    }
    syncContext();
    keepControls(s, m);
    if (m.form !== undefined && m.form !== null && Buffer.byteLength(JSON.stringify(m.form)) <= 64 * 1024) {
      s.formDraft = structuredClone(m.form);
    }
    if (typeof m.draft === 'string' && s.current && !s.current.finished && Buffer.byteLength(m.draft) <= 64 * 1024) {
      s.current.draft = m.draft;
    }

    return recorder.operations.run('study.' + m.type, async () => {
      if (m.type === 'form_cancel') {
        recorder.operations.cancel();
        await store.finishForm(s, () => store.persist(s));
        await send();
      } else if (m.type === 'question_save') {
        if (s.current && !s.current.finished) throw new Error('Finish or skip the attempt before revising a question.');
        const previous = m.previous ? store.eligible(s).find(q => q.revision === m.previous) : null;
        const q = model.question(m.question, store.passagesFor(s), previous);
        if (previous && previous.revision === q.revision) {
          await store.finishForm(s, () => store.persistOwners(s));
          await send('Question unchanged.');
          return;
        }
        if (s.questions.some(old => !old.retired && old.revision === q.revision)) {
          await store.finishForm(s, () => store.persistOwners(s));
          await send('Question saved.');
          return;
        }
        if (s.questions.length >= 200) {
          throw new Error('This study holds at most 200 question revisions. Retain a separate study for further questions.');
        }
        if (previous) previous.retired = true;
        s.questions.push(q);
        s.problemRevision = q.revision;
        recorder.record(previous ? 'question.revise' : 'question.save', {
          id: q.id,
          revision: q.revision,
          previous: previous?.revision || null,
          snapshot: recorder.snapshot(q),
        });
        await store.finishForm(s, () => store.persistOwners(s));
        await send('Question saved. Keep for review is a separate choice.');
      } else if (m.type === 'import_questions') {
        let text = (await vscode.env.clipboard.readText()).trim();
        if (text.startsWith(String.fromCharCode(96).repeat(3))) {
          const found = /^\x60{3}(?:json)?\s*\n([\s\S]*?)\n\x60{3}\s*$/i.exec(text);
          if (!found) throw new Error('Copy the complete question JSON object or code block.');
          text = found[1];
        }
        const value = await bridge({
          method: 'study_questions_parse',
          text,
          sources: model.signature(store.passagesFor(s)),
        });
        const added = value.questions.map(item => model.question(item, store.passagesFor(s)));
        if (s.questions.length + added.length > 200) throw new Error('This study holds at most 200 question revisions.');
        s.questions.push(...added);
        recorder.record('question.import', { count: added.length, snapshot: recorder.snapshot(added) });
        await store.persist(s);
        await send('Questions imported. Choose one to begin; review admission stays optional.');
      } else if (await documentAction(s, m)) {
        // Handled by studyDocumentCompat.
      } else if (m.type === 'prerequisites') {
        const selected = await selectPrerequisites(s.root, s.passages);
        if (selected?.length) {
          await startStudy([...s.passages, ...selected], s.root, s.title);
          await send('Prerequisites added. Earlier unfinished work remains in the previous study.');
        } else {
          recorder.operations.cancel();
        }
      } else if (m.type === 'handoff') {
        await copyHelp(m.purpose || 'questions');
      } else if (m.type === 'help_paste') {
        help.assertReplaceable(s);
        const selected = store.eligible(s).find(q => q.revision === s.problemRevision);
        const scope = selected && !documentStudy.sameQuestion(selected, s.current?.question) ? { ...s, current: null } : s;
        s.helpDraft = help.paste(scope, await vscode.env.clipboard.readText());
        if (s.current && !s.current.finished) {
          s.current.helpExposures ||= [];
          s.current.helpExposures.push(s.helpDraft.id);
        }
        recorder.record('help.preview', {
          response: s.helpDraft.id,
          request: s.helpDraft.request,
          attempt: s.current?.id || null,
          after_submission: !!s.current?.submissions.length,
          meaning: 'Pasted response displayed for review; consultation and benefit unobserved.',
        });
        await store.persist(s);
        await send('Review the pasted response and its attribution, then retain it.');
      } else if (m.type === 'help_edit') {
        help.assertReplaceable(s);
        help.reveal(s, m.response, recorder);
        s.helpDraft = help.edit(s, m.response);
        await store.persist(s);
        await send();
      } else if (m.type === 'help_cancel') {
        await store.persist(s, { helpDraft: null });
        s.helpDraft = null;
        await send('Help draft discarded.');
      } else if (m.type === 'help_save') {
        const response = help.retain(s, m.response, recorder);
        // Retention and display share one checkpoint. A failed save keeps the live draft.
        help.reveal(s, response.id, recorder);
        await store.persist(s, { helpDraft: null });
        s.helpDraft = null;
        if (!response.event) {
          response.event = recorder.record(
            'help.retained',
            {
              response: response.id,
              attempt: response.attempt,
              request: response.request,
              adaptation: response.adaptation,
              snapshot: response.snapshot,
              original_snapshot: response.original.snapshot,
              previous: response.previous,
              author: response.author,
              origin: response.origin,
              association: response.association,
              meaning: 'Manually associated reply; origin and mathematics are not authenticated.',
            },
            'observed_action'
          ).id;
        }
        await send('Help retained.');
      } else if (m.type === 'help_show') {
        if (m.visible === false) s.helpVisible = (s.helpVisible || []).filter(id => id !== m.response);
        else help.reveal(s, m.response, recorder);
        await store.persist(s);
        await send();
      } else if (m.type === 'continue_attempt') {
        const previous = s.current;
        if (!previous?.finished) {
          throw new Error('Record an outcome or skip before starting a linked continuation. The current draft stays saved.');
        }
        if (s.helpDraft) throw new Error('Retain or discard the help response draft before starting a continuation.');
        if (s.formDraft) throw new Error('Save or cancel the question draft before starting a continuation.');
        help.archive(s);
        const shown = (s.helpVisible || []).filter(id => s.help?.some(h => h.id === id));
        const currentQuestion =
          store.eligible(s).find(q => q.id === previous.question.id && q.revision === previous.question.revision) ||
          previous.question;
        model.begin(s, currentQuestion, 'reader-requested continuation after feedback', recorder);
        s.current.documentReturn = previous.documentReturn;
        s.current.continues = previous.id;
        s.current.assistedContinuation = true;
        s.current.draft = previous.draft;
        s.current.paper = previous.paper;
        s.current.helpExposures = [...shown];
        const response = m.response || shown.at(-1) || null;
        const entry = s.help?.find(h => h.id === response);
        s.current.response = response;
        s.current.adaptationChoice = entry?.adaptation || null;
        recorder.record('attempt.continuation', {
          attempt: s.current.id,
          continues: previous.id,
          response,
          adaptation: entry?.adaptation || null,
          assisted_revision: true,
        });
        await store.persist(s);
        await send('Linked continuation started. Earlier work and outcome remain saved.');
      } else if (m.type === 'next') {
        await offerNext();
      } else if (m.type === 'continue_block') {
        if (s.current && !s.current.finished) throw Error('Finish or skip this attempt first; Pause preserves it.');
        if (s.helpDraft || s.formDraft) throw Error('Finish the pending draft before starting another block.');
        s.block = model.block(settings());
        if (m.dueOnly === true) s.block.dueOnly = true;
        recorder.record('block.start', { ...s.block, reason: 'reader-continued' });
        await offerNext();
      } else if (m.type === 'choose_question') {
        const q = store.eligible(s).find(item => item.revision === m.revision);
        if (!q || q.retired) throw new Error('Choose a current question revision.');
        if (!s.block) s.block = model.block(settings());
        beginAttempt(s, q, 'reader-selected; budget override');
        await store.persist(s);
        await send();
      } else if (m.type === 'submit') {
        model.submit(s, m.text, !!m.paper, recorder);
        await store.persist(s);
        await send('Submission saved. Compare with the source or report its outcome.');
      } else if (m.type === 'outcome') {
        model.outcome(s, m.report, recorder, store.eligible(s));
        if (m.report.correction) model.refreshAdaptation(s, await recorder.events(), recorder);
        const pending = s.current.reportDraft;
        s.current.reportDraft = null;
        try {
          await store.persistOwners(s);
        } catch (e) {
          s.current.reportDraft = pending;
          throw e;
        }
        await send('Outcome recorded.');
      } else if (m.type === 'skip') {
        if (s.current && !s.current.finished) {
          recorder.record('attempt.skip', { attempt: s.current.id });
          s.current.finished = true;
          s.block.completed++;
          await store.persist(s);
        }
        await send('Skipped; recall schedule unchanged.');
      } else if (['hint', 'answer', 'source_visibility'].includes(m.type)) {
        const a = s.current;
        if (!a) throw new Error('Begin a question first.');
        if (m.type === 'hint') {
          if (!Number.isSafeInteger(m.index) || !a.question.hints[m.index]) throw new Error('No such hint.');
          if (!a.hints.includes(m.index)) a.hints.push(m.index);
          recorder.record('attempt.hint', { attempt: a.id, index: m.index, after_submission: !!a.submissions.length });
        }
        if (m.type === 'answer') {
          a.answerVisible = true;
          recorder.record('attempt.answer', { attempt: a.id, after_submission: !!a.submissions.length });
        }
        if (m.type === 'source_visibility') {
          a.sourceVisible = !!m.visible;
          if (m.visible) a.sourceExposed = true;
          recorder.record('source.visibility', {
            attempt: a.id,
            visible: !!m.visible,
            meaning: 'exposure opportunity, not evidence of reading',
          });
        }
        await store.persist(s);
        await send();
      } else if (m.type === 'effort_offer') {
        const a = s.current;
        if (!a?.finished) throw new Error('Complete or skip the attempt before reporting effort.');
        if (!a.effortOffer) {
          const e = recorder.record('effort.offer', {
            attempt: a.id,
            wording: 'How much mental effort did that last attempt require?',
            wording_version: 1,
            scale: [1, 9],
            point: 'reader-request',
          });
          a.effortOffer = { id: e.id, disposition: 'no_response' };
        }
        await store.persist(s);
        await send();
      } else if (m.type === 'effort_response') {
        const a = s.current;
        if (!a?.effortOffer || a.effortOffer.disposition !== 'no_response') throw new Error('No unanswered effort offer.');
        if (m.rating !== null && (!Number.isInteger(m.rating) || m.rating < 1 || m.rating > 9)) {
          throw new Error('Choose 1–9 or decline.');
        }
        a.effortOffer.disposition = m.rating === null ? 'declined' : 'answered';
        a.effortOffer.rating = m.rating;
        recorder.record(
          'effort.response',
          { attempt: a.id, offer: a.effortOffer.id, disposition: a.effortOffer.disposition, rating: m.rating },
          'reader_report'
        );
        a.adaptation = model.adaptation(s, m.rating, await recorder.events(), a.id);
        if (a.adaptation) {
          a.adaptation.event = recorder.record('adaptation.offer', a.adaptation, 'derived_estimate').id;
        }
        await store.persist(s);
        await send();
      } else if (m.type === 'adaptation') {
        const a = s.current;
        if (!a?.adaptation?.choices.includes(m.choice) || m.offer !== a.adaptation.event) {
          throw new Error('Choose an offered adaptation.');
        }
        const choice = recorder.record(
          'adaptation.choice',
          { attempt: a.id, offer: a.adaptation.event, choice: m.choice, evidence: a.adaptation.evidence },
          'reader_report'
        );
        if (m.choice === 'pause') recorder.record('session.pause', { reason: 'reader-adaptation-choice' });
        else if (m.choice !== 'continue') await copyHelp(m.choice, choice.id);
        a.adaptation = null;
        await store.persist(s);
        await send(m.choice === 'pause' ? 'Paused. The original task is saved.' : 'Choice recorded.');
      } else if (m.type === 'admit' || m.type === 'retire') {
        const q = store.eligible(s).find(item => item.revision === m.revision);
        if (!q) throw new Error('Question revision not found.');
        if (m.type === 'admit' && q.activity === 'application') {
          throw Error(
            'Application problems are kept or scheduled for later work; choose a recall activity before admitting one to spaced review.'
          );
        }
        q.kept = m.type === 'admit';
        q.retired = m.type === 'retire';
        recorder.record(m.type === 'admit' ? 'review.admit' : 'review.retire', { question: q.id, revision: q.revision });
        await store.persistOwners(s);
        await send();
      } else if (m.type === 'unresolved') {
        if (typeof m.text !== 'string' || m.text.length > 8192) throw new Error('Keep the question within 8192 characters.');
        s.unresolved = m.text;
        s.unresolvedProblem = s.problemRevision || s.current?.question.revision || null;
        recorder.record('study.save', { snapshot: recorder.snapshot({ unresolved: s.unresolved }) });
        await store.persist(s);
        await send('Question saved for resumption.');
      } else if (m.type === 'pause') {
        recorder.record('session.pause', { attempt: s.current?.id });
        store.dirty.add(s.id);
        store.stopTimers();
        await store.flushDirty();
        await recorder.flush();
        await send('Paused. Resume returns to this question and draft.');
      } else if (m.type === 'source') {
        const p = store.passagesFor(s).find(item => item.reference === m.reference);
        if (!p) throw new Error('Choose a source in this study.');
        recorder.record('navigation.source', { reference: p.reference });
        if (p.kind === 'document_context') await returnToDocument(p.documentOrigin);
        else await followPassage(p.reference, s.root);
      } else if (m.type === 'history') {
        await inspect();
      } else if (m.type === 'export') {
        await exportHistory();
      }
    });
  }

  return {
    guards: { reportDraft, keepControls, messageStudy, checkAttempt, checkForm, checkHelp },
    handleMessage,
  };
}

module.exports = { createStudyMessageHandlers };
