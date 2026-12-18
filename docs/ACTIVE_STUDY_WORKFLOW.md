# Optional source study

Use optional source study when a selected passage would benefit from recorded
attempts, companion explanations, or scheduled recall. Source study is separate
from ordinary [document reading](READING_OUTLINE_WORKFLOW.md): opening a note or
following a link never creates a study, and you can always keep questions and
solutions in ordinary notes.

## Start a study and create questions

1. Select a saved passage in Markdown, LaTeX, or plain text and run **MRW: Study
   Current Material** (or choose **Study current material** in the retained
   reader, or **Study this claim** on a proof-graph claim with a retained
   citation).
   - Unsaved source edits, PDF extraction, and notebook state are outside this
     path.
   - An explicit editor selection takes precedence over the last reader passage,
     and switching tabs afterward keeps your selected source fixed.
2. Add questions in either of two ways:
   - **Write your own:** Choose **Enter a question** to write a question about a
     definition, hypothesis, missing step, argument, or application, with
     optional reference answer, hints, and author/origin attribution. Editing a
     question creates a new revision with fresh review state while preserving
     earlier revisions and observations.
   - **Import from Codex (manual clipboard):** Choose **Request questions from
     Codex** to copy the selected text, source revisions, and a question-object
     example. Paste into Codex, copy the returned JSON object, and choose
     **Import questions from clipboard**. Imports allow up to 10 questions, 4
     hints per question, and 256 KiB; changed source entries, unselected
     references, duplicate JSON keys, and unknown fields are rejected. Imported
     questions work offline and trigger no provider request or compiler run.
3. Choose **Add prerequisites…** whenever you need additional passages. MRW
   creates a separate context with those passages, preserves unfinished work in
   the preceding context, and excludes unrelated tabs.

### Try bundled study and reading examples

