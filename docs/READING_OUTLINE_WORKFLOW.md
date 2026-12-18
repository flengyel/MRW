# Documents, Contents, and saved sources

Open any ordinary note or paper with **MRW: Open Document…**. Markdown files
open in VS Code's preview, and **Contents** lists their headings and links.
Your original file stays in place—reading, following links, and returning
require no import or study record.

## Find an imported section and its reader notes

Choose **Open Saved Source…** in MRW's **Commands** view (next to **Open
Document…**) and search by source title, author, or passage title/tag (for
example, `Stacks` or `08ZH` finds a saved Hausdorff-spaces section containing
that lemma). Each entry displays its reader-note count and retained revision.

In the saved-source reader:

- Expand **Reader notes** at any passage to view annotations, or choose **Add a
  note** to open the composer for that passage.
- Use **Proofs** to show or hide all published proofs, or toggle an individual
  proof.
- Use the passage's action row for optional study and AI assistance commands.

The saved-source list belongs to the current workspace. A Markdown file that
links to those passages is an ordinary file—open it with **Open Document…**.
Changing your notes folder does not move saved sources, and opening a saved
source never reimports it, replaces its revision, or moves its annotations.

## Open a document and find Contents

1. Choose **Open Document…** in MRW's **Commands** view or the Command Palette.
   Select **Original file** to read current contents, or **Saved copy** to open
   a retained revision with MRW annotations.
2. Use **Browse for another document…** to pick any file directly (available
   immediately, before folder listings or saved copies finish loading).
3. For Markdown files, choose **Show Contents** in **Commands**. The **Contents**
   header displays the document name, full path, and unsaved status; select any
   heading or link to jump to it.
4. Choose **Edit Document Source** to edit the Markdown file. VS Code owns
   Save, Undo, and unsaved-buffer recovery.

MRW opens Markdown in the file tab when VS Code supports in-place preview. Use
**Markdown: Open Preview to the Side** only when you want a separate preview
tab (close any duplicate **Preview …** tab showing the same file).

### Browse folders and search titles

The document picker lists one folder at a time without descending into
subfolders. Navigate into a subfolder, choose **Parent folder**, or choose
**Search subfolders…** to match by title, filename, or path. Titles from YAML
front matter or the first `#` heading arrive progressively (unsaved titles take
precedence) without resetting your query or selection. MRW indicates progress
and incomplete results. Cancelling leaves your current document and drafts
unchanged, and browsing never changes your selected notes folder or indexing
scope.

### Show Contents and switch documents

**Show Contents** selects the active Markdown document, the remembered
Markdown document, or a Markdown picker. If a PDF or other non-Markdown file is
active, Contents hides the previous tree, identifies the active file, and
offers controls to pick Markdown or return:

- **Choose Document…:** Selects a Markdown file for Contents.
- **Reveal Contents Document:** Reopens the selected Markdown document when
  another editor is active.

### Start a new note or open non-Markdown files

To create a note from MRW, choose **New Note…** from **Reading and notes** or
the **MRW Document** menu. In a configured Obsidian vault, MRW brings Obsidian
forward and runs your configured creation command; in other folders, MRW opens
a blank VS Code Markdown editor while keeping your current document open. See
[Note companions](NOTE_COMPANIONS.md). Create non-Markdown documents in their
own authoring tools or VS Code extensions, then open them with **Open
Document…**.

Untitled Markdown documents work for the current session. MRW preserves your
chosen editor groups and sidebars and never maximizes reading panes or hides
other editors automatically.

Non-Markdown formats open in their registered VS Code editor. If no VS Code PDF
reader is installed, MRW offers **Open with system reader** (MRW does not
install a viewer or display PDF bytes as text; PDF extraction, PDF Contents,
page restoration, and bookmarks are not implemented).

### Document toolbar actions

Open **MRW Document** from the editor toolbar's list icon for contextual
actions:

