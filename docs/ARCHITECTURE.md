# Architecture in brief

VS Code owns ordinary documents, unsaved buffers, Undo, recovery, and editor
layout. MRW connects your mathematical arguments to the exact source passages
and saved calculations that support them, while its justification engine checks
which conclusions follow from explicitly admitted premises.

![The VS Code facade connects to the MRW core. Six groups of adapters connect it to documents and notes, sources and references, computation, proof checking, AI assistance, and optional diagnostics.](assets/mrw-architecture.png)

The hexagonal boundary groups responsibilities by role; dashed elements are
proposed and not yet implemented.
[Scalable SVG diagram](assets/mrw-architecture.svg)
· [Implementation status](DESIGN_RECONCILIATION.md)

## Layers and responsibilities

| Component | Responsibility |
| --- | --- |
| Facade | Exposes task-focused MRW commands and views in the context of the active document or selection. |
| Ports and adapters | A port defines an operation the core requires; an adapter implements it for a specific editor, source, or companion service. |
| Anti-corruption layer | Translates external records while preserving identity, revision, and attribution. A Zotero citation identifies a work but creates no premise until you explicitly admit one. |
| Workflow coordination | Coordinates multi-step actions across tools and records dispatch, acceptance, completion, and uncertainty. Reopening a retained calculation opens its snapshot without starting a kernel. |
| Canonical data model | Separates a work, its current location, a retained revision, and an exact passage. Claims, admissions, derivations, and source links have distinct immutable records. See [Domain model](../DOMAIN_MODEL.md). |
| Justification logic engine | Checks derivations under selected admissions in a non-factive fragment of Artemov's Justification Logic. Bounded search finds alternative routes and records exact admission dependencies. See [Route search and withdrawal](JUSTIFICATION_ROUTE_SEARCH.md). |
| Core services | Persist immutable retained records, verify integrity, and record bounded local feature use. See [Saved-work storage](ARTIFACT_STORAGE.md) and [Operational usage](OPERATIONAL_USAGE.md). |

## Runtime split: TypeScript/JS host vs. Python core vs. formal checkers

- **VS Code extension host (`vscode/src`):** Owns VS Code commands, webviews
  (including Mathematical Atlases and animated Proof-Net / Gentzen Tree
  playback), document navigation, workspace relocation, study views, and direct
  local companion adapters (such as the Rust `ask-kernel`, Pandoc citations,
  and read-only Zotero loopback requests).
- **Python core (`src/mrw`, invoked through `vscode/python/bridge.py`):** Owns
  record validation, exact request preparation, source imports, documentary and
  justification bridge validation, and immutable artifact publication.
- **Dependency discipline:** Both layers maintain acyclic module graphs
  verified by `tests/test_architecture_dag.py`.

## Formal engines and external companions

- **Justification Logic (`lean/`):** Implements a non-factive fragment of Sergei
  Artemov's Justification Logic. A checked derivation of $t:A$ under stated
  admissions establishes that $t$ is a reason for $A$ in that context; it does
  not establish $A$ unconditionally. In the two proofs of Euclid's lemma,
  withdrawing the admitted implication from Bézout's identity leaves the route
  through unique prime factorization intact. See
  [Artemov and Fitting, chapters 2–3](https://doi.org/10.1017/9781108348034),
  [Euclid's lemma example](JUSTIFICATION_EUCLID_EXAMPLE.md), and
  [Justification Logic specification](JUSTIFICATION_LOGIC_EXPERIMENT.md).
- **Artemov Selector Kernel (`ask-kernel`):** An optional external Rust binary
  invoked directly from the VS Code host (without Python or a shell) to
  construct and literally replay concrete Hilbert modus ponens proofs
  (`scope: concrete_instance_only`) for animated Proof-Net, Gentzen Tree, and
  Hilbert Graph playback. See [Selector kernel workflow](SELECTOR_KERNEL_WORKFLOW.md).
- **External systems:** Jupyter and SagePod run notebooks, the official Lean 4
  extension checks Lean files, Zotero manages references, and the optional
  [MRW Diagnostics](DIAGNOSTICS_PLUGIN.md) extension inspects MRW storage
  read-only through inspection API 1. A [CoCalc adapter](COCALC_ADAPTER.md) for
  remote projects and notebooks is proposed. See
  [Integration boundaries](INTEGRATION_BOUNDARIES.md).
- **Contract models (`MRW.Contracts`):** A separate Lean library models
  workspace relocation and exact citation preservation. Its proofs apply to the
  model; automated tests compare selected JavaScript operations against the
  model's predictions. See [Contract pilot](CONTRACT_PILOT.md).

An open question can remain in an ordinary Markdown note. When you choose
optional [active study](ACTIVE_STUDY_WORKFLOW.md), MRW additionally retains the
source passage, submitted attempts, feedback, and corrections.
