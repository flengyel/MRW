# Read recorded activity

Run **MRW: Inspect Study History** to open a compact activity view listing
recorded MRW commands and substantive saved-study events—with timestamp,
software version, session, and outcome—without creating a Study or question
record.

## What the activity view shows

- **Compact summary:** Collapses repeated startup inventories and availability
  snapshots to one count, omits empty study-measure tables and raw event dumps,
  and excludes scheduled, test, demo, and development records from ordinary
  production activity. Opening the view adds no visible report-opening row.
- **Ordering and display cap:** Shows up to **100 activity entries** (loading
  underlying private/shared history itself is not capped by this display
  limit). Sessions sort by reported timestamp while preserving sequence order
  within each session even if a wall clock steps backward. Separate writers'
  clocks may differ; MRW never synthesizes a cross-device total order or treats
  an absent record as zero work.
- **Outcome links and notices:** Operation endings match explicit invocation
  links, labeling missing, inconsistent, or ambiguous links. A completed
  handler means MRW returned—not that an external proof or calculation
  succeeded. Recording gaps, disabled-recording periods, snapshot conflicts,
  and unclean session endings appear in a brief **Notices** section.

## Detailed exports and diagnostics

- **MRW: Export Study History… → Detailed comparison and coverage:** Writes
  full usage tables and study measurements in Markdown.
- **MRW: Export Study History… → Events and submitted snapshots:** Exports JSON
  records with retained submitted work.

The compact view never reads submitted snapshot bodies, rewrites records, or
deletes evidence. For bounded periodic feature-use inspection, see the optional
[MRW Diagnostics plugin](DIAGNOSTICS_PLUGIN.md); see also
[Shared usage history](USAGE_HISTORY.md) and
[Operational usage](OPERATIONAL_USAGE.md).
