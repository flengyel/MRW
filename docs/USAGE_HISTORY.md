# Shared usage and interaction history

Inspect command activity and study history locally or share immutable history
batches across hosts through an existing synchronization folder (such as
Syncthing or SyncTrayzor).

| Command | Purpose |
| --- | --- |
| **MRW: Inspect Study History** | Opens a compact activity view (works without creating a Study), listing recorded commands and substantive study events while collapsing repeated startup checks ([History activity view](HISTORY_ACTIVITY_VIEW.md)). |
| **MRW: Export Study History…** | Exports **Detailed comparison and coverage** (Markdown) or inspectable JSON with events and submitted snapshots using ordinary Save (refuses overwrites). |
| **MRW: Configure History…** | Connects, reimports, retries, or disconnects a shared `History/` directory, or toggles `mrw.usageRecording`. |

For separate periodic feature-use and integrity reports, see the optional
[MRW Diagnostics plugin](DIAGNOSTICS_PLUGIN.md) (its opt-in schedule is
independent of the history sync timer). Standing coverage rules live in
[Operational usage](OPERATIONAL_USAGE.md) and
[Design reconciliation](DESIGN_RECONCILIATION.md).

## Connect a shared history directory

1. Run **MRW: Configure History… → Choose shared history directory…** and pick
   an MRW data directory on the extension host (in WSL2, Windows folders use
   `/mnt/c/…`).
2. Confirm **Import and Connect**. MRW publishes existing private history and
   required snapshots, verifies them by reading them back, and switches the
   connection only after verification succeeds (cancelling, missing private
   snapshots, or conflicting event copies leave the prior connection and files
   intact; original private files stay available for recovery).
3. Synchronize the directory with your existing Syncthing/SyncTrayzor setup,
   then select the synchronized copy on another host through the same command.

### Directory and lifecycle controls

- **Managed scope:** MRW manages only `History/` under the selected directory
  (independent of **MRW: Notes Folder**, though it may live inside an already
  synced notes folder). MRW refuses an occupied `History/` directory lacking
  its format marker and never scans or edits unrelated notes.
- **Connection authority:** The `mrw.dataDirectory` machine setting only
  suggests a path; each workspace stores its verified connection privately.
  Independently initialized collections are not interchangeable.
- **Maintenance actions:**
  - **Reimport private history:** Re-verifies and publishes private history
    without duplicating event IDs.
  - **Retry shared history:** Flushes pending batches and refreshes available
    sessions (MRW also checks every 30 seconds after the recorder starts and
    whenever Inspect/Export opens).
  - **Disconnect shared history:** Keeps both copies after pending batches and
    unverified deletion markers are delivered.

## What is shared

The existing recorder publishes complete immutable schema-1 batches grouped by
study (so deleting one study never rewrites another's records), containing
writer ID, logical workspace ID, study scope, original event IDs, sequences,
timestamps, origin, software versions, explicit links, and required snapshots
(shared snapshots may appear in multiple batches to protect surviving
references).

- **Portable identifiers:** Writer IDs live in host-local global storage (WSL,
  SSH, and other installations get distinct IDs); logical workspace IDs live in
  private workspace storage without exposing mount paths. Legacy events without
  a writer ID stay labeled by import workspace rather than inventing a writer.
  Qualified source references and revision hashes stay qualified.
- **Portable snapshots and locators:** File locators convert to opaque
  `mrw-location:` references (never pretending to open files on another host,
  while private originals keep real locators). Shared snapshots keep their
  original ID alongside `representation: portable-v1` and a separate `sha256`
  for the portable bytes (verified on import; exports label the representation).
  Mathematical prose and formulas are never interpreted as paths.
- **Never shared:** Credentials, writer identities, locks, caches, UI state,
  **active drafts, Study checkpoints, review scheduling, and the saved-source
  store** stay host-local under their existing single-writer rules.

## Offline use, conflicts, and deletion

### Outbox and conflict handling

- Batches are staged, flushed, published with no-overwrite semantics, read
  back, and directory-synced. Failed publications stay queued in the host-local
  outbox (bounded to **128 batches / 16 MiB**, **2 MiB per batch**).
- Unavailable or invalid shared directories never block ordinary reading or
  private study saves. Queue overflow records a durable gap while private
  originals stay available for **Reimport private history**; recovery also
  catches private commits that did not reach the outbox before process exit.
- Identical event IDs and payloads deduplicate once. Conflicting payloads for
  the same event ID, snapshot conflicts, and missing snapshots are reported and
  excluded from derived results—synchronizer conflict filenames and cross-host
  clocks never pick a winner, and missing/contradictory study evidence is never
  converted into a grade.

### Permanent study deletion across hosts

Permanent Study deletion first writes an opaque local marker, publishes it once
the shared directory is reachable, removes accessible batches (including
interrupted staging files) for that study, and filters late arrivals while
preserving other studies' batches and shared snapshots. Hosts remember seen
markers offline. Disconnected hosts, exported reports, and backups may retain
earlier copies until synchronized (disclosed in the confirmation dialog).
Pending deletions cannot be bypassed by switching or disconnecting the
directory.

## Inspect, export, and disable recording

**MRW: Inspect Study History** covers all available workspace history (not only
the active study). **MRW: Export Study History…** exports selected sessions
with linked supporting context to Markdown or JSON without overwriting existing
files.

Detailed exports group usage by feature, writer/import origin, UTC calendar
date, software version, and commit—reporting invocations, completion,
cancellation, failure, duration, and writer-reported last use (without assuming
clock agreement or matching unlinked legacy outcomes by timestamp).

### Coverage and interpretation

- **Command inventory:** Distinguishes registered/available commands from
  commands disabled in Restricted Mode; availability means entry-point
  registration, not that optional external tools are installed or will succeed.
- **Outcomes:** Bridge calls, validated Study actions, and explicit
  cancellations carry invocation/outcome links; completion means the handler
  returned, not mathematical success.
- **Boundaries:** Nested bridge calls stay diagnostic observations rather than
  extra feature counts, and typing is never counted. "Unused" means zero
  recorded invocations in the period for an inventoried available feature—not
  missing coverage or offline devices. Counts never measure comprehension,
  usefulness, or mathematical correctness.

### Turn off usage recording

Choose **Configure History… → Turn off usage recording** (or disable
`mrw.usageRecording`) to stop recording new command/bridge/action counts and
durations. Earlier records and Study submission snapshots remain untouched.
Usage counts never capture arguments, prompt text, returned prose, or error
prose. See [Active study history and export](ACTIVE_STUDY_WORKFLOW.md#history-and-export).
