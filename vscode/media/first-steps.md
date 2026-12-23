# Using MRW

Start with **Open Document…** in MRW's **Commands** view, or press **F1** and
run **MRW: Open Document…**. Choose a note, paper, or PDF—your questions,
solutions, and commentary stay in ordinary files connected by ordinary links.

Hover over the MRW Activity Bar icon or check the sidebar heading to see the
installed version. This tutorial header reports the **active** extension build;
if a newer VSIX has been installed and awaits a window reload, the active build
stays on the prior version until you reload.

## First-time workspace setup

1. Press **F1** and run **MRW: Set Up MRW Workspace…**. On a fresh installation,
   setup creates `~/mrw-work/MRW.code-workspace` on the Linux host and verifies
   Python 3.11+. On an existing installation, setup keeps your current
   workspace and preserves settings.
2. Choose **Open in this window** (after saving open work) or **Open in new
   window**. Reopen this same `.code-workspace` file for future sessions.
3. Run **Choose Notes Folder…** to connect notes stored anywhere on the host,
   including a Windows Obsidian vault reached through `/mnt/c/…`.

To move a workspace later, run **Move Workspace…** and choose a new Linux
directory. MRW saves pending study work, verifies the complete copy, and commits
the destination before offering **Open moved workspace**. Settle unsaved editor
buffers and unsent Ask drafts first; originals remain intact. Use **Recover
Workspace Move** if a move is interrupted. See the
[workspace setup guide](https://github.com/flengyel/MRW/blob/main/docs/WORKSPACE_SETUP.md)
and [workspace relocation guide](https://github.com/flengyel/MRW/blob/main/docs/WORKSPACE_RELOCATION_DESIGN.md).

<a id="open-existing-work"></a>

## Open documents, navigate, and return

**Open Document…** offers two modes:

| Choice | What opens |
| --- | --- |
| **Original file** | Opens the file in place without importing or creating a saved source. |
| **Saved copy** | Opens a retained source revision and its MRW annotations without refreshing or replacing that revision. |

Choose **Browse for another document…** to open the native file dialog
immediately. The picker lists filenames immediately and loads YAML or heading
titles in batches without disrupting your query; **Search subfolders…** searches
nested directories within the
[documented limits](https://github.com/flengyel/MRW/blob/main/docs/READING_OUTLINE_WORKFLOW.md).
Cancelling leaves your current editor and drafts untouched.

- **Contents:** Markdown opens in preview and populates **Contents** with
  headings and links (including unsaved editor edits). **Show Contents** reveals
  the active Markdown tree; **Choose Document…** switches to another Markdown
  file; **Reveal Contents Document** reopens it. PDFs and plain text files do
  not acquire a Markdown outline.
- **PDFs:** Open in your registered PDF viewer, or choose **Open with system
  reader**. PDF page restoration depends on the external reader; MRW provides
  file-level opening and Return without PDF text extraction, PDF Contents, or
  page restoration.
- **Document menu and Return:** Open the document menu from the editor toolbar's
  list icon. **Return to Document** jumps back to the exact link occurrence you
  followed; a failed follow preserves the preceding Return location.
- **Recent Documents… and Reopen Document:** **Recent Documents…** keeps the
  30 most recent notes, PDFs, and text files across restarts, displaying short
  excerpts for Markdown positions. **Reopen Document** reopens the last opened
  file and restores its Markdown selection when the text still matches (if the
  file changed, it opens cleanly with a brief status message). For older PDFs
  missing from the MRW list, choose **VS Code file history…** or press
  **Ctrl+P**.

Ordinary navigation, Return, and new notes respect VS Code's sidebar and editor
group layout and never save your dirty buffers automatically.

## Take notes, follow links, and render diagrams

### Choose a notes folder and follow WikiLinks

1. Run **Choose Notes Folder…** and select the folder containing your notes (it
   can live outside the workspace and need not be an Obsidian vault; in WSL,
   reach `C:\Users\you\Notes` at `/mnt/c/Users/you/Notes`). The setting persists
   in `mrw.notesFolder` and remembers recent folders.
2. Click a WikiLink in preview, **Ctrl+click** it in the editor, select a link
   in **Contents**, or run **Follow Document Link** at the cursor.
3. Run **Show Backlinks…** to list incoming references within the chosen notes
   folder, and **Return to Document** to jump back to the originating link.

Supported WikiLinks within the chosen notes folder:

| Link | Destination |
| --- | --- |
| `[[ID]]` or `[[ID|label]]` | Note matching `ID` (`label` changes display only) |
| `[[ID#Heading]]` | Heading in that note |
| `[[ID#^block-id]]` | Supported paragraph or list block |
| `[[folder/ID#Heading]]` | Heading in a note at a path relative to the notes folder |
| `[[#Heading]]` | Heading in the current note |

Paths starting with `./` or `../` cannot leave the chosen notes folder. Missing
or ambiguous targets are explained rather than guessed. Searches skip
`.obsidian`, `.trash`, `.git`, `.lake`, `node_modules`, `.venv`, and
`__pycache__`.

### Create and link notes (VS Code, Obsidian, and Emacs)

- **New Note…:** Choose **Reading and notes → New note in your authoring
  application…** (or **New Note…** in the document menu or Command Palette).
  - In a configured **Obsidian vault**, MRW brings Obsidian forward and invokes
    your configured creation command (`mrw.obsidianNewNoteCommand`, with
    Obsidian's **Settings → General → Command line interface** enabled).
    Obsidian owns templates, prompts, and filenames; MRW never creates a
    preliminary file or falls back to plain-file creation.
  - In an **ordinary notes folder**, MRW opens a blank Markdown editor beside
    your document; use **Ctrl+S** to name and save it.
- **Obsidian round-trip:** Set `mrw.obsidianVault` only if the vault name or ID
  differs from the folder name. Use **Open Note in Obsidian** to open the active
  note via Obsidian's URI handler; saving in Obsidian refreshes a clean MRW
  preview while preserving unsaved VS Code edits (**Unsaved VS Code changes**).
  Use **MRW: Copy MRW Note Link** to copy a link back to the current file, or
  install the optional
  [Obsidian return template](https://github.com/flengyel/Zettel/blob/main/doc/OpenInMRW.md).
  See [Obsidian workflow](https://github.com/flengyel/MRW/blob/main/docs/OBSIDIAN_WORKFLOW.md).
- **Emacs capture:** Run **Capture Passage in Emacs…** to send a retained
  passage and its source link to your configured Denote or Org-roam capture
  template. See
  [Emacs capture setup](https://github.com/flengyel/MRW/blob/main/docs/NOTE_COMPANIONS.md#capture-a-passage-in-emacs).

### Mathematics preview and TikZ / Xy-pic diagrams

Markdown preview renders inline and display math along with note-local
`\newcommand`, `\renewcommand`, and `\providecommand` macros from YAML front
matter (arbitrary LaTeX preambles and packages are not evaluated).

Fenced `tikz` and `xymatrix` blocks offer an explicit **Render diagram** button
using isolated Linux tools (`pdflatex`, Poppler, and `bwrap`; `\xymatrix` also
requires Xy-pic). Saving or opening a note never compiles diagrams; cached SVGs
reopen offline and follow your light/dark theme. Failed renders preserve both
the source code and any prior image. See
[Diagram rendering](https://github.com/flengyel/MRW/blob/main/docs/TIKZ_WORKFLOW.md).

## Import, cite, and annotate sources

### Retain local passages and write reader notes

Retain a source when you want an immutable revision for exact citations or
reader annotations:

1. Open a saved UTF-8 text, Markdown, or LaTeX file, select the passage, and
   run **Sources and references → Retain Document as Source**.
2. In a working Markdown note, run **Insert Source or Passage Link…** and pick
   the retained passage. Follow the caption in **Contents** to open it, and use
   **Return to Document** to jump back to that exact citation.
3. Reopen any retained source offline with **Open Saved Source…** (search by
   title, author, `Stacks`, `Kerodon`, or tag such as `08ZH`).

Inside the saved-source reader:

- Choose **Add a note** beside any passage to write Markdown/LaTeX annotations
  and click **Save** (click **Exact text** to inspect the raw stored quotation,
  or **More…** for **Ask OpenAI API about this passage…** and **Copy passage
  for Codex…**).
- Choose **Link Obsidian note…** or **Link another note…** beside a saved
  annotation to associate independent vault notes with that pinned passage; the
  source annotation and linked note remain independently editable. See
  [Continue a reader annotation](https://github.com/flengyel/MRW/blob/main/docs/OBSIDIAN_WORKFLOW.md#continue-a-reader-annotation).
- Choose **Move to Trash…** under **Source details and tools** to hide a saved
  copy without deleting your original file or linked notes. Use **Undo** or
  **Restore saved source from Trash…** to restore it later. See
  [Saved-source Trash](https://github.com/flengyel/MRW/blob/main/docs/SAVED_SOURCE_TRASH.md).

### Import online sources and manage plugins

Under **Sources and references**:

- **Import Stacks Project…** (`08ZD`, `05SG`, `stacks-project:08ZH`, or URL)
  retains pinned Git/TeX sources, including supported Xy-pic diagrams (select
  `\xymatrix` in a note and run **Copy Xy-pic Selection as TikZ** for an
  editable conversion).
- **Import Kerodon Section…** (`kerodon:0004`, bare tag, or URL) retains a
  section snapshot without pulling linked subsections.
- **Import Clowder…** (for example, `clowder:02HX` for the Yoneda lemma)
  retains tagged HTML pages and supported diagrams. See
  [Clowder workflow](https://github.com/flengyel/MRW/blob/main/docs/CLOWDER_WORKFLOW.md).
- **Import nLab Page…** retains a whole page or selected heading with MathML
  and inline SVG.
- **Import Source…**, **Add Source Plugin…**, and **Manage Source Plugins…**
  manage external JSON profiles or trusted local Python adapters without
  rebuilding the VSIX. **Reparse Saved Source…** creates a separate derived copy
  without moving annotations. See
  [Published sections](https://github.com/flengyel/MRW/blob/main/docs/STACKS_WORKFLOW.md)
  and [Source plugins](https://github.com/flengyel/MRW/blob/main/docs/SOURCE_PLUGINS.md).

Inside an imported source, toggle **Original page** vs. **Saved text** (or
**Open in browser**); switching views never overwrites retained text or moves
annotations.

### Zotero references and Pandoc citations

1. Start Zotero and enable **Settings → Advanced → Allow other applications on
   this computer to communicate with Zotero**.
2. Run **Connect Zotero…** (choose **Windows Zotero from WSL** when Zotero runs
   on Windows) and select a library.
3. Run **Find Zotero Reference…** to search, retain an attachment (**Open
   attachment…**), or insert a formatted citation (**Insert citation in note**,
   using ordinary Undo without auto-saving).
4. Run **Resume Zotero Reference…** to reopen retained metadata and attachments
   offline.

Bracketed Pandoc citations (`[@key]`) render in Markdown preview through your
configured Pandoc processor and bibliography or Better BibTeX library (use
**Refresh Citation Preview** to refresh). See
[Zotero workflow](https://github.com/flengyel/MRW/blob/main/docs/ZOTERO_WORKFLOW.md)
and
[Citation rendering in existing notes](https://github.com/flengyel/MRW/blob/main/docs/ZOTERO_WORKFLOW.md#citation-rendering-in-existing-notes).

## Outline works, Mathematical Atlases, and reading companions

- **Outline a Work…:** From a saved Markdown or LaTeX file, build an editable
  **Book or paper overview**, **Chapter or section overview**, or **Proof or
  equation** outline. See
  [Outline a book, chapter, or paper](https://github.com/flengyel/MRW/blob/main/docs/READING_OUTLINE_WORKFLOW.md#outline-a-book-chapter-or-paper).
- **Generate Mathematical Atlas…:** Select a theorem or proof in Markdown or
  LaTeX to open **Proof map** (citation graph), **Blueprint** (typeset
  statements and proofs), and **Reading list** (editable hypotheses and
  groupings). Right-click a selection in a linked note and choose **Retain
  Selection for Atlas Citation** to pin exact wording across edits, then
  **Return to Atlas** and **Save atlas revision**. Open saved `.mrw-atlas.json`
  files offline; use **Work through a proof…** and **Continue proof work** for
  guided proof outlines. See
  [Proof study workflow](https://github.com/flengyel/MRW/blob/main/docs/PROOF_STUDY_WORKFLOW.md).
- **Book Sampler… and Mathematics News…:** Enable either optional companion per
  workspace to draw statements by kind from indexed works or refresh selected
  RSS/Atom mathematics feeds on demand. See
  [Reading companions](https://github.com/flengyel/MRW/blob/main/docs/READING_COMPANIONS.md).

## Animate and check Artemov selector proofs

Play back concrete Hilbert Peano Arithmetic (PA) modus ponens proofs offline or
run a local Rust `ask-kernel` executable directly (no Python or shell):

- **Try offline immediately:** Choose **Examples… → Artemov selector proof (PA
  modus ponens)** or run **MRW: Play Artemov Proof…** (which lists saved
  `.mrw-selector.json` records, the bundled 31-line PA example, and a file
  browser).
- **Run live Rust checks:** Run **MRW: Run Artemov Selector Kernel (Modus
  Ponens)…** to pick one of three bundled `.buss` samples (`0 = 0` accepted,
  `1 = 1` accepted, or `1 = 1` vs. `0 = 0` antecedent mismatch) or choose your
  own `.buss` files. Run **MRW: Check Artemov Selector Kernel (Rust)** to
  verify your binary's SHA-256 and schema version.
- **Three synchronized views:** Switch between **Proof Net** (`1`, default,
  showing axiom links, contraction nodes, and an animated cut/detachment arch),
  **Gentzen Tree** (`2`, paper-style depth-bounded KaTeX derivations with
  selectable **vertical dots `⋮ 𝒟ᵢ`** or **dotted cones `△ 𝒟ᵢ`**, **Drill in**
  breadcrumbs or **Expand inline**, and automatic scale-to-fit), and **Hilbert
  Graph** (`3`, full DAG with reversible intermediate-vertex hiding). Press `C`
  to toggle **Logical core** vs. **Full proof**.
- **Scope:** Every verification record carries `scope: concrete_instance_only`;
  concrete replay does not establish the uniform PA theorem and never creates a
  Justification Logic `PremiseAdmission`. See
  [Selector kernel workflow](https://github.com/flengyel/MRW/blob/main/docs/SELECTOR_KERNEL_WORKFLOW.md).

## Inspect grounds with Justification Logic

1. Choose **Proofs → Justification… → Explore Euclid’s lemma** to compare the
   Bézout identity and unique-factorization proofs and inspect their explicit
   admissions.
2. Expand **Local checker setup → Build local checker** if needed (uses an
   existing Lean 4.32.2 toolchain on Linux x86-64/WSL; downloads nothing).
3. Choose **Search under these admissions** to retain checked routes and exact
   source snapshots. Use **Withdraw a ground…** to preview recorded route
   dependencies, check a successor context, and view a read-only comparison
   (**Found again**, **Earlier routes using the withdrawn ground**, and **Newly
   found in this search**) while keeping the earlier context and certificates
   intact; recover failed or interrupted runs via **Unfinished: …**.
4. To check arguments from your own notes, select Markdown text and choose
   **Justification… → Use selected Markdown text** (or **Use selection with
   saved passages…**), then **Write an inference** or **Correct inference**.

Checking verifies conditional composition under explicit admissions; an empty
bounded search is not a disproof. See
[Justification workflow](https://github.com/flengyel/MRW/blob/main/docs/JUSTIFICATION_WORKFLOW.md)
and [Grounds from existing notes](https://github.com/flengyel/MRW/blob/main/docs/SOURCE_GROUNDS_WORKFLOW.md).

## Compare papers with Lean and study Lean 4

- **Paper–Lean correspondence:** From a saved passage or atlas statement,
  choose **Compare with Lean declaration…**, select a trusted local Git checkout
  and declaration, and run **Read Lean declaration** (requires the pinned
  toolchain, a built Lake project, and Bubblewrap on Linux). Record judgments
  and reopen them via **Proofs → Correspondence review…** or **Earlier saved
  work → Correspondence reports…**.
- **Lean 4 lessons:** Choose **Examples… → Lean 4 lessons** and start with
  **Introduction and functions** (followed by **Implication as a function on
  proofs** and **Dependent application**). Install the optional official
  **Lean 4** extension (`leanprover.lean4`) on the workspace host to inspect
  live goals in InfoView (`#eval`, `#check`, and tactic states in
  `Study/Examples.lean`). Use **Lean Study Actions…**, **Resume Lean Study**,
  and **Return from Lean Study** to move between lessons, code, and notes. See
  [Lean study workflow](https://github.com/flengyel/MRW/blob/main/docs/LEAN_STUDY_WORKFLOW.md#icons-and-controls)
  and [Lean lesson packs](https://github.com/flengyel/MRW/blob/main/docs/LEAN_LESSON_PACKS.md).

## Retain and compare notebook results

Run and save Jupyter/SagePod notebooks in their normal kernel, then run
**Retain Notebook Result…** to snapshot exact code and outputs with optional
companion notes. Use **Open Retained Notebook Result…** to view read-only
outputs (or a text transcript without Jupyter), compare two captures, **Copy
link to this result** for your Markdown notes, or **Export Notebook
Provenance…** as a ZIP with W3C PROV accounts. Reopening and comparison never
start a kernel or run cells. See
[Notebook results](https://github.com/flengyel/MRW/blob/main/docs/NOTEBOOK_RESULTS.md)
and [SagePod setup](https://github.com/flengyel/MRW/blob/main/docs/GETTING_STARTED_WSL_SAGEPOD.md).

## Work through a difficult step

Optional source study keeps a selected passage beside recall questions and
attempts without affecting ordinary note reading:

1. Select a retained passage and run **Study Current Material**.
2. Choose **Enter a question** offline (or **Request questions from Codex** and
   **Import questions from clipboard**).
3. Record typed work or **Worked on paper**, choose **Submit answer** or
   **Pause / save**, and optionally **Keep for spaced review**. Use **Resume
   Study** to review due questions and unfinished attempts.
4. Manage saved studies with **Archive Study**, **Show Archived Studies**,
   **Delete Study…** (Trash with **Undo**), and **Show Deleted Studies**
   (**Restore study** or **Permanently delete study…**). Lifecycle actions never
   delete your ordinary notes, source annotations, or Lean files.

See [Active study workflow](https://github.com/flengyel/MRW/blob/main/docs/ACTIVE_STUDY_WORKFLOW.md).

## Examples

Open **Examples…** in the MRW **Commands** view to explore bundled materials
offline:

- **Operads from finite lists:** Companion to Chapter 1 of Heuts and Moerdijk
  with **Contents** navigation, TikZ diagram rendering, and **Annotate saved
  copy…**.
- **Counting fibers in simplicial tensors:** Ordered sets, Magnus expansion, and
  an order-two integral Lie homology boundary calculation.
- **Sums of odd integers:** Induction example with two practice questions.
- **Artemov selector proof (PA modus ponens):** 31-line checked Hilbert
  derivation animated in Proof Net, paper-style Gentzen Tree, and Hilbert Graph
  views.
- **Lean 4 lessons:** Built-in interactive Lean lessons and registered lesson
  packs.

## Save, resume, history, and diagnostics

| Work | Save | Resume |
| --- | --- | --- |
| Original document | **Ctrl+S** in its editor | **Reopen Document** or **Recent Documents…** |
| Reader annotation | **Save** in reader | **Open Saved Source… → Reader notes** |
| Optional study attempt | **Pause / save** | **Resume Study** |
| Optional proof-work question | **Save question** | **Continue proof work** |
| Lean lesson code and notes | **Ctrl+S** in ordinary editors | **Resume Lean Study** |
| Selector verification record | **Save Verification Record…** | **MRW: Play Artemov Proof…** |

- **Grouped menus:** **Commands** starts with **Open Document…**, **Open Saved
  Source…**, and **Recent Documents…**, followed by task groups (**Reading and
  notes**, **Sources and references**, **Calculation**, **Proofs**, **Tools and
  setup**, **Earlier saved work**). **Companions and setup status** displays
  installed/configured states without probing external services.
- **Usage history:** Use **Configure History… → Choose shared history
  directory…** to connect a synced `History/` folder (for example via
  Syncthing), **Inspect Study History** to review activity, and **Export Study
  History…** to export Markdown or JSON. See
  [Usage history](https://github.com/flengyel/MRW/blob/main/docs/USAGE_HISTORY.md).
- **MRW Diagnostics:** Install the optional companion VSIX for bounded read-only
  **Feature Use** and **Integrity and Data Hygiene** reports, opt-in weekly
  scheduling, and reviewable Codex handoffs. See
  [Diagnostics design](https://github.com/flengyel/MRW/blob/main/docs/DIAGNOSTICS_PLUGIN.md).
- **Troubleshooting:** If commands stop responding after installing a new VSIX,
  save open drafts and reload the VS Code window. Check **Output → Log (Remote
  Extension Host)** for activation errors. Notes and saved research do not need
  to be recreated.

## Further guides

- [Documents, Contents, and backlinks](https://github.com/flengyel/MRW/blob/main/docs/READING_OUTLINE_WORKFLOW.md)
- [Note links and Obsidian](https://github.com/flengyel/MRW/blob/main/docs/OBSIDIAN_WORKFLOW.md)
- [Artemov Selector Kernel workflow](https://github.com/flengyel/MRW/blob/main/docs/SELECTOR_KERNEL_WORKFLOW.md)
- [Reader AI assistance (Codex and OpenAI API)](https://github.com/flengyel/MRW/blob/main/docs/READER_AI_WORKFLOW.md)
- [Saved-work storage and recovery](https://github.com/flengyel/MRW/blob/main/docs/ARTIFACT_STORAGE.md)
- [SagePod computation in WSL2](https://github.com/flengyel/MRW/blob/main/docs/GETTING_STARTED_WSL_SAGEPOD.md)

Reopen this active build's instructions anytime with **MRW: Open Tutorial**.