| Example (`Examples…`) | What it demonstrates |
| --- | --- |
| **Sums of odd integers** | Offline induction study with two practice questions. Its history is labeled `practice_demo`, separate from research use and test fixtures, preserving existing work. |
| **Operads from finite lists** | Notes on Chapter 1 of Heuts and Moerdijk. Use Contents to navigate from the list monad to the associative operad, [Render diagram](TIKZ_WORKFLOW.md#render-a-markdown-note) for TikZ figures, and **Annotate saved copy…** to comment on retained revisions. Reopening identical bundled text reuses the workspace's saved copy even after an extension update. |
| **Counting fibers in simplicial tensors** | Sphere-boundary calculations with Python blocks you run explicitly in a terminal; use **Annotate saved copy…** to comment on the displayed revision. |

## Attempts and continuation

1. Choose **Begin short block** or **Attempt** on a question.
2. Type your work—or select **Worked on paper**—and choose **Submit answer**.
   Each submission saves an immutable snapshot; **Submit revised work** adds
   another snapshot to the same unfinished attempt.
3. Report your outcome (**Unaided success**, **Completed with help**,
   **Unresolved**, or **Not assessed**) and whether you consulted the source
   before submitting. These are reader reports, not formal checks. To revise an
   outcome later, expand **Correct recorded outcome** and choose **Correct
   outcome** (each correction appends a revision). Unsubmitted choices survive
   pause and reopen.

### Concealment, pausing, and checkpoints

- **Source concealment:** Starting recall hides the source and reference answer
  inside the study view. Revealing either records possible exposure without
  claiming it was read, and later exposure never alters an earlier submission.
  MRW does not monitor other panes or applications, so report outside
  consultation explicitly.
- **Pause and resume:** Choose **Pause / save** to save work in progress, and
  run **MRW: Resume Study** later to restore your question and draft (one
  matching study opens directly; multiple matches open a picker). After
  recording an outcome or skipping, choose **Continue with revised work** for a
  linked assisted attempt, or **Next question** to start independently. Finish
  or skip an attempt before switching questions.
- **Draft checkpoints:** Drafts checkpoint separately per study and flush on
  Pause/save, close, and shutdown (abrupt termination can lose text written
  since the last checkpoint). Failed saves keep the draft open and report the
  error. Ordinary files, reader annotations, and proof-study files keep separate
  save/recovery paths. The [proof-study view](PROOF_STUDY_WORKFLOW.md) also
  offers **Questions and attempts** for its selected passages.

## Retain companion help

Use the manual clipboard handoff when you want ordinary explanatory prose
without a proof-graph JSON format:

1. Choose **Copy help request for Codex** to copy the selected source text and
   revisions, question, current draft, and latest submitted work (draft and
   submitted text are labeled separately, and MRW retains the outgoing request).
2. Paste into Codex, copy the reply, and choose **Paste companion response…**.
3. Review the prose and attribution, then choose **Retain response**.

- **Revisions and attribution:** MRW preserves the pasted original. Edited text
  defaults to Reader attribution, and **Edit response** creates a new revision.
  Retained help appears beside your work and returns on Resume.
- **Request association:** When an attempt has one request, MRW associates the
  reply automatically. With multiple requests, choose the matching request or
  leave it unassociated (changing an association preserves the prior version).
  Attribution and association are reader-supplied and do not authenticate the
  reply.
- **Pending drafts and limits:** Save or discard a pending response draft before
  opening another response (even if empty); a failed checkpoint leaves the draft
  editable. A study holds up to 64 responses/revisions and 200 help requests,
  with replies bounded to 64 KiB.
- **Exposure:** Previewing or revealing help before submission marks possible
  exposure for that submission without relabeling earlier work. Copying a
  request or retaining a reply does not prove help was used or useful.

## Review and effort

### Schedule spaced recall

1. Choose **Keep for spaced review** to enroll a recall question, then attempt
   it and record an outcome to establish its initial schedule. Choose **Retire**
   later to stop scheduling while preserving earlier work.
2. On a later session, run **MRW: Resume Study**. Studies with due reviews list
   first, followed by studies with an unfinished attempt or unresolved question
   saved for later (even outside the recent list).
3. Choose **Review due questions** to review scheduled items with answers
   concealed.

A study holds up to 200 question revisions; review history belongs to an exact
question and source revision, and blocks draw from selected sources plus
matching prerequisite passages.

| Setting | Default | Purpose |
| --- | --- | --- |
| `mrw.studyQuestions` | `3` | Maximum questions per short review block |
| `mrw.studyMinutes` | `5` | Target block duration in minutes (stops at attempt boundaries, never mid-answer) |
| `mrw.studyNewQuestions` | `1` | Maximum new questions introduced per block |

Use **Attempt** for a direct choice or **Start another block** to continue
without a compulsory catch-up queue.

Scheduling uses bundled `ts-fsrs` 5.4.2 with default parameters, default
retention, and fuzz disabled (`ts-fsrs/5.4.2:defaults:no-fuzz:adapter-2`). It
fits no parameters from your sessions. Only current, enrolled recall questions
with an explicit consultation report update the schedule: reader-confirmed
unaided recall maps to **Good**, and unresolved or help-dependent recall maps to
**Again**. Opening, rereading, skipping, interruption, missing assessment, AI
assessment, and application work do not update recall. Outcome corrections
recalculate affected intervals from original submission times without adding a
second review. Resulting intervals are scheduling estimates, not measures of
mathematical understanding or mental effort.

### Optional effort ratings

After an attempt, choose **Report effort** to record an optional 1–9 rating
(missing, declined, and unsampled ratings remain distinct). High reported effort
(7–9) paired with repeated difficulty can offer a smaller step, prerequisite,
worked example, or pause; high effort with success preserves the challenge.
Offers require reader-confirmed recall evidence and effort linked to that
attempt, and correcting the outcome withdraws or replaces unsupported offers
while preserving earlier records.

Long duration, focus changes, and missing ratings never produce a cognitive-load
diagnosis. AI assessments, application work, and unknown consultation stay
separate, and help offers use explicit Codex clipboard handoffs without altering
outcomes to force a review interval.

## History and export

Use **MRW: Resume Study**, **MRW: Inspect Study History**, and **MRW: Export
Study History…** from the Command Palette. Ordinary notes and the Lean tutorial
require no study record.

MRW records its own navigation, submissions, question/review decisions,
exposure, effort reports, help offers, cancellations, errors, operation times,
resumption, available source/question/attempt IDs, and software versions. It
does not record unrelated application activity or keystrokes, does not treat
focus-away time as active thinking, and keeps observed actions, reader reports,
AI assessments, and derived estimates distinct.

### Storage, sharing, and recovery

- **Private workspace storage:** Study checkpoints live in `active-studies-v1/`
  and immutable events/snapshots live in `study-history-v1/` inside host-local
  VS Code workspace storage (never in repository files or package resources).
  One local writer per workspace is supported.
- **Relocation:** Managed saved-source moves do not transfer study state; use
  [Move Workspace…](WORKSPACE_RELOCATION_DESIGN.md) to include private study
  state and history. Manual folder renaming and cross-machine study migration
  remain unsupported.
- **Optional shared history:** Run **Configure History…** to connect a
  Syncthing/SyncTrayzor-synced data directory for `History/` only (MRW imports
  and verifies private history first and preserves originals; active checkpoints
  and scheduling remain private). See [Shared usage history](USAGE_HISTORY.md).
- **Failure handling:** Recorder failures show a history gap and buffer events
  while keeping reading and drafts usable. Failed checkpoints are reported
  separately (keep the view open or copy your draft), and recovery preserves
  conflicting stored work without overwriting it. See the
  [active study design](ACTIVE_STUDY_DESIGN.md).

### Inspect and export

- **Inspect Study History:** Shows usage and study reports plus a sample of up
  to 100 events in session/sequence order.
- **Export Study History…:** Selects recorded sessions and writes a readable
  comparison or JSON export with linked submission, request, and help snapshots
  using native document creation/save (refusing overwrites). Supporting context
  outside the selection is labeled, unrelated sessions are excluded, and missing
  context is reported. Note that exports and connected history directories write
  personal history outside private storage.

Reports distinguish attempts, submitted revisions, and assessments with explicit
missing values and denominators, tracking delayed recall (at least one day),
help/exposure, navigation, pauses, errors, operation times, and review choices.
Corrections and later effort ratings stay linked to the original attempt with
their own dates and software versions. Comparisons across releases are
descriptive only, automated fixtures remain separate from reader observations,
and neither test counts nor study reports establish a learning benefit.

## Manage saved studies

Run **MRW: Archive Study** or **MRW: Delete Study…** from the Command Palette
and select the saved record. See
[Study lifecycle](STUDY_LIFECYCLE.md) for Archive, Restore, Trash, Undo, and
permanent deletion—none of these actions delete ordinary documents or shared
sources.
