# Recent notes and documents

Use **Recent Documents…** (beside **Open Document…**, under **Reading and
notes**, in the **MRW Document** menu, or in the Command Palette) to reopen
recently read notes and PDFs without browsing directories again.

## Resume where you left off

1. Select the sentence where you stopped in a Markdown editor (notes already in
   **Recent Documents** keep this selection when you switch tabs or open
   another document through MRW).
2. Open **Recent Documents…** and filter by title, filename, or the selected
   excerpt.
3. Select the entry to reopen it with its matching Markdown selection restored;
   run **Return to Document** to jump back to where you came from.
4. After restarting VS Code in the same workspace, the note and saved selection
   remain available as long as the text still matches.

## How entries and selections are stored

- **Capacity and scope:** Keeps up to **30 entries** in workspace state,
  recording files opened through MRW plus active or saved native reading tabs
  within authorized scope.
- **Titles and excerpts:** Displays YAML `title` (or `#` H1 fallback) with the
  filename ID for Markdown (within a 64 KiB read limit; binary PDFs are never
  decoded for titles). Saved Markdown positions store a revision and offsets;
  if the text changed, MRW opens the current document and notes that the saved
  position is unavailable. Preview scroll position and PDF pages belong to
  their viewers.
- **Non-destructive:** Files, private source records, and dirty buffers stay
  untouched.

## Native file history

Choose **VS Code file history…** in the picker (or press **Ctrl+P**) to open
VS Code's built-in
[Quick Open](https://code.visualstudio.com/docs/editing/getting-started/tips-and-tricks#_quick-open)
history. Opening a permitted PDF there adds it to MRW's list; MRW never reads
or edits VS Code's history database, imports files, or creates a Return pin
from native Quick Open.

## File checks and Return

A recent entry records a path—not permission to read arbitrary files. Before
opening, MRW verifies current authorization and canonical path; moved, missing,
redirected, or unauthorized files must be selected again through **Open
Document…**. Workspace files and explicitly selected files require no notes
folder, and an unapproved active pane never blocks the list or acquires a
Return pin.

Opening an MRW entry preserves your current Return destination where known
(file-level for PDFs) without saving or discarding unrelated dirty notes.
Failed recent-list writes are reported and retried on the next open.