| Action | Availability and behavior |
| --- | --- |
| **Return to Document** | Appears after following a link and returns to its recorded origin (for PDFs, reopens the file while the PDF reader controls page position; use the Command Palette if the PDF opened in a system reader). |
| **Reveal Contents Document** | Reopens the Markdown document currently bound to Contents. |
| **Show Backlinks…** | Searches the selected notes folder for incoming links. |
| **Show Contents** / **Edit Document Source** | Available on Markdown files. |
| **Copy MRW Note Link** | Available for notes inside the selected folder when the workspace has a linkable address. |
| **Open Note in Obsidian** | Available for notes inside the selected Obsidian vault. |

## Note title and Obsidian handoff

The Markdown preview header and **Contents** show a note's YAML `title` beside
its filename (omitting a filename ID repeated at the start of the title while
preserving the full property in the tooltip). MRW never rewrites metadata or
filenames, and native editor tabs keep their filenames.

Choose **Open in Obsidian** in the preview (or run **MRW: Open Note in
Obsidian**) to open the same file through Obsidian's registered URI handler.
Select the vault root with **Choose Notes Folder…**, and optionally set **MRW:
Obsidian Vault** to a vault name or ID (empty uses the folder name). Under
WSL2, select the Windows vault through `/mnt/c/…`. Both applications must
access the same files; this action does not synchronize a separate Linux or SSH
copy.

While VS Code has focus after explicit MRW navigation, MRW checks the displayed
note and refreshes clean documents, previews, links, and Contents when external
edits are saved—including Windows saves that emit no WSL file event. Dirty VS
Code buffers stay labeled as drafts and are never overwritten or merged, and
Obsidian receives the saved file rather than unsaved VS Code text. See the
[Obsidian guide](OBSIDIAN_WORKFLOW.md).

## Follow notes and files

Run **MRW: Choose Notes Folder…** to set `mrw.notesFolder` in workspace
settings for note-ID lookup and backlinks. The folder can live outside the
workspace, including on a Windows drive mounted in WSL2, and requires neither
Obsidian nor special metadata.

The chooser lists **Current** and **Recent** folders (remembering the 10 most
recent choices per workspace) plus **Browse for notes folder…**. Browsing
starts at the current folder (falling back to an available recent folder, then
the workspace or home folder) rather than reusing an unrelated file dialog's
last directory. Cancelling or picking an unavailable/redirected recent folder
leaves the selection unchanged. If the setting saves but history cannot be
saved, MRW reports both facts and retries history persistence next time you
select that folder.

1. Click a WikiLink in preview—or **Ctrl+click** it in the source editor,
   according to VS Code's link modifier. For ordinary links, select their
   **Contents** entry or place the cursor on the link and run **Follow Document
   Link**.
2. In the destination note, run **Show Backlinks…** and pick an incoming
   occurrence to jump directly to its citing location.
3. Run **Return to Document** to jump back to the exact originating occurrence
   (opening a backlink records its own return location, and repeated links stay
   distinct).

| Link syntax | Destination |
| --- | --- |
| `[[ID]]` or `[[ID|Label]]` | Exact filename stem within the selected notes folder (alias changes display only) |
| `[[ID#Heading]]` or `[[#Heading]]` | Exact heading in another note or the current note |
| `[[ID#^block-id]]` | Paragraph or list block carrying that block ID |
| `[[folder/ID#Heading]]` | Vault-relative path and heading (`.md` is optional) |
| `[[./ID]]` or `[[../ID]]` | Path relative to the source note within the selected folder scope |
| Ordinary Markdown file link | Local file with supported Markdown heading or block fragments |

MRW reports duplicate filename IDs, duplicate heading names, and missing or
duplicate block IDs rather than guessing (use a Markdown heading anchor suffix
to disambiguate repeated headings). YAML `id` and `title` fields are metadata
only and never redirect a link to another filename. Dotted IDs and index-note
IDs are supported.

