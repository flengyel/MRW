# Choose where MRW keeps saved work

MRW stores retained sources, outlines, annotations, and associated records
separately from your ordinary notes and notebooks. Each saved-work operation
applies to one VS Code workspace and leaves your ordinary notes and notebooks
at their existing paths.

| Goal | Command | Scope |
| --- | --- | --- |
| Inspect current storage path | **MRW: Show Artifact Location** | Reports active saved-work directory for this workspace |
| Connect to an existing saved-work copy | **MRW: Open Saved Work Directory…** | Binds this workspace without moving files |
| Move saved artifacts to a new directory | **MRW: Move Saved Work Directory…** | Moves saved sources, annotations, outlines, investigations, justification, and model-call records |
| Rename a single-folder study | **MRW: Prepare Folder Rename…** → **MRW: Reconnect Saved Work After Folder Rename…** | Stages artifacts in host-local storage across a folder rename ([Folder rename workflow](FOLDER_RENAME_WORKFLOW.md)) |
| Relocate an entire MRW workspace (including Studies & history) | **MRW: Move Workspace…** | Copies and verifies the workspace and private MRW stores ([Workspace relocation](WORKSPACE_RELOCATION_DESIGN.md)) |

Complete or cancel (**Esc**) any input or confirmation dialog before starting
another record operation. Completion notifications do not block reading.

## Move this workspace's saved artifacts

1. Save reader annotations and human investigation summaries, finish any active
   MRW request, and close other MRW windows using this store (ordinary notes
   and notebooks may remain open).
2. Run **MRW: Show Artifact Location** in the target workspace.
3. Run **MRW: Move Saved Work Directory…** and enter an absolute **new
   directory** on the Linux, WSL2, or Linux Remote - SSH workspace host whose
   parent directory already exists.
4. Review the current directory, destination, affected project folders, and
   workspace scope, then choose **Move saved work** to commit.
5. Verify the reported effective directory (open readers rebind automatically;
   run **MRW: Show Artifact Location** anytime to confirm).

### Destination requirements

- `mrw.artifactMoveDestination` only pre-fills the suggested path—changing the
  setting never switches stores, initializes a store, or moves files.
- MRW refuses existing directories (use **Open Saved Work Directory…**
  instead; MRW never merges stores), symlinks, redirected paths, self-moves,
  ancestor/descendant moves, and paths overlapping host-local VS Code storage.
- The destination filesystem must support private permissions, atomic
  replacement, hard-link publication, and directory synchronization.
  Windows-backed private storage remains unqualified—do not treat pausing sync
  or closing Obsidian as a remedy for failed capability checks. Keep ordinary
  Windows-vault notes in place while keeping MRW's private store on Linux.

## What moves

The saved-work mover transfers supported source, investigation, justification,
and model-call records—including records for project folders no longer open in
the workspace (the confirmation dialog lists every project root):

| Saved material | Storage layout and handling |
| --- | --- |
| Exact retained UTF-8 sources | `outlines-PROJECT_HASH/OUTLINE_ID/source-HASH.bin` (immutable bytes) |
| Supplied evidence attachments | Matching `artifact-HASH.bin` files with separate evidence distinctions |
| Outline/region identity, spans, context, and attributed annotations | `outline.json`, preserved verbatim |
| Obsidian return destinations and labels | `obsidian-links.json` (no note prose) |
| Reader diagram renderings | `diagram-renders.json` + immutable SVG `artifact-HASH.bin` blobs |
| Saved investigation question, correction, conclusion, and pending work | `investigation-PROJECT_HASH/active.json` |
| Justification results, unfinished requests, and proposal preparations | `justification-PROJECT_HASH/` (including `pending/` and `preparations/`) |
| Retained terminal model-call records | Workspace `model-calls/*.json` |
| Required external parent/child records | Exact verified copies retained as dependencies (externals left untouched) |
| Persistent store/project identity and compatibility mappings | Added once and preserved on later moves or adoptions |

### What stays outside the move

- **Ordinary files:** Source documents, Markdown/Obsidian notes, notebooks,
  scans/PDFs, explicit exports, and unknown files in old MRW directories remain
  untouched. Reconcile or end unresolved transmissions before moving or opening
  a copied store (migration never sends network requests).
- **Host-local state:** Active-location bindings, transaction/recovery
  journals, writer/publication locks, output reservations, credentials, caches,
  UI/session state, VS Code return markers, ordinary document recovery, trusted
  tool settings, and build/runtime outputs always remain outside the chosen
  directory.
