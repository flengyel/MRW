'use strict';

const model = require('./studyModel');
const documentStudy = require('./studyDocument');
const { trackLocation } = require('./readingOutline');
const { hash } = require('./studyHistory');

function createStudyDocumentCompat({ store, recorder, returnToDocument, send }) {
  function documentChanged(e) {
    if (!e.contentChanges.length) return;
    const uri = e.document.uri.toString();
    const revision = hash(e.document.getText());
    for (const s of store.studies.values()) {
      if (s.document?.uri !== uri) continue;
      const update = origin => (origin?.uri === uri ? trackLocation(origin, e.contentChanges, revision) : origin);
      if (s.documentContext) s.documentContext.origin = update(s.documentContext.origin);
      if (s.current?.documentReturn) s.current.documentReturn = update(s.current.documentReturn);
      if (s.solutionReview?.origin) s.solutionReview.origin = update(s.solutionReview.origin);
      for (const q of s.questions) {
        if (q.documentOrigin) q.documentOrigin = update(q.documentOrigin);
      }
      for (const link of s.problemLinks || []) link.origin = update(link.origin);
      store.schedule(s);
    }
  }

  function problemReturn(s) {
    return (
      (s.solutionReview?.open && s.solutionReview.origin) ||
      (s.current && (!s.current.finished || s.current.question.revision === s.problemRevision) && s.current.documentReturn) ||
      s.documentContext?.origin
    );
  }

  async function documentAction(s, m) {
    if (m.type === 'solution_review') {
      const q = store.eligible(s).find(item => item.revision === m.revision);
      if (!q) throw Error('Problem revision is unavailable.');
      documentStudy.review(s, q, recorder);
      await store.persist(s);
      await send(
        q.answer ? 'Solution review opened. No attempt or grade was created.' : 'No solution is attached. Choose Attach solution.'
      );
    } else if (m.type === 'solution_hide') {
      s.solutionReview = null;
      await store.persist(s);
      await send();
    } else if (m.type === 'solution_save') {
      const previous = store.eligible(s).find(item => item.revision === m.previous);
      if (!previous) throw Error('The solution’s problem revision is unavailable.');
      const q = model.question({ ...previous, answer: m.answer }, store.passagesFor(s), previous);
      if (q.revision !== previous.revision && !s.questions.some(old => old.revision === q.revision)) {
        if (s.questions.length >= 200) throw Error('This study holds at most 200 question revisions.');
        q.originalAnswer = structuredClone(previous.originalAnswer || previous.answer);
        previous.retired = true;
        s.questions.push(q);
        recorder.record('solution.save', {
          question: q.id,
          revision: q.revision,
          previous: previous.revision,
          snapshot: recorder.snapshot(q),
        });
      }
      const saved = store.eligible(s).find(old => old.revision === q.revision) || previous;
      documentStudy.review(s, saved, recorder);
      await store.finishForm(s, () => store.persistOwners(s));
      await send('Solution saved. Its correctness is not established.');
    } else if (m.type === 'document_return' || m.type === 'document_open') {
      if (!s.documentContext) throw Error('This study has no associated document location.');
      await store.persist(s);
      await recorder.flush();
      try {
        await returnToDocument(problemReturn(s), m.type === 'document_open');
        s.returnError = null;
        recorder.record('navigation.problem_return', {
          uri: s.document.uri,
          section: s.documentContext.origin.section,
          exact: m.type === 'document_return',
        });
        await store.persist(s);
      } catch (e) {
        s.returnError = 'The originating location is changed or missing: ' + e.message;
        await store.persist(s);
        await send(
          s.returnError + ' Saved work is preserved. Open the document without an exact location to navigate manually.'
        );
      }
    } else {
      return false;
    }
    return true;
  }

  return { documentChanged, problemReturn, documentAction };
}

module.exports = { createStudyDocumentCompat };
