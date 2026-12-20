# Document navigation

The editor toolbar provides one book icon, **MRW Document**, for local, WSL,
and Remote - SSH Markdown, PDF, and text files (all commands also remain in the
Command Palette under their existing IDs).

## Contextual toolbar actions

| Document type | Actions in **MRW Document** |
| --- | --- |
| All supported files (Markdown, PDF, text) | **Return to Document**, **Show Backlinks…**, **New Note…**, **Recent Documents…** |
| Markdown (additional actions) | **Show Contents**, **Edit Document Source**, **Open Note in Obsidian** (inside selected notes folder), **Copy Note Link for Obsidian** |
| Overflow / Lean | **Study Current Material** (editor overflow); secondary Lean InfoView action beside **Lean Study Actions…** |

Editor menus act on the tab whose toolbar you clicked even if another pane has
focus. **Show Contents** and **Edit Document Source** reject PDFs and other
non-Markdown files rather than switching to an unrelated Markdown note (use
**Reveal Contents Document** to return to your bound Markdown file).

## Backlinks, Return, and Reopen

- **Backlinks:** Search ordinary links inside the explicitly selected notes
  folder and open the exact referring occurrence (rechecking file scope and
  current link text first). Cancelling preserves your prior Return pin, and
  dirty notes stay dirty and unsaved.
- **Reopen Document:** Reopens the last document's current text and restores
  its saved Markdown selection when it still matches (a stale range reports a
  brief status message without blocking opening; unsaved buffers stay unsaved).
  By contrast, exact-passage **Return to Document** verifies its target before
  selecting it.
- **PDFs:** MRW delegates rendering to your installed PDF viewer and adds no
  PDF text extraction, page bookmarks, annotations, or PDF Contents. Returning
  to a PDF reopens the file (even after restart), while the viewer owns page
  position. If a PDF opens in a system reader, invoke Return and backlinks from
  VS Code's Command Palette.

<a id="zettels-and-recent-notes"></a>

## Notes while reading

### New Note

**New Note…** checks **MRW: Notes Folder** to select its destination: inside an
Obsidian vault it runs your configured Obsidian creation command and template
(see [Obsidian New Note](OBSIDIAN_WORKFLOW.md#new-note)); in any ordinary
folder it opens a blank native VS Code Markdown editor beside your document.
VS Code owns Save, filenames, Undo, and recovery—MRW never adds title prompts,
generated IDs, default text, or source links.

### Recent Documents

**Recent Documents…** appears beside **Open Document…**, under **Reading and
notes**, and in the **MRW Document** menu. It keeps up to 30 recently opened
files per workspace across restarts (displaying YAML title or H1 fallback +
filename for Markdown, and filename + path for PDFs without decoding PDF
bodies).

- **What is recorded:** Files opened through MRW, plus active or saved native
  Markdown, PDF, text, TeX, Org, Lean, and notebook tabs within permitted scope
  (no notes folder is required for workspace files or explicitly opened files).
  It never scans directories, imports files, or reads Obsidian's history.
- **Authorization checks:** Each entry records a path—not read permission—and
  rechecks authorization on reopen. Missing, redirected, or out-of-scope files
  must be reopened through **Open Document…**. Failed history writes are
  reported and retried on reopen.
- **VS Code native history:** Choose **VS Code file history…** in the picker
  (or press **Ctrl+P**) for VS Code's own Quick Open history (opening a
  permitted PDF there adds it to MRW's list without claiming a new Return pin).
  See [Recent notes and documents](RECENT_DOCUMENTS.md).

Returning from a new or recent note preserves the originating source location
where known (file-level for PDFs) without altering saved sources or reader
annotations.
