# Obsidian and notes in place

Use MRW alongside Obsidian on the same Markdown files without importing,
converting, or imposing special metadata. MRW supplies **Contents**, WikiLink
navigation, backlinks, and exact **Return** inside VS Code; Obsidian owns note
creation through your templates and retains its native editing and rendering.
Handwritten scans, PDFs, and other attachments stay linked from your notes as
usual.

Source annotations and linked notes stay independently editable. Shared-file
refresh is supported; automatic cross-system rename or move reconciliation is
not claimed. For other note editors and proposed adapters, see
[Note companions](NOTE_COMPANIONS.md).

## Configure Obsidian with MRW

Use your general [MRW workspace](WORKSPACE_SETUP.md) (for a fresh installation,
`~/mrw-work/MRW.code-workspace`; on upgrades, keep your existing workspace).
Your Obsidian vault stays external to the VS Code workspace and does not need
to move onto Linux. Keep any earlier workspace available until its retained
references and saved work are accounted for; workspace setup never rewrites
notes or `.obsidian/mrw.json`.

1. Open your vault in Obsidian.
2. In MRW, run **MRW: Choose Notes Folder…** and select the vault root (the
   folder containing `.obsidian` and your notes, not `.obsidian` itself). The
   chooser lists your current folder, the 10 most recent folders, and **Browse
   for notes folder…**; cancelling leaves your selection unchanged.
3. Verify the workspace settings if needed:

| Setting | Value |
| --- | --- |
| `mrw.notesFolder` | Absolute vault-root path on the extension host (for example, `/mnt/c/Users/<user>/Notes` in WSL2 for `C:\Users\<user>\Notes`). |
| `mrw.obsidianVault` | Optional Obsidian vault name or ID (not a directory path). Leave empty to use the selected folder's name; specify the vault ID if multiple vaults share a name. |

4. Open any note with **Open Document…**, then choose **Open in Obsidian**
   above the Markdown preview or run **MRW: Open Note in Obsidian**. This uses
   the desktop's registered Obsidian URI handler and requires no Obsidian CLI.

When you save edits in Obsidian and return focus to VS Code, MRW checks the
displayed note about every two seconds and refreshes a clean document. Unsaved
VS Code changes block automatic replacement—MRW never saves or merges them.
Both applications must access the same underlying files; a link never
synchronizes a separate Linux or SSH copy.

