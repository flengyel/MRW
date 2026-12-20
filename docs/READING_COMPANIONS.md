# Book Sampler and Mathematics News

Both companions are optional and independently enabled per workspace via
**MRW: Book Sampler…** (`mrw.bookSampler.enabled`) and **MRW: Mathematics
News…** (`mrw.mathematicsNews.enabled`). Disabling either preserves its saved records.
[Reading overviews](READING_OUTLINE_WORKFLOW.md#outline-a-book-chapter-or-paper)
work with both companions turned off.

## Draw from your books

1. Open a saved Markdown or LaTeX work and choose **MRW: Book Sampler… → Index
   a book or chapter…** (use the active document, a selected portion, or pick a
   file; optionally enter an edition or printing). MRW extracts named
   definitions and results within that scope.
2. Run **Draw a definition or theorem…**, pick one or more work revisions, and
   choose **Definitions**, **Theorems** (including lemmas, propositions, and
   corollaries), or **Both**. Every eligible entry has equal draw probability;
   each sample displays its statement, work, edition, revision, and locator.
3. Choose **Draw again** to redraw from the same selection, **Open in context**
   to view the retained source (with **Return to Book Sample**), or **Copy
   passage link** / **Insert link in note…** to cite the exact passage in a
   Markdown note in the same project.

### Correct entries and reindex

Choose **Correct an indexed entry…** to change an entry's kind, or select the
intended span in the retained source revision first to adjust its bounds.
Reindexing the same revision preserves corrections; editing the source file
creates a separate revision in the work picker (identified by edition,
filename, and digest) while keeping earlier citations pinned.

### PDFs

Choose **Add a PDF passage…**, select the PDF, enter `edition | page`, supply a
title, and use either your active editor selection or a pasted transcription
containing the complete statement, hypotheses, and notation. Drawn samples
label the text as a reader transcription with its recorded page; choose **Open
recorded PDF** to open the file in your PDF viewer and navigate to that page.
Saved transcriptions stay readable even if the PDF moves or changes.

### Book Sampler limits

- Indexes only explicitly selected files: up to **4,096 statements** across
  **128 work revisions** per project (**1,024 statements** per import).
- Recognizes documented Markdown and LaTeX forms; scanned pages, unmarked
  definitions, and cross-file TeX definitions may require explicit selection.
  See [Generating a Mathematical Atlas](PROOF_OUTLINES.md#generating-a-mathematical-atlas).

## Read your feeds

1. Choose **MRW: Mathematics News… → Add Feed…** and enter the HTTPS URL of a
   journal, preprint, society, or seminar feed (UTF-8 RSS 2.0 or Atom).
2. Run **Refresh Feeds** to fetch updates, then select a feed to browse its
   latest successful headlines. Entries match by feed entry ID (or original
   link) so corrected headlines replace older versions on refresh, while failed
   feeds retain their last successful headlines without blocking other feeds.
3. Select a headline to **Open original** in your browser (keeping your VS Code
   note open), **Copy citation**, or **Insert citation in note…** (preserving
   publication and event start dates separately when supplied).

### Mathematics News limits

- Keeps up to **150 headlines per feed** across at most **16 feeds per
  project**.
- Uses the
  [source helper's HTTPS restrictions](SOURCE_PLUGINS.md#a-working-external-python-adapter),
  including no redirects.
- Only **Refresh Feeds** accesses the network; reading headlines or inserting
  citations never creates a study record.
