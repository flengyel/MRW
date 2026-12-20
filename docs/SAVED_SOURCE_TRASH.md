# Delete and restore saved sources

Move a retained saved source to reversible Trash without modifying original
documents, vault notes, other saved sources, or studies.

## Move to Trash and restore

1. Open the saved source, expand **Source details and tools**, and choose
   **Move to Trash…** (or run **MRW: Delete Saved Source…** from the Command
   Palette to pick a saved source). Save or cancel any unsaved reader draft
   first.
2. Confirm the scope dialog (cancelling changes nothing). Trash hides the copy
   from active saved-source and document-search lists while keeping its exact
   source revision, passages, annotations, diagrams, supporting artifacts, and
   note associations intact (Trash does not reclaim disk space, and there is no
   permanent-delete control for saved sources).
3. Restore anytime by clicking **Undo** in the confirmation notification, or by
   running **Restore saved source from Trash…** (under **Sources and
   references** or **Open Saved Source…**, even after restart or when no active
   copies remain). Restoration reuses the original identity and revisions with
   no reacquisition or note copying.

### Links to a trashed copy

Existing exact retained links still open a trashed copy read-only with its
Trash status and a **Restore** button, allowing you to read and copy the
retained passage. Edits, new links, diagram compilation, and reimporting that
exact saved identity stay blocked until restored (a different upstream revision
remains a separate capture, and MRW never redirects the old link).

## Storage and recovery

The artifact coordinator publishes each Trash/Restore transition in complete
generations using a bounded `source-status.json` record inside the source
directory whose revision increments on every transition (sources without this
file remain active, and source JSON/bytes never change). Managed moves and
opening a store on a fresh host preserve Trash status.

- Stale selections or Undo clicks cannot reverse a newer transition.
- If publication fails or its outcome is uncertain, open readers and drafts
  stay usable while further private writes block for that session. Reload and
  run **MRW: Recover Artifact Move** if required—MRW verifies the observed HEAD
  rather than blindly retrying.
- Share a store only with MRW versions supporting Trash; host-local writer
  exclusion still applies (this is not a distributed deletion protocol).