- **Excluded workspace stores:** Active Study checkpoints, study/interaction
  history, and retained notebook results are outside this command—use
  [Move Workspace…](WORKSPACE_RELOCATION_DESIGN.md) to move private workspace
  stores.

## Commit, cancellation, and recovery

MRW acquires writer exclusion, records content hashes and deletion identities,
stages a full copy **on the destination filesystem**, verifies all content and
dependencies plus unchanged source files, durably publishes the destination,
and atomically replaces and synchronizes one **host-local active-store
binding** as the authority switch.

- **Interrupted before commit:** The original remains authoritative and intact.
  Run **MRW: Recover Artifact Move** (an incomplete staging directory lacking a
  complete deletion inventory is preserved for inspection and its path is
  reported).
- **Interrupted after commit:** The destination is authoritative. Cleanup
  deletes only inventoried MRW-owned files with matching identity and bytes,
  never recursively deleting enclosing VS Code directories or changed/unrelated
  files. If MRW reports **Move committed; old copies still need cleanup**, run
  **MRW: Recover Artifact Move**—writes stay blocked until recovery completes,
  and you must never copy the old store back over the destination.
- **Uncertain binding sync:** Both copies are preserved and writes block;
  recovery compares the live binding against recorded alternatives, verifies
  contents, and synchronizes it without trusting timestamps.
- **Unavailable bound directory:** MRW reports an error and never creates an
  empty replacement. Restore the mount and run recovery or refresh. Run **MRW:
  Refresh Artifact Location** in another already-open local window to rebind it
  while keeping reader drafts.

Locks coordinate local processes within one VS Code user-data installation—not
multiple computers, profiles, or manual filesystem edits. Always keep only one
active writing installation per store.

## Open a complete synchronized copy on another computer

Relocation and network synchronization are separate. Use your own sync tool
only on filesystems preserving private permissions and atomic publication:

1. Stop writing on the first computer, finish any recovery, and close MRW
   windows using the store. Wait until synchronization copies the **entire**
   artifact directory (identity, manifest, and generation files) and verify
   ownership/permissions on the receiving Linux host (Windows-backed private
   stores are unqualified).
2. On the receiving computer, open a workspace with one local folder per stored
   project and **no** existing MRW saved artifacts or binding (no replace/merge
   is supported).
3. Run **MRW: Open Saved Work Directory…**, pick the complete local copy, map
   each stored project explicitly to its local folder, and confirm **Open saved
   work** along with the single-writer requirement.
4. MRW verifies every file hash and dependency before binding (matching path
   names alone never establish identity).
5. Before switching back, stop writing, close MRW, and wait for complete sync.

Missing bytes, altered records, unexpected active-generation files, and
Syncthing conflict copies raise explicit unavailable/conflict errors; restore a
consistent copy externally (MRW never merges conflicts). Simultaneous writers
whose updates have not yet synced cannot be detected locally, so strict
single-writer handover is mandatory. A second-host sync acceptance check has
not been run in the tested environment.

## Existing links and boundaries

- **Logical identity and `mrw-outline:v1` compatibility:** Moved stores keep a
  persistent UUID, path-independent project IDs, and verified compatibility
  mappings so earlier `mrw-outline:v1` references and exact pinned ranges
  continue to resolve without rewriting immutable provenance.
- **Opening links on another computer:** Open your mapped local workspace and
  run **MRW: Open Link from Clipboard** with the old link (because the link's
  saved workspace address may still name the first computer). Original-file
  jumps may be unavailable if the source file path does not exist locally, but
  exact retained passages and Obsidian associations remain accessible.
- **Separate from notes:** Copying or syncing Markdown notes never copies MRW
  saved work, and MRW never copies or rewrites your Obsidian vault.

| Limit | Bound / constraint |
| --- | --- |
| Inventoried files / aggregate size | 20,000 files, 512 MiB (including retained unreferenced generations) |
| Copy-on-write disk headroom | Managed writes publish full generations and may temporarily need another full copy's space |
| Project-folder mappings | Fixed at store creation or adoption |
| Out of scope | Native Windows backend portability and hardware/driver/sync power-loss certification |

## Saved-source Trash

`source-status.json` is a bounded, revision-checked status record inside each
saved-source directory included in inventory and generation hashes, validation,
moves, and adoption. Trash never erases source payloads or annotations. See
[Saved source Trash](SAVED_SOURCE_TRASH.md).
