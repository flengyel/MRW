# Book Sampler and Mathematics News

Each companion is optional. Run **MRW: Book Sampler…** or **MRW: Mathematics
News…** to enable it for this workspace. Settings exposes **MRW: Book Sampler** and
**MRW: Mathematics News** independently. Turning either off keeps its records.
[Reading overviews and their links](READING_OUTLINE_WORKFLOW.md#outline-a-book-chapter-or-paper)
work with both companions off.

## Draw from your books

1. Open a saved Markdown or LaTeX work. In **Book Sampler…**, choose
   **Index a book or chapter…**. Use the current document or choose a file.
   Select part of the current document first to index only that part. Enter an
   edition or printing if known. MRW extracts named definitions and results
   whose statements fall within that scope.
2. Use **Draw a definition or theorem…**, select one or more work revisions,
   then choose **Definitions**, **Theorems**, or **Both**. Each eligible
   entry has the same chance of selection. Theorems includes results named as
   lemmas, propositions or corollaries. A sample shows the statement, work,
   edition, revision and locator.
3. Choose **Draw again** to use the same selection, or **Open in context**
   to read the retained source and use **Return to Book Sample**. **Copy
   passage link** and **Insert link in note…** keep the exact passage link. Use a
   Markdown note in the same project to follow it later.

Use **Correct an indexed entry…** to change its kind. To correct the bounds of
a text statement, first select the intended span in the saved source revision
from which it was indexed. Reindexing that revision keeps the correction. An
edited file gets a separate entry in the work picker. Choose revisions by their
edition, filename and digest. Earlier citations keep their captured text.

### PDFs

Choose **Add a PDF passage…**. Select the PDF, enter the edition and page as
`edition | page`, and give the passage a title. MRW uses selected text from the
active text editor, or asks you to paste your transcription. Enter the whole
statement, including its assumptions and notation. The sample identifies this
text as a reader transcription and shows the recorded page. **Open recorded PDF** opens
the matching file through the available viewer. Go to the recorded page in that
viewer. The saved transcription remains readable if the PDF moves or changes.

The sampler indexes only explicitly selected files. It stores 4,096 statements
across up to 128 work revisions per project, up to 1,024 statements per import.
The text extractor recognizes documented Markdown and LaTeX forms. Scanned
pages, unmarked definitions, and references defined only in other TeX inputs
may require a reader-selected passage. See the
[extraction details](PROOF_OUTLINES.md#generating-a-mathematical-atlas).

## Read your feeds

1. In **Mathematics News…**, choose **Add Feed…** and give the HTTPS feed
   address. Add the feeds you want for journals, preprints, societies or seminars.
2. Choose **Refresh Feeds** to fetch them. Choose a feed to read its last
   successful headlines. MRW matches entries within that feed by their entry
   ID or, if none is supplied, their original link. A corrected headline takes
   the place of the earlier one in the next successful refresh. A failed feed
   keeps its previous results and the other feeds remain readable.
3. Pick a headline to **Open original** in the browser, **Copy citation** or
   **Insert citation in note…**. Opening the link leaves the VS Code note in
   place. A saved citation includes any publication and event dates separately.

MRW reads UTF-8 RSS 2.0 and Atom. It shows a publication date and a supported
event start field when the feed supplies them. The refresh keeps up to 150
headlines per feed, from at most 16 feeds per project. Acquisition uses the
[source helper's HTTPS restrictions](SOURCE_PLUGINS.md#a-working-external-python-adapter),
including no redirects. Only **Refresh Feeds** contacts a feed. Reading headlines
or inserting their citations creates no study record.
