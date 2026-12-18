# Workspace relocation

Relocate a complete MRW workspace—preserving its identity, ordinary project
files, retained sources, annotations, Studies, history, and working links—using
**MRW: Move Workspace…** and **MRW: Recover Workspace Move**.

The name **MRW** is generic; workspace identity is never derived from the
creating command or topic. Unlike the narrower
[saved-work artifact mover](ARTIFACT_STORAGE.md#what-moves), **Move Workspace…**
includes private workspace stores (Studies, history, and settings). Because a
filesystem rename alone cannot atomically update a directory, VS Code's state
databases, and routing links in external notes, MRW coordinates relocation
through a verified copy-and-commit protocol.

## Using the commands

1. Open your saved `.code-workspace` file (its containing directory must be one
   of its workspace folders). Save all native editors and notebooks, finish or
   copy unsent reader/Ask drafts, close other MRW windows using this workspace
   or a store inside it, and stop builds or other processes writing inside it.
2. Run **MRW: Move Workspace…** and enter a new absolute directory path on
   persistent Linux storage (parent must exist; destination must not exist).
   Review the scope confirmation and keep workspace files untouched until the
   destination opens. External notes folders, externally stored sources, and
   shared history stay in place.
3. MRW checkpoints study drafts and pending history, closes its write gate,
   inventories and copies files, verifies the destination, and rechecks the
   source before committing—never deleting source files.
4. Choose **Open moved workspace** to reopen in this window (restarting
   extensions). Ordinary file tabs and revision-matched text selections
   restore automatically; use **Resume** for saved readers and studies. Other
   extensions' transient panels and editor Undo stacks are not copied.
5. After an interruption or uncertain write, run **MRW: Recover Workspace
   Move**. Pre-commit interruptions leave the original authoritative (keeping
   the incomplete destination for inspection); post-commit recovery activates
   the verified destination and refuses any candidate modified before first
   activation.

Your original directory and original private storage remain untouched as
backups. Creating a default workspace remains separate from merging multiple
earlier workspaces.

## Required transaction invariants

1. **Explicit inventory:** Enumerate actual workspace stores, settings, study
   state, history, project roots, and resumption pins; leave external vaults,
   shared sources, and unrelated workspaces untouched.
2. **Settled session:** Account for dirty buffers, reader drafts, unsent
   requests, pending writes, and concurrent writers without editing live VS
   Code databases or assuming an idle UI means no pending saves.
3. **Verified non-destructive staging:** Never overwrite occupied paths;
   preserve relative/absolute folder mappings and keep retained source
   revisions and exact passages byte-identical.
4. **Single durable authority switch:** Commit one synchronized record only
   after verification; ambiguous outcomes block further writes rather than
   creating split-brain authorities.
5. **Explicit host reopening:** Treat VS Code window reopening as a separate
   recoverable step while keeping originals intact until destination checks
   pass.
6. **Routing preservation:** Preserve qualified source IDs, revisions, and
   passages without silently rewriting mathematical notes or Obsidian configs.

Same-filesystem and cross-filesystem moves obey the same recovery contract (no
cross-filesystem rename atomicity is claimed). Repeated recovery is idempotent
and never resurrects deleted studies or drops archived states, reader diagrams,
drafts, or history events.

## Authority, locations, and identity

- **Host-local transaction journal:** Stored in MRW global storage under
  `workspace-moves-v1/` (recording intent, file hashes, and committed/aborted
  state). Synchronized atomic record replacement switches authority; Linux
  `flock` (`util-linux`) serializes moves, recovery, and session registration
  with kernel lock release on process exit. Retired sessions reject writes
  after commit. Transactions are host-local and do not transfer across machines
  or VS Code profiles.
- **Destination private data:** The moved workspace carries
  `.mrw-workspace-data/` containing private MRW stores, workspace settings and
  state snapshot, and file-tab locations (never copying or editing VS Code's
  live state database). First activation verifies the complete candidate before
  enabling writes.
- **Locators and links:** Navigation and study pins store relative paths paired
  with a workspace or notes root (external notes keep their original root, so
  changing `mrw.notesFolder` never redirects them). Study IDs, lifecycle
  markers, proof-graph selections, and session identity survive intact;
  retained sources, annotations, and immutable history batches are never
  rewritten. Workspace settings pointing inside the moved root update in the
  candidate while note contents stay byte-identical. Links delivered to a
  retired workspace offer **Copy link and open moved workspace** followed by
  **Open Link from Clipboard**.

## Bounds and remaining limits

| Constraint | Policy / limit |
| --- | --- |
| Supported hosts | Local Linux filesystems (including WSL2 and Linux Remote - SSH) |
| Rejected destinations | Windows (`/mnt/c`), network, and memory-backed mounts; symlinked root paths; occupied destinations; special files |
| Size / entry cap | 8 GiB or 100,000 entries |
| Symlinks | Forbidden inside private MRW storage; ordinary directory symlinks are preserved as links (not traversed; internal targets adjust while external targets stay external) |
| Nested shared history | Move any shared-history directory outside the workspace before running **Move Workspace…** |
| Session blockers | Dirty native buffers and unsent reader/Ask drafts block the move (study drafts checkpoint automatically) |

The atomic commit governs MRW authority only—it cannot atomically relocate the
VS Code process, other extensions, or running external programs. Reopen
unsupported transient tabs through their own tools.

## Acceptance

Verify relocation only on disposable workspaces (never migrate genuine user
work as a test) containing ordinary notes, links, an annotated retained source,
a Lean working copy, an unfinished study, archived/trashed studies, and
recorded history. Cover cancellation, occupied destinations, concurrent/stale
writes, pre- and post-commit failures, repeated recovery, and both
same-filesystem and cross-filesystem moves, reporting native host observations
separately from storage and API checks.
