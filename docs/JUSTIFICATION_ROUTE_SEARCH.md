# Bounded search for alternative grounds

MRW's Lean justification engine searches forward over admitted reasons in a
checked context, retains every verified derivation route and its admission
footprint, and lets you re-search a successor context after withdrawing an
admission.

In VS Code, use **Proofs → Justification…** to run searches, inspect exact
source snapshots, and navigate predecessors and successors (see
[Read, search, and resume grounds](JUSTIFICATION_WORKFLOW.md#read-search-and-resume-grounds)).
For a worked mathematical introduction, see
[Euclid's lemma and its two proof routes](JUSTIFICATION_EUCLID_EXAMPLE.md).
Lean clients can also call the API directly.

## What is searched

Fix a checked profile and context. A reason assertion `t:A` states that `t` is
an admitted or derived reason for the exact formula `A` (it does not assert `A`
alone). Starting from the context's admitted reasons, the search combines
`p:(A → B)` and `a:A` into `p·a:B` using the Application axiom and two modus
ponens steps. Every constructed certificate passes `checkCertificate` before
entering the result.

For example, given five admitted grounds:

```text
a:A    p:(A → B)    q:(B → C)    d:D    r:(D → C).
```

The search finds `q·(p·a):C` and `r·d:C` with separate admission footprints.
Withdrawing `p` into a successor context removes the first route while keeping
`r·d:C` intact. Both earlier certificates remain valid in the predecessor
context, while the dependent certificate fails rechecking in the successor.
Neither searching nor withdrawing ever adds an admission.

Goals match exact formulas including every opaque atom's identifier and content
hash. Distinct admission IDs stay separate even when they share a formula.
Multiple routes represent alternative grounds—not confidence estimates,
independent corroboration, or an instruction to combine grounds by Sum.

### Read-only withdrawal comparison

Before confirming a withdrawal, the reader predicts affected and surviving
earlier goal routes from each validated route's `admission_ids` (labeled
**Prediction from recorded dependencies**), keeping ordered certificates
separate even when distinct proofs share the same support.

After a confirmed withdrawal succeeds—or when a saved successor is reopened
offline—MRW derives a read-only comparison from the validated successor and its
immediate validated predecessor (resolved through
`request.withdrawal.predecessor`, never persisted into `mrw.route-result` JSON
or verification digests):

- **Fixed bindings:** Profile, exact goal (including content hashes), claims,
  sources, declared admissions, surviving active admission order and formulas,
  and resource limits must remain unchanged; invalid lineage or changed bindings
  fail validation.
- **Structural certificate matching:** Surviving parent routes (those whose
  `admission_ids` are disjoint from `withdrawal.removed`) are compared
  structurally against the child's route certificates (conclusion, ordered
  nodes, formulas, rules, premise IDs, and indices, ignoring JSON object key
  order).
- **Prefix vs. equality:** The filtered surviving parent certificates must be a
  prefix of the child's routes. Only after verifying that prefix are any
  remaining child routes labeled **Newly found in this search**. If the parent's
  `statistics.limits_hit` contains neither `routes` nor `pairs` (a lone `nodes`
  or `rounds` flag still requires equality), the surviving list must equal the
  child's list; if either `routes` or `pairs` was hit, equality or a strict
  prefix is permitted.
- **Discrepancy preservation:** A missing, reordered, or altered survivor—or an
  unexpected extension where equality is required—surfaces an explicit
  discrepancy notice preserving both revisions, limits, parent and child
  `limits_hit` flags, statistics, and the first differing position without
  silently reordering, discarding, or relabeling routes.

## Scope and bounds

This is bounded forward search over **admitted reasons and Application** (it
can apply derived implications as major premises), not a complete Hilbert proof
search. It does not generate arbitrary axiom instances, introduce
constant-specification (CS) members, infer bare `A` from `t:A`, admit a paper
correspondence, or fetch sources. A valid `J₀` or `J(CS)` profile matching the
context ID is required.

| Bound | Generic Lean API limit | VS Code reader transport (`J₀` only) |
| --- | --- | --- |
| Explicit admissions | 32 (duplicates rejected by `checkContext`) | 32 |
| Input formula or term | 256 visited syntax nodes per admission/goal | 256 |
| Names in input syntax | 1,024 UTF-8 bytes | 1,024 UTF-8 bytes |
| Search rounds | Max 6 (default 4) | Max 4 |
| Retained intermediate and goal routes | 64 | 16 |
| Attempted pairs (whole search) | 16,384 | 4,096 |
| Nodes per constructed certificate | 256 (checked pre-construction) | 64 |

Every search result reports attempted pairs, completed rounds, and every
resource limit hit. Hitting a limit—or even saturating—establishes only that
this bounded search found no further routes; it never proves non-derivability.
Arbitrary sums, other logical inferences, and full `J(CS)` search remain out of
scope. The transport never introduces a premise from a citation or source
title.

## API and verification

The implementation lives in [`lean/MRWRouteSearch.lean`](../lean/MRWRouteSearch.lean)
(`MRW.Justification.RouteSearch`) and calls the existing integral checker under
a separate build profile (`.lake/routes-build`) so the documentary checker's
pins (`.lake/build`, `lakefile.toml`) remain untouched.
[`lean/RouteTests.lean`](../lean/RouteTests.lean) verifies Euclid's lemma's two
routes, withdrawal survival, curried implications, cycles, changed claim
versions, distinct admissions of equal formulas, and resource bounds.

### Build and test from source

With the repository's pinned Lean `4.32.2` toolchain installed via `elan`, run
from the repository root:

```sh
cd lean
lake -f lakefile-routes.toml build
lake -f lakefile-routes.toml test
lake -f lakefile-routes.toml env lean RouteAudit.lean
```

This profile adds no external dependency and never runs automatically when
opening a document or activating MRW.

### Direct Lean client API

```lean
import MRWRouteSearch
open MRW.Justification MRW.Justification.RouteSearch

-- profile : Profile, context : CheckedContext, goal : Formula
-- search profile context goal : Except String (State profile context)
-- forGoal state goal          : List (Route profile context)
-- admissionIds route.certificate : List String
-- withdraw context successorId removedAdmissionIds : Except String CheckedContext
```

`Route.sound` and `forGoal_sound` establish soundness in the chosen profile and
context; `without_subset` and `without_excludes` prove that withdrawal adds no
admissions and excludes every withdrawn ID. `RouteAudit.lean` prints transitive
axioms, confirming no admitted proof or extra axiom is used.

## Retained format and setup

- **Request (`mrw.route-request`, v1):** Carries the profile, exact goal,
  claim/admission/context records, source snapshots, resource limits, and
  optional withdrawal. Claim assertions bind SHA-256 content hashes; cited
  passages pin qualified `reference`, whole-source revision, passage hash, and
  exact text separately (reader-authored claims may omit a source basis).
- **Result (`mrw.route-result`, v1):** The Lean JSON adapter decodes the
  mathematical input, invokes the checker/search, and emits verified
  certificates plus an exact request echo. Python validates metadata bindings
  and publishes one immutable content-addressed result through the artifact
  coordinator (copy-on-write generations, writer exclusion, recovery, and
  relocation without rewriting retained citations). Python never reimplements
  inference checking. Successor records continue to depend on earlier context
  records, and qualified identifiers keep their prefixes.
- **Local checker setup:** Building the local checker compiles packaged, pinned
  sources offline (non-installing `elan` mode + empty manifest prevent
  downloads) and validates the verified Linux x86-64/WSL executable identity.
  Setup failure never modifies study data, and saved results reopen offline
  without the executable or toolchain. Future releases must preserve prior
  runtime identities in `src/mrw/data/route_runtime.json` so earlier saved runs
  stay valid.

### Operational storage limits

| Resource | Limit |
| --- | --- |
| Single input payload | 1 MiB |
| Single retained record | 8 MiB |
| Total source text per request | 256 KiB |
| Listed records / total stream | 128 records, 64 MiB |
| Context lineage depth | 16 contexts |

Exceeding a limit reports the bound while preserving all existing records and
never discarding data or restoring withdrawn admissions.

## Prepare grounds from notes

Use the [source-grounds workflow](SOURCE_GROUNDS_WORKFLOW.md) to prepare exact
clipboard handoffs and import attributed proposals from Markdown notes or
retained passages. Claims and arrows remain proposals until you explicitly
admit selected grounds; corrected claims are re-hashed so formula atoms bind
their exact updated versions, while original captures and supplied responses
stay immutable.