For PDFs, use whole-file links (fragment selectors such as `#page=…` are not
supported or silently stripped). Obsidian embeds, executable destinations, and
templates are not evaluated, and directory symlinks do not expand the selected
folder scope.

## Backlinks, edits, and restart

Lookup stays strictly inside the selected notes folder; MRW never auto-discovers
vaults or scans parent directories. ID lookup searches filenames and reads
matching notes, while backlinks scan note text including open unsaved buffers.
MRW rebuilds the index on explicit actions within these bounds:

| Bound | Limit |
| --- | --- |
| Markdown files | 4,096 |
| Total note text | 32 MiB |
| Individual file | 4 MiB |
| Directory depth | 32 levels |
| Candidate notes, directories, and symlinks | 20,000 entries |

Non-Markdown attachments do not count toward the entry budget, and lookup
excludes `.obsidian`, `.trash`, `.git`, `.lake`, `node_modules`, `.venv`, and
`__pycache__`. Cancellation, unreadable files, and exceeded limits report
incomplete results rather than claiming no links exist. On Windows-mounted WSL
folders, MRW uses Windows filename enumeration when available followed by the
same scope, duplicate-ID, and content checks, creating no persistent filename
cache or background sync.

Following a link never saves a dirty buffer. Return pins track edits outside
their captured occurrence; an overlapping edit blocks Return until exact Undo
restores it, and a failed or superseded follow preserves the preceding pin.

Your selected notes folder, active document, and return pin persist per
workspace. Run **Reopen Document** to reopen the last opened or followed file
and restore its matching Markdown selection (source-editor selections and
followed heading/block targets, not native preview scroll position). If the
file was edited since then, MRW opens the current text without applying an
obsolete range and records a fresh position; dirty buffers stay unsaved, and
exact-passage Return still checks its target. Extension activation never opens
a document automatically, and missing or redirected files require a fresh
choice rather than guessing by title. VS Code separately owns unsaved-buffer
and window recovery.

## Outline a book, chapter, or paper

Run **MRW: Outline a Work…** from a saved Markdown or LaTeX document and choose
a scope:

| Option | Behavior |
| --- | --- |
| **Book or paper overview** | Builds an author-order Markdown overview linking the opening/purpose passage, section headings, named statements and examples, uses/applications passages, and targets of explicit internal references. |
| **Chapter or section overview** | Outlines your current selection or a chosen heading. For files larger than 2 MiB (up to 16 MiB), select a chapter of at most 2 MiB; MRW can retain the selection with its original revision and line range. |
| **Proof or equation** | Opens a [Mathematical Atlas](PROOF_OUTLINES.md#generating-a-mathematical-atlas) for the selection. |

Save the generated Markdown overview or append it to an existing open Markdown
note in your project or notes folder (to combine two works in one overview,
outline a passage from the second work into the same note). Each pass generates
at most 40 entries; outline additional chapters separately as needed.

To cite statements from the overview:

1. Follow **Section heading** under the author's heading in **Contents** (or
   run **Follow Source or Passage Link at Cursor** in the Markdown editor).
2. In the retained text, select the statement and right-click **Add Selected
   Passage**.
3. Run **Return to Document** to jump back to the heading link in your
   overview.
4. Choose **Edit Document Source**, then run **Insert Source or Passage Link…**
   and select the recently retained passage.

Edit the overview freely to explain constructions, highlight hypotheses, or map
alternative routes. Earlier citations continue to open their retained revision
even after the original changes; to cite newer text, open the original file and
append another chapter or section pass (appending preserves existing text).

## Front matter and Contents

**Contents** parses CommonMark ATX and Setext headings, Markdown links, and
exact MRW references while excluding code blocks, images, and HTML comments.
Leading YAML front matter between `---` and a closing `---` or `...` is skipped
without shifting line/character offsets (including in BOM and CRLF files). An
unclosed front-matter block is reported and the rest of the file is excluded
until you close the delimiter. MRW never validates arbitrary YAML or rewrites
metadata.