The maintainer publishes an optional
[note format and templates](https://github.com/flengyel/Zettel), though no note
format is required. MRW's native Markdown preview supports note-local math
macros and explicit `tikz`/`xymatrix` rendering (see
[Diagram rendering](TIKZ_WORKFLOW.md)); Obsidian embeds and arbitrary LaTeX
preambles remain unsupported and may render differently across the two
applications.

## New Note

When your selected notes folder is an Obsidian vault, **New Note…** delegates
note creation to your configured Obsidian creation command so Obsidian creates
the file and runs its template. MRW never prompts for a second title, prefills
a file, inserts a source link, or saves other editors; your current document
stays open.

1. In Obsidian, enable **Settings → General → Command line interface** using an
   installer that supports the CLI (see
   [Obsidian's CLI setup](https://help.obsidian.md/cli)).
2. In VS Code workspace settings, set **Obsidian New Note Command**
   (`mrw.obsidianNewNoteCommand`) to your vault's template-creation command
   (there is no default command or plain-file fallback). For example, for a
   Templater template at `Templates/NewFileTemplate.md`, enable it in
   Templater's template hotkeys so it registers and set
   `templater-obsidian:create-Templates/NewFileTemplate.md`.
3. Run **New Note…** from **Reading and notes → New note in your authoring
   application…**, the **MRW Document** menu, or **MRW: New Note…** in the
   Command Palette. MRW brings Obsidian forward and invokes your command.
4. Complete the template prompts and save in Obsidian, then use the
   [return template](#open-the-current-note-from-obsidian) to open the note in
   MRW (which adds it to MRW's **Recent Documents**, independent of Obsidian's
   recent-file list).

### CLI validation and non-vault folders

- **Allowed commands:** Configure a creation command, not Templater's
  `insert-…` command (which edits the active note). MRW rejects
  `file-explorer:new-file` and known insert-template commands. Inspect your
  vault's registered command IDs with `obsidian vault="Your vault" commands`.
  MRW verifies vault identity and command registration before dispatch, but
  cannot certify what an arbitrary plugin command does or wait for interactive
  prompts to finish.
- **Timeouts and errors:** An unavailable CLI or unregistered command returns
  an error with no fallback file. If dispatch times out, check Obsidian before
  retrying—the command may already have run, and MRW never retries
  automatically.
- **Executable path and trust:** Set **Obsidian Executable**
  (`mrw.obsidianExecutable`) to an executable path (without arguments) for
  custom installations; empty checks `obsidian` on `PATH`, `Obsidian.com` on
  Windows, or the standard Windows user installation from WSL2 (keeping the
  vault on the Windows filesystem). The VS Code workspace must be trusted
  before MRW invokes the command.
- **Non-vault folders:** When the selected folder has no `.obsidian` directory,
  **New Note…** opens a blank Markdown editor in VS Code with no template or
  generated filename; VS Code owns Save.

## What the handoff does

| Action | Route | What success establishes |
| --- | --- | --- |
| **New Note…** | CLI verifies vault and command, URI handler brings Obsidian forward, CLI invokes the command once. | Dispatch completed without a reported error; template prompts and saving remain owned by Obsidian. |
| **Open in Obsidian** | Desktop URI names the selected vault and relative note path. | The OS accepted the URI; MRW receives no confirmation that Obsidian found the note. |
| **Return to MRW from Obsidian** | Optional Templater command opens an MRW URI carrying workspace, notes root, and relative Markdown filename. | MRW validates scope and opens the file's current contents (not a retained citation). |

See Obsidian's [CLI](https://help.obsidian.md/cli) and
[URI handler](https://help.obsidian.md/uri) documentation for host details.

MRW never sends a source passage to a template, receives the new filename, or
waits for you to finish writing. Complete and save the note in Obsidian, then
open it in MRW. External edits refresh clean already-open Markdown previews in
MRW while preserving unsaved VS Code buffers; this is shared-file access, not
two-copy synchronization.

## Open a notes folder without import

Use **Open Document…** to browse original notes and papers inside the selected
notes folder (one directory at a time, with **Search subfolders…** for wider
matches). Titles load progressively without blocking **Browse for another
document…**, and the preview and **Contents** show titles beside filenames
without modifying either.

- Click WikiLinks in preview, select links in **Contents**, or run **Follow
  Document Link** at the cursor (`[[ID]]`, `[[ID|Label]]`, headings, block IDs,
  and scoped paths).
- Run **Show Backlinks…** to open incoming references, **Return to Document**
  to jump back to the exact citing occurrence, and **Reopen Document** to
  restore your last opened/followed file and matching Markdown selection
  (unsaved buffers stay intact; native preview scrolling and PDF pages are not
  restored).
- Lookup and backlinks stay inside the selected notes folder, include unsaved
  editor text, resolve by filename stem (never YAML metadata or aliases),
  report missing/duplicate targets or incomplete scans, and exclude
  `.obsidian`, `.trash`, `.git`, `.lake`, `node_modules`, `.venv`, and
  `__pycache__`. See the [document workflow](READING_OUTLINE_WORKFLOW.md) for
  full link syntax and bounds.

Ordinary-note navigation never alters Obsidian associations stored on retained
sources or passages.

## Open the current note from Obsidian

Install the optional
[Obsidian return template](https://github.com/flengyel/Zettel/blob/main/doc/OpenInMRW.md)
to jump from an open Obsidian note straight into MRW's Markdown preview and
**Contents** without per-note links or clipboard transfers.

Its startup template registers a Templater command (it never opens MRW or
inserts text automatically) and reads vault-local `.obsidian/mrw.json` to route
to your MRW workspace and notes root. It works from both reading and editing
views using neither the Obsidian CLI nor note import, transferring only the
current filename (not cursor position, selection, or YAML).

### Keep a note link

1. Copy the note link from the preview header, or run **MRW: Copy MRW Note
   Link** from the Command Palette (the Markdown label includes the note title
   and filename).
2. Paste and save the link in an Obsidian note.
3. Click it in reading view (or **Ctrl+click** while editing) and allow the
   desktop to open VS Code if prompted.

The link stores the workspace, selected notes folder, and relative filename. It
opens current file contents (not a pinned revision), never saves or replaces
unsaved VS Code text, cannot expand notes-folder scope, and requires a new link
if the file is moved or renamed. If a link lands in the wrong VS Code window,
see [Workspace routing and recovery](#workspace-routing-and-recovery).

<a id="import-note-text-0140"></a>

## Import Markdown text

Import a Markdown file only when you need a pinned revision or explicit text
insertion. Save editor edits first (select Windows files via `/mnt/c/…` in
WSL2), run **MRW: Import Markdown Text…**, choose a destination, and select a
`.md` or `.markdown` file:

| Destination | Result and limits |
| --- | --- |
| **Retain a source copy** | Saves an immutable revision (up to 2 MiB; passages split at 256 KiB) for passage links and annotations. Reimporting an unchanged revision reopens the existing copy with annotations; a changed revision creates a separate copy. |
| **Add text to a passage annotation** | Saves up to 16 KiB as an annotation on a selected source passage (origin and author default to unknown; edit when known). |
| **Insert text into a Markdown document** | Inserts at the active Markdown cursor (or opens a picker) as an unsaved, undoable edit subject to the 4 MiB navigation limit. |

The original note stays untouched. Retained Markdown displays as plain text:
YAML, WikiLinks, and embeds remain visible verbatim, while linked notes and
attachments are not copied or resolved inside the saved-source reader.

## Link a note to a source or passage

1. In Obsidian, open the target note and run **Copy Obsidian URL for current
   file** (yielding `obsidian://open?vault=Notes&file=NOTE_ID` with no prose).
2. In MRW's saved-source reader, expand **Source details and tools** (and
   **Source links and Obsidian notes** for published sources), then choose
   **Link an Obsidian note…** under **Whole source** or under a passage's
   **This passage** group. Paste the URL and enter a short label.
3. Choose **Open linked note in Obsidian** to open it later, or **Manage linked
   notes…** to replace or remove the link.

MRW stores only the address, label, and exact MRW reference—never a copy of the
note. Multiple linked notes open a chooser, and **All linked notes and earlier
passage ranges** keeps access to associations whose passage range later changed.

## Continue a reader annotation

1. In **Reader notes**, choose **Link another note…** beside a saved
   annotation.
2. Select an existing note—or invoke your configured Obsidian creation command,
   complete creation in Obsidian, and explicitly select the saved file (you can
   also edit existing notes in VS Code).
3. Optionally use the copy actions for the annotation text, attribution, and
   return link, then save in your authoring application.
4. Choose **Confirm selected saved note and link** to verify the saved file
   (choose **Ordinary Markdown** for general notes, or the maintainer's format
   to run its external validator). See
   [Develop and link notes](NOTE_COMPANIONS.md#develop-and-link-notes).

The source annotation and linked note remain independently editable with
many-to-many links; neither silently overwrites the other, and removing a link
never deletes the external note. Source identity, original attribution, exact
passage reference, and the snapshot captured when linking stay preserved
separately alongside prior transfer records.

### Pending transfers and missing notes

- **Interrupted transfers:** Pending records persist in the private source
  store across restarts; resume them beside the annotation. Retrying never
  creates a second file or inserts text, and duplicate optional copies are
  reported. If saving the note failed, the annotation stays current; if the
  note saved but link publication failed, keep the note text, recover/reload
  the private store as instructed, and confirm the same pending file without
  pasting again.
- **Independent evolution:** Destination files are rechecked by saved revision;
  cancelling never removes pasted text, and MRW never writes around an editor's
  unsaved buffer.
- **Missing or renamed notes:** The reader labels missing or renamed targets
  and offers explicit relinking under **Manage association** without background
  title searches or file recreation. Deleting a source annotation or removing a
  link leaves vault files and captured snapshots intact.

## Put an MRW link in the Obsidian note

1. In the saved-source reader, choose **Copy link to this source** (under
   **Whole source**) or **Copy link to this passage** (under **This passage**),
   or run **MRW: Copy Source or Passage Link…**.
2. Paste and save the link in your Obsidian note.
3. Click the link to open the saved reader (passage links highlight their exact
   retained range in a read-only view).

**Copy link** creates a link from Obsidian into MRW; **Link an Obsidian note…**
creates a link from MRW back to Obsidian. Each direction is independent.
**Earlier linked passage** preserves the range from an older link when a
passage's current range differs.

## Workspace routing and recovery

MRW links carry their target separately from the workspace address (retained
links use `mrw-outline:v1` or source-qualified `mrw-outline:v2`; ordinary-note
links address current files). WSL2 routing uses the distribution name and saved
workspace path; for Remote - SSH, set **Navigation Workspace URI** in Remote
settings to the `vscode-remote://ssh-remote+HOST/…` workspace address. Save any
untitled multi-folder workspace before copying a link.

- **Wrong window:** Choose **Copy Link and Open Workspace**, then run **MRW:
  Open Link from Clipboard** in the intended window (accepts either the
  Markdown link or raw URL; dismissed routing warnings stay in VS Code
  Notifications). Standard Workspace Trust prompts apply—MRW commands are
  disabled in Restricted Mode.
- **Unavailable storage:** Reopen the original workspace/profile or follow
  [Saved-work storage](ARTIFACT_STORAGE.md) to open a complete copy; never
  reset storage or recreate targets to repair a link. After transferring a
  store to a new workspace address, open that workspace and use **Open Link
  from Clipboard**.
- **Obsidian URL limits:** Associations accept only whole-note
  `obsidian://open` URLs with `vault` and `file` (no path-form vaults,
  heading/block fragments, `?`/`#` in names, or write/search/callback actions).
  MRW dispatches the equivalent `obsidian://vault/…` URL; desktop acceptance
  does not prove Obsidian found the note. Replace the association with a fresh
  Obsidian URL if a note or vault moves.

## Persistence and limits

- **Storage bounds:** Associations live beside saved-source state in
  `outlines-…/OUTLINE_ID/obsidian-links.json` (up to 64 associations and 512
  KiB per outline, including annotation continuations). Removing an association
  deletes neither the note nor retained material.
- **Write safety:** Failed or uncertain publication blocks further private
  writes until host reload (save unsaved text before reloading). Concurrent
  writers from multiple installations are unsupported.
- **Transfers:** Copying a Markdown note never copies MRW's retained sources,
  annotations, or associations. Use **Move Saved Work Directory…** and **Open
  Saved Work Directory…** for supported saved-work transfers (see
  [Saved-work storage](ARTIFACT_STORAGE.md)); active study checkpoints and
  history stay outside that transfer.
- **Windows storage boundary:** Opening Windows-vault notes via `/mnt/c` does
  not qualify Windows-backed storage for MRW's private saved-work store.
  Ordinary reading never requires closing Obsidian.
- **No background side effects:** MRW never discovers or rewrites vaults,
  synchronizes copies, or runs a background server, and navigation starts no
  compiler, model, notebook, or container.
