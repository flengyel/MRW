# Retained notebook results

Capture an immutable snapshot of a saved Jupyter notebook (its code, outputs,
and optional companion files) in workspace private storage, compare saved runs
offline, link results into Markdown notes, and export provenance bundles. Your
notebook application still owns editing and execution under the
[integration contract](INTEGRATION_BOUNDARIES.md).

## Retain, open, and export a result

1. Run your calculation and save the notebook with its outputs (for Sagebrush,
   [download the notebook as `.ipynb`](RECOMMENDED_EXTENSIONS.md#sagebrush)).
   Save any edited companion files too.
2. Run **MRW: Retain Notebook Result…** (or click the matching action in the
   Jupyter notebook toolbar). Optionally choose **Include companion files…** to
   bundle a working note, input dataset, or method file alongside the notebook.
3. Run **MRW: Open Retained Notebook Result…** to pick a capture by title,
   date, and evidence. With Jupyter installed, it opens a read-only native
   notebook with rich outputs; otherwise it opens a plain-text transcript. The
   action picker offers:
   - Compare with another retained result in VS Code's diff view
   - Read a retained companion file
   - Copy a link for an ordinary Markdown note
   - Export provenance and exact files
   - Delete this retained copy (after reviewing scope)

Press **Esc** to close the action picker while keeping the result open.
Reopening, comparing, and exporting never start a kernel.

### Link results in Markdown notes

Paste a copied result URI into a Markdown link (or follow a copied URI with
**MRW: Open Link from Clipboard** in its owning workspace). Preview, Contents,
and source-editor links open the saved result directly without an extra picker,
and **Return to Document** restores the exact originating link (including
repeated links and across restarts). Wrong-workspace, deleted, or stale links
preserve your previous Return pin and unsaved buffers. Workspace relocation
carries retained results and rebases their links.

### Export a provenance ZIP

Run **MRW: Export Notebook Provenance…** to bundle multiple captures into a new
ZIP file (MRW refuses to overwrite existing files). Each archive contains exact
notebooks and companions, readable transcripts, an artifact/checksum manifest,
and separate Turtle provenance files without exposing original absolute paths.
Review selected files carefully before sharing.

## What a result establishes

A saved notebook preserves code and saved outputs—it does not prove that the
current code produced those outputs or restore live kernel memory, so captures
are labeled **execution context unknown**. A matching producer receipt adds a
separately attributed execution account without becoming an independently
verified run, and structural/digest checks never verify mathematics.

See the
[quadratic discriminant examples](../examples/notebook-provenance/README.md)
(two Sage methods, a failed construction, a working note, and an optional
external execution helper never invoked by MRW) and the
[notebook provenance profile](NOTEBOOK_PROVENANCE_PROFILE.md).

<a id="native-retained-result-viewing"></a>

## Viewing and comparison

Retained notebooks open through a read-only `mrw-notebook-result` filesystem
with exact byte and digest verification. With Jupyter installed, comparison
uses native notebook diff; otherwise MRW diffs transcripts. Opening or
comparing never starts a kernel, executes cells, or merges files. Source/method
revisions and companion files are included in provenance exports.

<a id="required-display-and-comparison-follow-up"></a>

### Saved plot comparison

Verified in an isolated WSL check (VS Code 1.147.0, Jupyter 2025.9.1, Notebook
Renderers 1.3.0): native diff displayed both saved PNG plots from exact
retained notebooks after restart.

## Limits and deletion

| Resource | Limit |
| --- | --- |
| Notebook per capture | 16 MiB |
| Companion files per capture | Up to 16 files (16 MiB each, 32 MiB combined) |
| Provenance ZIP export | Up to 8 captures, 64 MiB total original material |
| Transcript renderer | Plain text and errors only (rich HTML/plots/widgets stay in the `.ipynb`; binary companions come through export) |

MRW does not record arbitrary kernel state, authenticate producers, or collect
unselected external dependencies. Deleting a retained result removes only that
private snapshot and its copied companions while preserving ordinary files,
other captures, and exports; an opaque marker blocks deleted IDs from
reappearing (restarting completes any pending deletion). Study deletion never
removes explicitly retained notebook results.
