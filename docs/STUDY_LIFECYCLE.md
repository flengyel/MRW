# Archive, restore, and delete Studies

Manage optional saved Study records from the Command Palette without touching
ordinary notes, shared retained sources, proof-outline files, or Lean lesson
directories.

## Lifecycle commands

| Command | Behavior |
| --- | --- |
| **MRW: Resume Study** | Reopens active saved work. |
| **MRW: Archive Study** | Removes a study from active lists and automatic Resume while keeping all drafts, questions, attempts, responses, history, review enrollment, and due dates intact (reviews are suspended). |
| **MRW: Show Archived Studies** | Lists archived studies so you can inspect, restore, or delete them. |
| **MRW: Restore Study** | Returns an archived study to active use without creating a recall observation or altering review dates. |
| **MRW: Delete Study…** | Shows scope, moves the study to Trash, and offers immediate **Undo**. |
| **MRW: Show Deleted Studies** | Opens Trash so you can inspect, restore (returning the study to its prior active or archived state), or permanently delete studies. |
| **MRW: Permanently Delete Study…** | Operates only on trashed studies. Lists exact records being removed vs. shared records kept; cancelling leaves the study in Trash. |

### Inspecting and reopening archived or trashed studies

You can inspect archived or trashed studies (including their recorded Return
destination) without starting an attempt or review. Reopening the same source
never restores an archived or trashed study automatically—choose **Restore
saved study** or **Start new study** explicitly. After permanent deletion,
starting new work requires an explicit choice and receives a new study ID so
old study links never silently open a replacement.

## What permanent deletion removes vs. preserves

- **Removed:** The selected study's private record, drafts, attempts,
  responses, scheduling state, study-specific history events, and unshared
  snapshots.
- **Preserved:** Shared questions used by surviving studies, other studies'
  events in mixed history sessions, shared snapshots, retained source
  snapshots, separately attributed source annotations, ordinary notes,
  notebooks, Lean files, repositories, user exports, backups, and external
  copies.

Permanent deletion is application-level deletion, not cryptographic or disk
erasure.

## Saving and recovery

Before changing lifecycle state, MRW flushes pending view checkpoints and
shared-owner writes (a failed save blocks the transition and keeps your draft).
Archive and Trash never rewrite mathematical content or scheduling cards, and
stale webview messages are rejected after a state transition.

Lifecycle markers live beside study JSON files inside the existing
`active-studies-v1` and `study-history-v1` private workspace stores (an absent
marker means active, requiring no migration), and the recent-list cache
rebuilds from saved records even beyond its 30-row display cap.

### Crash-safe permanent deletion

1. MRW publishes a deletion intent containing only opaque IDs and snapshot
   digests, then serializes idempotent cleanup with history writes.
2. Interrupted history replacements retry from complete saved batches and clean
   up temporary files (an unreadable batch without a complete counterpart stops
   deletion rather than risking other work).
3. Interrupted deletions stay hidden and report failure; opening **Show Deleted
   Studies** or reopening the workspace retries cleanup.
4. Completion is reported only after all targeted files, events, and unshared
   snapshots are removed. The final tombstone stores only opaque study and
   source-selection IDs, an epoch, and deleted state—no titles, source text,
   answers, or responses.

Private JSON publication synchronizes both the file and its parent directory.
Single-writing-host rules still apply; these controls add no multi-host
coordination or study-store transfer.
