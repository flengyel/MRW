# Proof outlines and vertex deletion

Open an explicit proof outline (`.mrw-proof.json`) to inspect its claims,
sources, and proposed dependencies. **Delete vertex** simplifies the displayed
graph while preserving all original steps so you can reverse any deletion. This
viewer is a reading aid, not a proof checker.

If an outline does not finish loading within 15 seconds, choose **Retry** to
request it again. Host errors and rendering failures appear directly in the
view.

<a id="graph-and-tagged-stacks-passage-0160"></a>

## Graph and tagged Stacks passage

### Open an outline and inspect vertices

Run **MRW: Open Proof Outline…** and choose a `.mrw-proof.json` file in the
workspace (the command also uses the active `.mrw-proof.json` editor). When
editing a `.mrw-proof.json` file, click the **Open Proof Outline** icon in the
editor title bar to open the interactive graph directly without leaving the
editor. Opening an outline starts no network request, model call, or Lean job.

Each claim displays its statement, attributed explanation, variables or
hypotheses, and source citations. The graph shows dependency paths; derivations
under each claim list premises needed **jointly**, while separate derivations
represent alternatives.

- **Select a vertex:** Click any vertex (or use the keyboard) to highlight its
  connected vertices and arrows and show its corresponding Stacks tag beside the
  graph.
- **Pan and zoom:** Drag to pan; use the scroll wheel or **− / Fit / +** to
  zoom.
- **Search:** Type in **Find a claim** and press **Enter** to locate a vertex.
- **Inspect derivations:** View original joint-premise derivations under
  **Premises and original steps** and **All displayed claims and derivations**.
- **Motion:** Deletion and restoration animate layout transitions; system
  reduced-motion settings disable animations.

### View Stacks pages and saved text

- **Stacks page:** Loads the official `https://stacks.math.columbia.edu/tag/TAG`
  page inside the reading panel on explicit vertex selection. This is web
  navigation only—not a new import or pinned copy. The graph remains visible,
  and vertex deletion or restoration keeps the selected page in place. Opening
  or restoring a graph alone loads no web page.
- **Saved text:** Displays the retained statement and proof offline with their
  recorded revision.
- **Open on Stacks:** Opens the tag in your system browser.

The tag resolves from an exact, scope-checked retained Stacks association and
its published part. If an association changes or is removed, MRW displays the
original retained quotation without guessing a replacement tag and discards late
replies from earlier vertex selections. Proposed intermediate claims can cite
the same tag while keeping the displayed Stacks statement distinct from AI
summaries.

The embedded Stacks page is restricted to the official Stacks origin, sandboxed,
and sent with no referrer. It has no MRW API, child-frame messages are ignored,
and no live page content is added to an AI request or written to the saved
source store. Navigation and network activity inside the frame belong to that
embedded page.

### Actions in the proof-outline view

| Control | Behavior |
| --- | --- |
| **Delete vertex** | Omits an intermediate claim from the display and reconnects its dependencies. Choose **Expand original steps** to inspect omitted claims, source citations, and original inferences for a specific derivation. |
| **Restore vertex** / **Restore all vertices** | Reverses vertex hiding. Premises, conclusions, and local scope boundaries always stay visible. |
| **Use AI outline** | Applies the attributed hidden-vertex selection saved in the file without invoking any model. You can adjust the selection one vertex at a time. |
| **Edit summary** / **Save summary** | Opens an inline form for the claim, explanation, and attribution, then writes and saves the edit to the outline file (VS Code owns Undo and recovery). You can also edit the JSON file directly and choose **Refresh** to read unsaved editor text. |
| **Ask AI…** | Prepares a question using only the exact outline JSON through the preview/Send workflow. Source files are not added implicitly, an unsent request cannot be overwritten, nothing is sent until **Send exact preview**, and returned responses are never installed as inferences. |
| **Conclusion** | Selects the first goal and opens its corresponding tag. |
| **Sources** | Opens pinned quotations offline, linked retained MRW passages, or upstream URLs on explicit browser action. |

