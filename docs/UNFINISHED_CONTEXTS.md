# Resume an unfinished justification context

If a justification route search fails, is interrupted, or its reader closes
before completing, MRW retains the exact pending request so you can resume it
after a restart by choosing **Proofs → Justification… → Unfinished: …**.

## How pending intents work

1. Before invoking Lean, search publishes an immutable `mrw.route-intent` under
   the justification store's `pending/` directory, validating and retaining the
   request, exact source snapshots, and Return pin (simply opening an example
   saves nothing, and a failed initial save never starts Lean).
2. If saving is uncertain, retry explicitly with the same request ID; MRW
   reuses the first captured Return location.
3. The picker derives unfinished vs. completed status from exact retained
   results—never promoting a saved intent into a checked result. If a late
   completed result exists, MRW opens that result rather than re-searching,
   suppresses the unfinished entry, and preserves earlier intent bytes.

## Return pins, storage, and limits

- **Return destinations:** Workspace paths use relative-location encoding, and
  external notes keep their original notes root so changing `mrw.notesFolder`
  never redirects earlier Return pins. Normal authorization and exact-revision
  checks apply; MRW never saves or reconstructs ordinary editor buffers.
- **Managed storage:** Pending-only stores participate in discovery, managed
  moves, interrupted-HEAD recovery, and private file locking. Inputs, catalog
  entries, and total justification bytes remain bounded, and unpublished
  staging stays preserved without appearing as finished work.
- **Scope:** Formal checking stays relative to supplied admissions; general
  proof search and automatic paper–Lean correspondence checking remain outside
  this workflow. Use [Write and correct an inference](SOURCE_GROUNDS_WORKFLOW.md)
  to assemble a new context from selected sources.
