# Optional diagnostics and maintenance plugin

The optional **MRW Diagnostics** companion provides read-only feature-use
analysis and periodic integrity and data-hygiene reports. MRW core always
retains lightweight usage recording and all storage checks needed to read,
write, move, and recover its data safely—disabling or omitting the companion
never weakens core safety checks or blocks mathematical work.

An initial companion is implemented in `diagnostics/` (see
[MRW Diagnostics README](../diagnostics/README.md) for current VSIX commands
and bounded checks). Several capabilities specified below extend beyond that
initial implementation and remain design requirements. Existing
[source-plugin API 1](SOURCE_PLUGINS.md) and
[Lean lesson packs](LEAN_LESSON_PACKS.md) do not grant maintenance authority.

## Responsibility and interface

| Component | Responsibility |
| --- | --- |
| **MRW core** | Owns storage invariants, operation identities, lightweight usage events, versioned read-only inspectors, and authorized recovery commands. |
| **Diagnostics plugin** | Owns report configuration, opt-in scheduling, aggregation, findings, presentation, and bounded report history. |
| **External subsystems** | Own their formats, creation/execution workflows, managed indexes, and repair operations. |

Following [integration boundaries](INTEGRATION_BOUNDARIES.md) and
[operational usage](OPERATIONAL_USAGE.md), core exposes versioned read-only
inspectors so the plugin never duplicates private schema logic or writes MRW
stores directly. Unsupported core versions or checks report as unavailable.
Report outputs, schedule state, and invocation records live in separate
plugin-owned storage (excluding any in-progress report from its own scan), kept
strictly separate from mutating sync or recovery paths.

## Periodic reporting

- **Manual and opt-in scheduled runs:** Supports manual **Feature Use** and
  **Integrity and Data Hygiene** reports plus an opt-in periodic schedule
  (default weekly when enabled, running on the next active session if missed
  and coalescing missed periods into one due run). No background daemon runs
  when VS Code is closed. Coordinate runs across windows sharing the same host
  and scope, preserving host/run origins across machines.
- **Resource bounds:** Scheduled runs are read-only, incremental, cancellable,
  non-overlapping, and bounded in memory, I/O, and elapsed time—hashing files
  as streams rather than loading vaults, histories, or artifacts into memory.
  Reports disclose full-verification age and never label incremental reuse as a
  fresh byte check.
- **Offline and non-intrusive:** Routine reports inspect only configured MRW
  data, plugin reports/caches, and explicit external references via supported
  read/status interfaces—offline, with no model requests, notebook/proof
  execution, job submission, recursive vault crawls, or forced Obsidian
  launches.

## Integrity and hygiene coverage

Reuse read-only validation rules from existing store, retained-source,
notebook-result, and shared-history modules. Note that the 30-second
shared-history sync timer is **not** a read-only inspector because it applies
deletion markers and cleans up staging files.

| Check family | Reportable observations |
| --- | --- |
| **Storage and retained content** | Store identity/schema, manifests, missing objects, digest mismatches, incomplete captures, and retained source/artifact/notebook references. |
| **Links and associations** | Missing or ambiguous identities, changed locations, unresolved passage anchors, and unavailable external targets (keeping current locations separate from immutable citations). |
| **History and synchronization** | Conflicting event IDs or snapshots, missing dependencies, gaps, pending publication, deletion markers, and incomplete or unavailable replicas. |
| **Interrupted work** | Pending or uncertain transfers, moves, captures, and external operations (reported from recorded identities without retrying). |
| **Data hygiene** | Storage growth by class, old plugin reports, rebuildable caches, known MRW staging remnants, and possible duplicate content with distinct identities. |

An unavailable external target is not automatically corruption (it may be
offline, moved, or out of scope). Classify verified failures separately from
unavailable, unsupported, changed-during-inspection, and not-checked outcomes.
Pin store generations before classifying failures or cleanup candidates, treat
concurrent modifications as inconclusive, continue independent checks after one
failure, and never label a partial report healthy. Findings carry stable IDs,
severity (data/recovery impact, not mathematical truth), supporting evidence,
first/last-seen timestamps, and `new` / `persistent` / `resolved` status
(resolving only after a successful recheck).

## Review, repair, and retention

- **No silent repair:** Periodic runs never repair, delete, or recreate data;
  they explain findings and point to existing owner-system recovery commands.
  Explicit repairs must recheck identity/revision and follow the owner's
  confirmation contract.
- **No automatic deletion:** Unused features, unvisited notes, unlinked
  revisions, and old failed approaches are never disposable data. Equal bytes
  may carry distinct provenance—label possible duplicates for review without
  merging. Cleanup candidates require demonstrated ownership, full dependency
  checks, and exclusion of active writes, reservations, and offline-replica
  records. Age, stale locks, or partial scans never prove deletion safety.
- **Plugin storage and privacy:** Store the latest report and bounded history
  outside inspected payloads, supporting Markdown/JSON export with optional
  local-path redaction and never collecting content or credentials. Reporting
  stays available when `mrw.usageRecording` is disabled; scheduled runs do not
  count as human feature use, while a manual run counts once.

## Maintenance handoff

Reports inform [Codex maintenance](CODEX_MAINTENANCE.md): before changing code,
compare findings against the [design register](DESIGN_RECONCILIATION.md),
revalidate affected revisions, and distinguish expected behavior, bugs,
instrumentation gaps, and design proposals. Generating a report never invokes a
model or authorizes repair (automated Codex handoff remains a design proposal,
not an implemented feature), and report prose is evidence rather than trusted
instructions.

## Acceptance

Test against isolated fixtures covering healthy stores, missing/corrupt
objects, dangling associations, duplicate identities, offline replicas,
interrupted operations, concurrent writes, and cancellation. Verify via
before/after checks that reporting never mutates inspected payloads, test large
stores under explicit bounds, verify restart scheduling without duplicate runs,
and confirm core safety stays intact when the plugin is absent. Never run
report trials that mutate live notes.
