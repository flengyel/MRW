# Justification Logic in MRW

<a id="justification-grounds-for-a-mathematical-claim"></a>

MRW uses Justification Logic to represent and formally check explicit reasons
for a mathematical claim. A retained argument links supporting passages,
calculations, or proof artifacts to admitted assumptions and derivation steps,
answering a practical question when you return to an argument: **why was this
claim used here?**

The theoretical reference is Sergei Artemov and Melvin Fitting, *Justification
Logic: Reasoning with Reasons*, Cambridge Tracts in Mathematics 216, Cambridge
University Press, 2019
([publisher](https://www.cambridge.org/core/books/justification-logic/8E496BD49A8141542587B78EFBFCD5A9);
[DOI](https://doi.org/10.1017/9781108348034)). MRW implements a bounded subset
of this framework with the scope defined below.

## Justification assertions and reasons

Let `A` and `B` be formulas expressing claims, and let `s` and `t` be
justification terms. The assertion `t:A` states that `t` is a reason for `A`,
keeping the reason inspectable instead of hiding it inside a bare claim. In
MRW, a claim's mathematical content stays in its versioned prose, LaTeX, Lean,
or other representation while an opaque atom identifies that exact claim
version.

Two operations on reasons are central:

| Operation | Inference | Meaning |
| --- | --- | --- |
| **Application** | From `s:(A → B)` and `t:A`, derive `(s·t):B`. | Compose a reason for an implication with a reason for its premise. |
| **Sum** | From `s:A`, derive `(s+t):A`; from `t:A`, derive `(s+t):A`. | Either summand suffices as an available reason for the same claim. |

Sum never measures confidence, independence, or corroboration. Distinct
arguments may share an admission, and retained dependencies make that overlap
visible.

### Profiles, contexts, and checker vs. search scope

- **Non-factive profiles (`J₀` and `J(CS)`):** MRW records a context listing
  exact permitted admissions with their sources, scope, and attribution. The
  Lean checker verifies a derivation certificate within that context and
  profile. Both profiles are non-factive: deriving `t:A` alone never licenses
  inferring `A`, and every premise admission stays explicit.
- **Constant specifications (`J(CS)`):** A `J(CS)` profile names permitted
  constant assertions about logical axioms—not trusted authors, books, model
  providers, or software. MRW adds no factivity axiom, positive introspection,
  or general semantic model checker. See the
  [logical basis](JUSTIFICATION_LOGIC_EXPERIMENT.md#logical-basis).
- **Checker vs. bounded search:** The Lean checker verifies propositional
  axioms, Application, Sum, modus ponens, contextual premises, and authorized
  constant-specification steps. The
  [bounded route search](JUSTIFICATION_ROUTE_SEARCH.md#scope-and-bounds)
  composes admitted reason assertions through Application only (it does not
  generate arbitrary sums, introduce constant-specification members, or perform
  complete Hilbert search). Every returned route carries a certificate verified
  by the checker; hitting a limit or finding no route never proves
  underivability. The VS Code reader uses the `J₀` transport, while the generic
  Lean API also accepts valid `J(CS)` profiles.

## Read, search, and resume grounds

### Explore an example and build the local checker

1. Choose **Proofs → Justification… → Explore Euclid’s lemma**. Inspect the
   claim, admitted grounds, and source buttons (opening the view creates no
   admission or saved record).
2. Choose **Search under these admissions** to run the bounded Lean search and
   retain its certificates.
3. If the local checker is not built yet, expand **Local checker setup** and
   choose **Build local checker**. This runs Lake against the installed Lean
   `4.32.2` toolchain offline without downloading anything. If Lean `4.32.2` is
   missing, install it in your workspace host terminal with:

   ```sh
   elan toolchain install leanprover/lean4:v4.32.2
   ```

   Then retry the build. The checker requires the verified Linux x86-64/WSL
   build environment (MRW rejects mismatched compiler output); the official
   Lean editor extension is optional.

### Inspect routes, withdraw grounds, and reopen offline

- **Inspect routes and sources:** Each route lists its admitted grounds. Click
  a source button to view the retained passage in the same reader, and choose
  **Back to routes** to return to the comparison.
- **Withdraw a ground:** Choose **Withdraw a ground…** to pick an active ground.
  Before confirmation, MRW shows a **Prediction from recorded dependencies**
  listing which earlier route numbers use that ground and which are predicted to
  survive (including empty groups). Choosing **Search successor** runs a fresh
  Lean search in a successor context while preserving the earlier context,
  source notes, and earlier certificates intact; cancelling at either prompt
  leaves retained records and unfinished contexts untouched. When the successor
  search finishes—or whenever a saved successor is reopened offline—the reader
  displays a read-only **Comparison with earlier context** distinguishing
  **Found again**, **Earlier routes using the withdrawn ground**, and **Newly
  found in this search** (for example, when removing a ground brings a
  previously missed route within the same bounded search budget). If structural
  certificate comparison detects a missing, reordered, or altered survivor—or
  an unexpected extension when the earlier search hit neither `routes` nor
  `pairs` limits—MRW surfaces a discrepancy notice preserving both revisions,
  limits, flags, and the first differing position. Choose **Open earlier
  context** to view a predecessor without rerunning Lean.
- **Return to originating document:** Choose **Return to document** to jump
  back to the originating location while preserving open buffers (if the exact
  target was edited, MRW reports it rather than overwriting it).
- **Reopen completed or unfinished contexts:** Reopen **Proofs →
  Justification…** after a restart and select a saved result to read immutable
  certificates, exact sources, and checker identity offline without Lean or
  network access. Before starting a search, MRW saves the request, source
  snapshots, and originating location; if a search fails or closes early, pick
  **Unfinished: …** in the same picker to reopen without rebuilding and retry
  explicitly under the same request ID (completing replaces the unfinished
  entry while preserving earlier context bytes). If the initial context save
  fails, Lean does not start—keep the reader open and retry saving.

For ordinary notes, use the
[source-grounds workflow](SOURCE_GROUNDS_WORKFLOW.md). **Open an explicit
context file…** is a reviewed-input/developer route accepting the explicit
formula/admission schema (see
[Bounded route search](JUSTIFICATION_ROUTE_SEARCH.md)); ordinary reading never
requests it.

## Example: two proofs of Euclid's lemma

If a prime divides a product, it divides one of the factors. One proof uses
Bézout's identity; another uses unique prime factorization. The
[Euclid's lemma walkthrough](JUSTIFICATION_EUCLID_EXAMPLE.md) compares both
proofs and shows how withdrawing one bridge leaves the alternate route intact
while keeping the earlier context. The route checker verifies the conditional
composition of admitted grounds, not the underlying arithmetic proofs.

<a id="example-using-a-formal-proof-in-a-manuscript"></a>

## Relate a formal proof to a manuscript

A formal check applies to an exact declaration in a recorded environment.
Relying on it for a manuscript also requires an admitted proof policy and a
reviewed correspondence between the formal proposition and the prose statement.
MRW checks how those grounds compose under explicit admissions; it never
establishes correspondence automatically. See the
[formal-proof example](JUSTIFICATION_LOGIC_EXPERIMENT.md#formal-proof-and-manuscript).

## What the records establish

| Record or relation | Question it answers |
| --- | --- |
| **Provenance** | Where did these bytes or this result come from? |
| **External verification** | What exact artifact was checked, by which tool and environment? |
| **Premise admission** | Which assertion or bridge was explicitly allowed in this argument? |
| **Checked justification** | Do the stated inference steps yield the displayed conclusion under those admissions? |
| **Human assessment (recorded separately)** | Why were grounds or bridges accepted, challenged, qualified, or withdrawn? |

Provenance and source links identify origins and passages; a Justification Logic
certificate checks inference under a specified profile and context. A citation
never admits its assertion automatically, a formal check never supplies
manuscript correspondence, and multiple routes never measure confidence or
corroboration—mathematical judgment remains yours.

## Current tools

| Task | Command and boundary |
| --- | --- |
| **Search and compare admitted grounds** | Choose **Proofs → Justification…**. Retain checked routes and source snapshots, withdraw grounds, reopen completed or unfinished contexts, or write/correct an inference from selected text or saved passages before explicit admission. |
| **Inspect retained evidence in VS Code** | Run **MRW: Inspect Retained Record** and choose **Documentary warrant package** (directory) or **Verification and matching bundle** (both files). Validates and displays saved records without creating admissions or rerunning Lean. |

In documentary records, admitting **that a model returned a particular
passage** does not admit the mathematical assertion inside that passage. An
independently supported mathematical argument cites its own grounds even if a
model suggested the question.

Ordinary reading and note-taking never require a claim-entry or admission form.
Use [Write and correct an inference from a note](SOURCE_GROUNDS_WORKFLOW.md) to
author or revise inferences separately from admissions.

<a id="documentary-response-commands"></a>

Developer CLI commands for projecting, admitting, and checking retained model
responses are specified in the
[documentary bridge specification](JUSTIFICATION_LOGIC_EXPERIMENT.md#executable-offline-documentary-bridge).
See [Bounded route search](JUSTIFICATION_ROUTE_SEARCH.md) for checker setup and
bounds, and [Unfinished contexts](UNFINISHED_CONTEXTS.md) for resumption
details.