Deletion, expansion, and restoration leave the original `.mrw-proof.json` file
untouched. Your visible-vertex selection persists in host workspace state keyed
by canonical file path and exact editor-text digest. Editing the outline resets
the display to all vertices; exact Undo restores your earlier selection.

## Vertex elimination

In a directed acyclic proof graph, vertex elimination removes an intermediate
vertex and connects each of its predecessors to each of its successors. In the
proof-outline view, hidden vertices leave the display while the original graph
and derivations stay intact for expansion. Each summarized region keeps a
visible claim and explanation with required assumptions and joint premises
preserved. Vertex elimination is distinct from transitive reduction, node
grouping, and proof checking.

In this view, **Delete vertex** performs the display operation and **Expand
original steps** restores the supporting argument. See the
[outline design](PROOF_OUTLINES.md) for the mathematical and scope requirements.

## Lean and mathematical English

Lean-to-English explanation and English-to-Lean formalization are
[MRW design goals](../VISION.md#mathematical-understanding). The current
proof-outline viewer neither extracts an elaborated Lean proof graph nor
translates arguments automatically. Generated Lean code must be checked in the
selected project, and its correspondence with prose requires separate review.

## File boundary

Version 1 is an ordinary JSON document containing `sources`, `scopes`, `nodes`,
`inferences`, `goals`, and `suggested_hidden`. See
[`tests/fixtures/proof_graph_08zh.json`](../tests/fixtures/proof_graph_08zh.json).

- **Interpretation, not verification:** Claims, dependencies, and summaries are
  proposed source interpretations. The format creates no `FormalFact`,
  `Correspondence`, premise admission, or `Verification`. The Python core
  validates structure and projects the graph; it does not check mathematical
  implications or extract elaborated Lean proof graphs.
- **Inferences and scopes:** Each inference lists joint premises and one
  conclusion; multiple inferences can conclude the same claim. Scopes record
  parent scope, variables, and assumptions. Cross-scope references must follow
  scope ancestry or name the direct child scope discharged by the inference, and
  all crossing endpoints stay visible. Text is not parsed into a binding
  calculus or certified by this structural check.
- **Pinned snapshots:** Source entries pin local snapshot files by exact
  SHA-256, upstream revision, HTTPS URL, and review tier. Local paths must stay
  inside the outline directory; symlink escapes and modified bytes are rejected.
  Loaded exact bytes stay readable for the lifetime of the view; missing or
  changed snapshots after reopening are reported without fetching replacements.
  Retained MRW references resolve their original revision under normal store
  scope rules. Copy the snapshot directory alongside the outline for offline
  use; copying the JSON alone does not transfer private MRW targets.

### Validation bounds

| Resource | Limit |
| --- | --- |
| Graph document size | 512 KiB |
| Claims (`nodes`) | 64 |
| Inferences | 128 |
| Sources | 16 |
| Scopes | 16 |
| Premises per inference | 16 |
| Projected derivations | 1,024 (deletions exceeding this bound are rejected without truncating alternatives) |
| Each pinned text snapshot | 4 MiB |

This viewer supports source-based AI and human outlines; general extraction,
automatic correspondence checking, and automatic summary generation remain
separate work.

## 08ZE / 08ZH study

The study's `proof-outlines/08zh.mrw-proof.json` compares the diagonal argument
with Axiom Math's equalizer application. Its proposed selection displays 10 of
15 claims while preserving both derivations. Its pinned source snapshots
include:

- Stacks topology at `a04446e57ec1fbc252a871afcec7752fb2807b14`
- Axiom Math Stacks at `f8e70c5dd04bfabcb423d5e325461f527c85a5d6`
- Mathlib at `16edf57de7933555826307a3d81b4391a3657a09` (pinned by that Axiom
  repository's Lake manifest, Lean `v4.34.0-rc2`)

`08ZE` is registered in `StacksCore`; `08ZH` is in `StacksFrontier`. Those
review tiers and the project's kernel-checking reports remain separate from the
Codex reconstruction. No local Lean build or check was performed for this case.
The study also includes a Markdown overview, a TikZ diagram, and reader
annotations.
