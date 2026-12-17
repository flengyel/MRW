# MRW documentation

Use this index to find user guides, companion setup instructions, architecture
references, and contributor contracts for Mathematical Research Workstation
(MRW).

Start with the [project README](../README.md) for an overview, or run
**MRW: Open Tutorial** in VS Code to read instructions matched to your active
extension build.

## Get started

| Task | Guide |
| --- | --- |
| Install MRW and MRW Diagnostics on Linux, WSL2, or Remote - SSH | [Installation](INSTALLATION.md) |
| Create or reconnect an MRW workspace and verify Python prerequisites | [Workspace setup](WORKSPACE_SETUP.md) |
| Choose optional VS Code extensions, PDF tools, OCR, and external companions | [Companion software and recommended extensions](RECOMMENDED_EXTENSIONS.md) |

## Read, navigate, and take notes

| Task | Guide |
| --- | --- |
| Open documents, inspect Contents, follow links, and return to exact locations | [Documents and Contents](READING_OUTLINE_WORKFLOW.md) · [Document navigation](DOCUMENT_NAVIGATION.md) |
| Outline a book, chapter, or paper with citations across works | [Outline a book, chapter, or paper](READING_OUTLINE_WORKFLOW.md#outline-a-book-chapter-or-paper) |
| Reopen recent notes, PDFs, and text files with selection restoration | [Recent Documents](RECENT_DOCUMENTS.md) |
| Keep mathematical work in ordinary Markdown notes | [Mathematics in ordinary notes](MATHEMATICS_WITH_NOTES.md) |
| Write and edit reader notes beside retained source passages | [Reader note writing](READER_NOTE_WRITING.md) |
| Sample theorems from your books or follow RSS/Atom mathematics feeds | [Book Sampler and Mathematics News](READING_COMPANIONS.md) |
| Use Markdown notes, WikiLinks, and an optional Obsidian vault | [Notes and Obsidian](OBSIDIAN_WORKFLOW.md) · [Obsidian New Note command](OBSIDIAN_WORKFLOW.md#new-note) |
| Connect external note applications (Obsidian handoff, Emacs Denote / Org-roam) | [Notes applications](NOTE_COMPANIONS.md) |

## Import and cite sources

| Task | Guide |
| --- | --- |
| Retain a Stacks Project or Kerodon section for offline reading | [Published sections (Stacks Project and Kerodon)](STACKS_WORKFLOW.md) |
| Retain a Clowder section, result, or item | [Clowder](CLOWDER_WORKFLOW.md) |
| Retain an nLab page or heading | [nLab](NLAB_WORKFLOW.md) |
| Add or manage source plugins and understand plugin isolation | [Source plugins](SOURCE_PLUGINS.md) |
| Distinguish a source ID, revision, and retained quotation | [Source identifiers](SOURCE_IDENTIFIERS.md) |
| Search Zotero references, insert citations, preview Pandoc citations, and retain attachments | [Zotero workflow](ZOTERO_WORKFLOW.md) · [Citation rendering in existing notes](ZOTERO_WORKFLOW.md#citation-rendering-in-existing-notes) |

## Proofs, atlases, justification, and formal tools

| Task | Guide |
| --- | --- |
| Animate Hilbert PA proofs as Proof Nets, paper-style Gentzen Trees, and DAGs using Rust `ask-kernel` | [Selector kernel workflow](SELECTOR_KERNEL_WORKFLOW.md) |
| Generate and edit a Mathematical Atlas from Markdown or LaTeX proofs | [Proof work and atlases](PROOF_STUDY_WORKFLOW.md) · [Proof outlines](PROOF_GRAPH_WORKFLOW.md) |
| Inspect grounds, explicit admissions, and checked Justification Logic routes | [Justification Logic workflow](JUSTIFICATION_WORKFLOW.md) · [Euclid’s lemma example](JUSTIFICATION_EUCLID_EXAMPLE.md) · [Route search and withdrawal](JUSTIFICATION_ROUTE_SEARCH.md) |
| Prepare and admit grounds directly from selected notes and passages | [Grounds from existing notes](SOURCE_GROUNDS_WORKFLOW.md) |
| Compare manuscript statements against pinned Lean declarations | [Paper–Lean correspondence review](CORRESPONDENCE_REVIEW.md) |
| Study Lean 4 with editable examples, InfoView goals, and Return | [Lean study workflow](LEAN_STUDY_WORKFLOW.md) · [Lean lesson packs](LEAN_LESSON_PACKS.md) |
| Revisit a proof step with recall questions, attempts, and spaced review | [Active study workflow](ACTIVE_STUDY_WORKFLOW.md) |

## Calculations and diagrams

| Task | Guide |
| --- | --- |
| Render TikZ and Xy-pic diagrams in notes and reader annotations | [Diagram rendering](TIKZ_WORKFLOW.md) |
| Set up SageMath with Jupyter and SagePod in WSL2 | [SagePod setup](GETTING_STARTED_WSL_SAGEPOD.md) · [SagePod notebook workflow](SAGEPOD_NOTEBOOK_WORKFLOW.md) |
| Retain, compare, and export Jupyter notebook results without re-execution | [Notebook results](NOTEBOOK_RESULTS.md) |
| Understand how SageQueue relates to SagePod and Jupyter | [SageMath, SagePod, Jupyter, and SageQueue](RECOMMENDED_EXTENSIONS.md#sagemath-sagepod-jupyter-and-sagequeue) |

## AI assistance

| Task | Guide |
| --- | --- |
| Use manual Codex clipboard handoffs or MRW’s separate exact-preview API connector | [Reader AI workflow](READER_AI_WORKFLOW.md) |

## Storage, history, and diagnostics

| Task | Guide |
| --- | --- |
| Move or reconnect MRW’s private saved-work storage | [Saved-work storage](ARTIFACT_STORAGE.md) |
| Prepare to rename a folder containing an MRW workspace | [Folder renaming](FOLDER_RENAME_WORKFLOW.md) |
| Archive, restore, or delete saved studies and saved sources | [Study lifecycle](STUDY_LIFECYCLE.md) · [Saved-source Trash](SAVED_SOURCE_TRASH.md) |
| Connect shared usage history and inspect study activity | [Usage history](USAGE_HISTORY.md) · [History activity view](HISTORY_ACTIVITY_VIEW.md) |
| Run read-only integrity and feature-use reports with the optional companion | [MRW Diagnostics](../diagnostics/README.md) · [Diagnostics design](DIAGNOSTICS_PLUGIN.md) |

## Architecture, specifications, and contributing

### Architecture and core specifications

- [Architecture in brief](ARCHITECTURE.md): layered overview, module boundaries,
  and SVG/PNG architecture diagrams.
- [Vision](../VISION.md), [Domain model](../DOMAIN_MODEL.md), and
  [UX specification](../UX_SPEC.md): product goals, canonical entities, and
  interaction contracts.
- [Research-workstation design](RESEARCH_WORKSTATION_DESIGN.md): product scope,
  [related systems](RESEARCH_WORKSTATION_DESIGN.md#related-systems-and-reuse),
  [optional plugins](RESEARCH_WORKSTATION_DESIGN.md#optional-plugins-and-integrations),
  and [Zotero design](RESEARCH_WORKSTATION_DESIGN.md#zotero-integration).
- [Design reconciliation register](DESIGN_RECONCILIATION.md): authoritative
  decisions, implementation status, and remaining work.

### Subsystem contracts and proposals

- [Integration boundaries](INTEGRATION_BOUNDARIES.md): ownership, execution,
  synchronization, and referential integrity across external tools.
- [Justification Logic specification](JUSTIFICATION_LOGIC_EXPERIMENT.md):
  calculus slice, documentary bridge, and Lean checker boundaries.
- [Proof outlines and mathematical atlases](PROOF_OUTLINES.md): representation
  boundaries, vertex elimination, and atlas generation contracts.
- [Active study design](ACTIVE_STUDY_DESIGN.md): study state model and
  [archive/delete requirements](ACTIVE_STUDY_DESIGN.md#archive-and-delete-studies).
- [Workspace relocation design](WORKSPACE_RELOCATION_DESIGN.md): verified
  relocation authority, recovery, and reconnection rules.
- [Notebook provenance profile](NOTEBOOK_PROVENANCE_PROFILE.md) and
  [W3C PROV lab-notebook design](PROVENANCE_DESIGN.md): immutable captures and
  producer accounts.
- [Operational usage](OPERATIONAL_USAGE.md): feature-use taxonomy, coverage
  gaps, and privacy bounds.
- [Unfinished contexts](UNFINISHED_CONTEXTS.md) and
  [Learning research](LEARNING_RESEARCH.md): resumption requirements and study
  evaluation methodology.
- [CoCalc adapter proposal](COCALC_ADAPTER.md): proposed remote project and
  notebook adapter (not yet implemented).

### Verification, formalization, and maintenance

- [Selective contract formalization](CONTRACT_FORMALIZATION.md) and
  [Contract pilot](CONTRACT_PILOT.md): separate `MRW.Contracts` Lean safety
  models and runtime correspondence checks.
- [Native test isolation](NATIVE_TEST_ISOLATION.md): disposable fixtures and
  host-isolation rules for native VS Code checks.
- [Codex maintenance from reports](CODEX_MAINTENANCE.md): evaluating usage and
  integrity reports against the design register.
- [Agent instructions](../AGENTS.md), [Development plan](../CODEX_PLAN.md), and
  [Continuation](CODEX_CONTINUATION.md): repository development rules and active
  scope.

### Contributing and releasing

- [Contributing](../CONTRIBUTING.md): pull requests, documentation standards,
  and issue reporting.
- [Development setup](../vscode/README.md#run-from-this-checkout): running from
  a source checkout, running checks, and building VSIX packages.
- [Release procedure](RELEASING.md) and
  [GitHub releases](https://github.com/flengyel/MRW/releases): packaging,
  verification, checksums, and publication.