Unicode text, escaped labels, repeated headings, and duplicate references keep
their exact locations. Contents supports files up to 4 MiB and 10,000 entries,
with one selected Markdown document per window.

## Retain text only when needed

When you want to pin an exact revision of a UTF-8 text document:

1. Under **Sources and references**, run **Retain Document as Source** (if you
   select text first, MRW pins that passage and names it from a heading, result
   name such as "Lemma 1", or opening words; the status bar confirms).
2. Reopen retained revisions later with **Open Saved Source…** or **Open
   Document… → Saved copy**; use **Refresh saved source** to reload the saved
   reader and its annotations.
3. In any Markdown note, run **Insert Source or Passage Link…** (your most
   recently retained passage appears first; choose a saved source to pick other
   passages). You can edit the bracketed link label while keeping the target in
   parentheses.
4. Follow the link from **Contents** or with **Follow Source or Passage Link at
   Cursor**. The read-only tab identifies the retained source, and **Return to
   Document** jumps back to the exact citing occurrence in Markdown preview
   (tracking non-overlapping unsaved edits). An independently opened saved
   source offers **Open filename** for the selected Contents document, or
   **Choose a document…** if none is selected.

The reader's location bar shows the source collection, chapter/section when
available, and qualified identifier; storage and provenance details stay under
**Source details and tools**. Hover or Tab-focus reader controls for tooltips
(press **Escape** to dismiss); destination labels stay visible without hover.
Reader annotations use **Save** and stay separate from source text. To continue
an annotation in an ordinary note, choose **Link another note…** beside the
saved annotation and confirm the saved note (both remain independently editable;
see [Continue a reader annotation](OBSIDIAN_WORKFLOW.md#continue-a-reader-annotation)).

Copying a Markdown link does not copy its private retained target. Legacy
`mrw-outline:v1` references remain valid. Optional study and proof tools have
separate [study](ACTIVE_STUDY_WORKFLOW.md) and [proof](PROOF_STUDY_WORKFLOW.md)
guides and are never required for ordinary reading. General research-session
restoration and automatic argument reconstruction remain unimplemented.

<a id="navigation-repair--0231"></a>

## Editor placement

Following a link opens a new destination in the invoking preview's editor
group; an already-open document stays in its existing group, and unrelated text
editors in other groups are never replaced. MRW rechecks note and backlink
origins after asynchronous opening and validates backlink scope before loading;
changed or redirected occurrences require a fresh selection.

## Mathematical rendering in ordinary notes

VS Code's native Markdown preview applies supported note-local macro
definitions from leading front matter without evaluating arbitrary LaTeX
preambles. A `tikz` code fence offers **Render diagram**, invoking the
isolated Linux/WSL compiler only when you click it and caching light/dark SVGs
outside the note by exact code. Opening, reopening, and theme changes never
compile diagrams or rewrite your note. Exported Quiver curves use the bundled
attributed package. Editing diagram code requires a new explicit render, and
compiler errors preserve both your source code and any prior rendered SVG. See
[TikZ rendering](TIKZ_WORKFLOW.md).

The [in-app tutorial](../vscode/media/first-steps.md) introduces these actions
and reports your active extension build.

## Remove a saved copy from the active list

1. Open the saved source and expand **Source details and tools**.
2. Save or cancel any unsaved reader drafts, then choose **Move to Trash…** and
   confirm.

Moving a saved copy to Trash hides only that MRW copy while keeping its text,
reader notes, diagrams, and links intact—your original files and vault notes
are never modified or deleted. Choose **Undo** to restore immediately, or run
**Restore saved source from Trash…** (under **Sources and references** or
**Open Saved Source…**) after a restart. Existing links to a trashed copy still
open it read-only with a **Restore** button. See
[Saved source Trash](SAVED_SOURCE_TRASH.md).
