# Mathematical source outlines and proof-outline vertex elimination

MRW supports source-based inference graphs with attributed summaries, reversible
vertex deletion, joint-premise alternatives, local scopes and expandable original
steps. The graph file remains editable in VS Code. See the
[current workflow](PROOF_GRAPH_WORKFLOW.md).
Automatic extraction of inferences and formal checking are separate work.

The scope includes textbooks, monographs, articles and AI-generated or
AI-assisted manuscripts, with or without Lean formalizations. Orientation,
central concepts, governing ideas and details are freely navigable. A cited
theorem can be used while inspection of its proof is deferred.

## Generating a mathematical atlas

For a book or chapter, begin with [Outline a Work…](READING_OUTLINE_WORKFLOW.md#outline-a-book-chapter-or-paper).
Use **Proof or equation** there to enter the atlas for the selected text.

Use [Start an atlas from a passage](PROOF_STUDY_WORKFLOW.md#start-an-atlas-from-a-passage)
for the component **Proof map**, passage-level **Blueprint**, and editable
**Reading list**. The design below also covers later Lean and multi-component
proof work.

A mathematical atlas is a reading outline of one or more selected sources. It
names the main results, explains the construction or reduction joining them, and
opens the passage where each step is made. A reader can follow the author's
order or start at a conclusion and ask which result supplies the next step.
In an expository section the outline can consist entirely of definitions,
examples and their uses. The [RH and Dirichlet GRH atlas](https://nasqret.github.io/riemann-rev/atlas/#map-section)
illustrates this movement between a component map and the declarations behind
it. Its [companion site](https://nasqret.github.io/riemann-rev/) derives several
reading views from a prepared map. The following design covers generation from
a new source.

### From text to an outline

1. On request, capture the selected passage or section at its exact revision.
   For Markdown and LaTeX, collect headings, named statements, proof boundaries,
   labels and explicit references supported by the parser. Preserve source order
   and exact spans. Show unresolved references in place. A local manuscript
   needs no public URL in the proposed workflow. A PDF citation requires the
   retained edition and page. A transcription also records its origin and, when
   available, the region on that page.
2. Start with the question or selected result. Follow its explicit references.
   A reader or an explicitly requested companion can then propose the decisive
   intermediate claims, the premises used together, and why they yield each
   conclusion. Keep the quotation beside each proposed inference. Record an
   omitted justification as a gap. A citation, definition or preceding section
   can guide reading without supplying a premise.
3. Build the overview around the principal construction and reductions. For
   each component, give the mathematical question it answers, the hypotheses
   it uses, the result it supplies, and where that result is used next. A
   shared lemma has one source identity and can appear in several components.
   The reader can rename or regroup components, choose a different route and
   open a cited theorem while deferring its proof.

### From a Lean proof to an outline

For the selected declaration at a pinned project revision and toolchain,
record its exact type. On explicit extraction, collect referenced constants
from its elaborated type and proof value separately, when available. Keep
direct uses distinguishable from transitive dependencies. Report unavailable
values and unavailable locations. Within a proof, a named local lemma or
subterm can anchor a step when an elaboration record locates it in the source
and identifies the local hypotheses. Mark synthesized terms without a reliable
source span accordingly. Defer to Lean and its supported interfaces for
elaboration. A constant list alone supplies no account of the local reasoning.

A correspondence between an informal step and a declaration records both
revisions and the comparison of hypotheses and conclusion. A check of a
conditional theorem identifies its outstanding hypotheses. A paraphrase, a
proposed correspondence and a reported replay retain their respective authors
and evidence. Inspection makes no admission to the justification engine.

### Reading, editing and scale

Use the existing proof graph for an individual inference outline. Grouping
claims into a component gives the reader a name for a mathematical argument.
Vertex elimination within that component retains the joint premises and
alternative derivations specified below. A map between components names the
result used at each boundary. Expanding a component opens its cited claims
and exact sources. Return restores the originating selection. Provide the
same reading route through keyboard-accessible text.

A large work may have a small overview whose entries open bounded detail
graphs on demand. Shared results link to the same retained occurrence.
Expose the boundary of each loaded portion. If expanding alternatives would
exceed a display bound, keep the prior view and offer a narrower expansion.
The current graph format accepts 64 claims and 128 inferences and bounds the
projection at 1,024 derivations. Regeneration from changed material creates a
new revision and preserves the earlier outline, attributions and reader
corrections for comparison. Reopening a saved atlas requires no network,
model request, compilation or notebook execution.

### Acceptance examples

- Start from the published proof of Stacks lemma
  [08ZH](https://stacks.math.columbia.edu/tag/08ZH). For continuous maps
  $f:X\to Z$ and $g:Y\to Z$ with $Z$ Hausdorff, the map
  $(x,y)\mapsto(f(x),g(y))$ identifies the fiber product as the inverse image
  of the closed diagonal. The reader should be able to find the use of
  [08ZE](https://stacks.math.columbia.edu/tag/08ZE) and state exactly where
  the Hausdorff hypothesis enters. Start separately from the pinned Lean source
  in the [existing example](../tests/fixtures/proof_graph_08zh.json) and locate
  the closed-equalizer application. Compare the two routes only after extraction.
- If $A,B$ jointly yield $C$, $D$ also yields $C$, and $C,E$ jointly yield
  $F$, hiding $C$ leaves two alternatives for $F$, with premise sets
  $\{A,B,E\}$ and $\{D,E\}$. Each expands to its own original inferences.
  In a proof by discharge, retain the local scope boundary.
- Open a prose-only section containing a definition and an unresolved citation.
  After a reader corrects the overview and the source changes, reopen the old
  quotation and the attributed correction. A chapter with circular
  cross-references must remain readable in source order.

The first implementation should take a selected text through anchored
reference extraction, review of a proposed argument, correction and reopening.
The existing [proof-study handoff](PROOF_STUDY_WORKFLOW.md) and graph viewer
supply the review and display routes. A Lean adapter can first expose the type
and value dependencies of one declaration. Extraction of local proof steps
requires its own evidence and acceptance example.

## Visible claims and explanations

The reader retains useful intermediate claims and hides the arguments between
them. Every summarized proof region has a visible claim and an explanation of
the omitted argument and its role in the proof. Each summary offers expansion
to the underlying steps and navigation to their source. Existing local lemmas
can provide boundaries; AI may propose boundaries inside longer calculations.
The reader can revise that selection and the explanations.

A claim keeps its necessary hypotheses, quantified variables, and local
assumptions. Its exact source statement is available for inspection. A prose
paraphrase remains linked to that statement; it does not acquire the original
statement's checking status merely by describing it. A newly proposed
intermediate lemma requires its own checking or correspondence evidence.

The overview should explain the governing construction, principal reductions,
and the work done by the selected lemmas. A smaller graph is not an acceptance
criterion. Explanation depends on the mathematical question and available
background; no unique or optimal outline is assumed.

## Graph operation

Identify the representation before applying vertex elimination: declaration
dependencies, source regions, tactic states, and elaborated proof structure
are different inputs. A declaration map does not supply the internal argument
of a proof. Source inspection is not elaboration-graph extraction.

For a finite directed acyclic graph $G=(V,E)$, let $R\subseteq V$ be the
retained vertices and $V\setminus R$ the hidden vertices. Between distinct
vertices $u,v\in R$, the displayed graph has an edge $u\to v$ exactly when
the original graph has a directed path from $u$ to $v$ whose internal
vertices are hidden. Operationally, eliminate a vertex by joining each of its
predecessors to each of its successors and then removing it. This preserves
reachability between retained vertices.

Each added edge expands to an original path. Conversely, replacing hidden
segments of an original path by their displayed edges gives a path between
the same retained endpoints.

Retain the original graph, the selection, and witness information for
expansion. Distinguish original edges from edges obtained through hidden
vertices. Where several paths support the same edge, expansion must not
present an arbitrary path as the complete argument. Vertex elimination is
distinct from grouping a region into a synthetic node and from transitive
reduction, which removes edges. The original graph remains unchanged.

Reachability alone does not express inference. Preserve which premises are
needed jointly, alternative derivations, variable binding, and local scope.
An assumption with no retained predecessor must not disappear from the visible
claim. Every hidden inference region keeps its premise and conclusion
boundaries. Graph operations provide navigation; they create no theorem or
Verification.

## Source and evidence

Bind the outline to the exact proof/source revision and, where available, the
graph generator and Lean environment. Use existing `Representation`,
`VersionedSpan`, `Trace`, `FormalFact`, `Correspondence`, and `Verification`
boundaries when they supply the needed information. This is a behavior
requirement, not a new serialized schema or a second copy of generated facts.

Keep explanation attribution and human review separate from the original
proof's checking evidence. Preserve exact AI-response provenance for a
selection or explanation generated through a `ModelCall`. A changed source
invalidates the current association; the earlier outline remains inspectable
against its pinned source. Do not silently reassign it to similar-looking nodes.

Opening, hiding or expanding claims in an outline invokes no model or compiler.
The [proof-study workflow](PROOF_STUDY_WORKFLOW.md) copies selected passages and
a question to the clipboard for Codex. The reader imports the proposed outline.
The Lean extension may check a source file opened from the outline. Neither
import nor navigation admits a premise to the justification engine.

<a id="first-bounded-increment"></a>

## Retained-source reader

The delivered reader retains exact UTF-8 source and supplied artifact bytes,
manual revision-pinned ranges, separately selected statements and context,
editable attributed annotations, source navigation, hide/expand state, and
explicit reopening after restart. Selected hypotheses, definitions, local
assumptions and cited results remain accessible when details are hidden.
Supplied declaration statements are distinct from manually associated recorded
tactic goals. Context means available assumptions, not necessary or jointly
used premises. Manual dependency descriptions remain reader annotations.
Changed or absent sources never remap selections; retained text remains accessible.
In a saved LaTeX document, follow a rendered reference to an explicitly
tagged equation to open the equation in the retained text. Close the text
tab to return to the reader.

Bibliographic fields, source authorship and artifact references preserve unknowns.
Saved text formats are supported; PDF regions, OCR, notebook cells, binary and
non-UTF-8 sources are explicitly unsupported. Exact expansion refers to retained
text ranges; an externally transcribed source is not thereby certified faithful
to a page image. No compiler, provider, extraction or formalization is required.

The [graph workflow](PROOF_GRAPH_WORKFLOW.md) supplies explicit source-based
outlines, attributed AI proposals and reversible deletion. General extraction,
automatic gap detection and verification of mathematical implications remain
outside this representation.

<a id="first-manual-overview-across-sources--reference-contract-2026-10-16"></a>

## Source references

Ordinary Markdown overviews refer to retained sources, including informal
arguments. An overview may concern a subject, book, monograph, article, section
or argument and connect sources
without imposing a hierarchy. VS Code owns editing, undo, saving, recovery and
preview. No template, questionnaire or reading sequence is required. Overview
prose is reader synthesis; its references supply navigation, not checked
dependencies, proof status or source assertions.

The `mrw-outline:v1` grammar is:

```text
mrw-outline:v1/SCOPE/OUTLINE/SOURCE
mrw-outline:v1/SCOPE/OUTLINE/SOURCE/REGION/SL.SC-EL.EC
```

For stores using path-based scopes, `SCOPE` is the lowercase SHA-256 of the canonical project
path, NUL and canonical private outline-store path (UTF-8). For explicitly moved
stores it is SHA-256 of `mrw-store-v1`, NUL, persistent store UUID, NUL and
persistent project UUID. The immutable store identity retains a recomputed,
verified compatibility mapping for its earlier path-based scope. Explicit local adoption
maps each project to a local folder; matching path names alone cannot establish
identity. The grammar is unchanged, and unrelated scope checks remain enforced.
See [the relocation/adoption contract](ARTIFACT_STORAGE.md).
`OUTLINE` and optional `REGION`
are existing UUIDs; `SOURCE` is the retained source's exact-byte SHA-256.
Region endpoints are half-open, 1-based lines and 0-based Unicode scalar
columns, with canonical decimal spelling. The URI contains no filesystem path,
command, query, fragment, encoded argument or executable payload. It is bounded
and strictly parsed. Only the current Markdown document's workspace-derived
store is eligible; document text cannot choose another store or project.

Insertion explicitly chooses a saved source, then the whole source or a
passage. The link caption uses the source title or filename, its qualified
identifier when available, and the passage location. The destination binds
the exact retained revision and range. Open the saved source for its
bibliographic details. To shorten an older caption, edit the text between
the square brackets and keep the destination in parentheses.

**MRW: Follow Source or Passage Link at Cursor** accepts this reference grammar.
It opens the existing reader; a region reference also opens and selects its
exact retained passage. Annotation edits do not change reference
identity. If a region is removed or its range changes, navigation reports the
changed association and opens the originally pinned retained passage, selecting
no replacement reader region. It does not silently follow the region's new
range. Whole-outline references address the retained source and its current
reader annotations, not a frozen copy of mutable annotations.

Changed or missing original files do not prevent retained navigation. Missing
outlines, unavailable/corrupt retained storage, source-identity mismatch or a
different workspace/storage scope cause a clear failure, without rewriting
Markdown, creating storage, searching other projects or guessing a replacement.
Following is read-only, including when a reader region is collapsed. It invokes
no provider, compiler, external command or arbitrary URI handler. This contract
covers the Command Palette action in a Markdown editor.

Copying Markdown alone does not transfer private outlines or retained sources.
References are scoped navigation data, not a synchronization/export format,
authority credential or universal identity for mathematical occurrences.
Automatic source discovery and cross-host synchronization remain outside this
reference contract. Explicit inference graphs and vertex elimination use the
[separate graph format](PROOF_GRAPH_WORKFLOW.md#file-boundary).

<a id="obsidian-companion-navigation--2026-10-17"></a>

## Companion navigation

An Obsidian link wraps the retained-source reference in a VS Code extension URI.
The permanent payload contains the unchanged reference plus separate
project/workspace routing, never a transient window ID or cached
external callback. The original parser, scope validation, resolver and reader
remain authoritative. Changed/removed region associations still open their
original pinned range. Ordinary Markdown labels use a bounded source title and
locator rather than diagnostic identities.

Explicit Obsidian note associations are stored separately in a bounded private
mutable sidecar using existing publication rules. They bind the exact reference,
so a changed range does not redirect an earlier note association. Notes, sources,
evidence and explanations are not copied or rewritten by navigation. Wrong
workspace routing is rejected before resolution; a recovery action uses normal
VS Code workspace opening and explicit clipboard navigation. No outline or
proof status follows from a link. See [the guide](OBSIDIAN_WORKFLOW.md).

## Source-based illustration

The pinned proof
[`Subgraph.Equation387_implies_Equation43`](https://github.com/teorth/equational_theories/blob/1aec8a7acf223b7c56e4830977b6e90d4ef1924b/equational_theories/Subgraph.lean)
provides three local lemmas and a concluding rewrite block. Let $G$ have a
binary operation $\diamond$, assume
$x\diamond y=(y\diamond y)\diamond x$ for all $x,y\in G$, and write
$s(x)=x\diamond x$.

| Selected source region | Visible claim | Explanation |
|---|---|---|
| `idem` | Squares are idempotent: $s(x)\diamond s(x)=s(x)$. | Apply the assumed identity twice to reduce the product of two squares to one square. |
| `comm` | Every square commutes with every element: $s(x)\diamond y=y\diamond s(x)$. | Apply the assumed identity with the idempotent element $s(x)$, whose square is itself. |
| `op_idem` | Squaring both factors preserves their product: $s(x)\diamond s(y)=x\diamond y$. | Rewrite first to $s(y)\diamond x$, then to $x\diamond y$. |
| Concluding rewrite block | The operation is commutative. | Replace both factors by their squares, exchange the squares, and undo the replacement. |

The final chain is
$x\diamond y=s(x)\diamond s(y)=s(y)\diamond s(x)=y\diamond x$.
All claims use the assumed identity; `comm` additionally uses `idem`, and the
conclusion uses `comm` and `op_idem` jointly. These are selected source boundaries;
this illustration itself is not machine output. The project's
[blueprint](https://github.com/teorth/equational_theories/blob/1aec8a7acf223b7c56e4830977b6e90d4ef1924b/blueprint/src/chapter/implications.tex)
provides a corresponding prose argument. This illustration supplies no evidence
of implementation or observed workstation use.

## References

- Rankooh and Rintanen, [*Propositional Encodings of Acyclicity and Reachability
  by using Vertex Elimination*](https://arxiv.org/html/2105.12908v1), §2.2,
  defines the directed elimination operation.
- The [Lean reference on proof states](https://lean-lang.org/doc/reference/latest/Tactic-Proofs/Reading-Proof-States/)
  supplies the target and local-context distinction at proof boundaries.
- Davis and Kirk, *Lecture Notes in Algebraic Topology*, AMS, 2001, Preface,
  p. xi, motivates attention to the overall structure of difficult proofs.
  [Author's bibliography](https://jfdavis.pages.iu.edu/books/); the
  [online draft](https://www.maths.gla.ac.uk/~mpowell/Davis_Kirk_Lecture%20notes%20in%20algebraic%20topology.pdf)
  places the passage on p. ix.
