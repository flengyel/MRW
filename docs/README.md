# MRW documentation

Start with the [project README](../README.md) for current capabilities and the
[installation guide](INSTALLATION.md) for a Linux, WSL2 or Remote SSH workspace.
The installed **MRW: Open Tutorial** command describes the active extension build.

## User guides

| Task | Guide |
| --- | --- |
| Link notes to source passages and saved notebook results | [Mathematics in ordinary notes](MATHEMATICS_WITH_NOTES.md) |
| Revisit a proof step or example | [Questions, attempts and spaced review](ACTIVE_STUDY_WORKFLOW.md) |
| Work through a proof with its cited passages and questions | [Proof work](PROOF_STUDY_WORKFLOW.md) |
| Choose a workspace, check prerequisites and repeat setup | [Workspace setup](WORKSPACE_SETUP.md) |
| Open documents, navigate Contents, follow links and return | [Documents and Contents](READING_OUTLINE_WORKFLOW.md) · [Document navigation](DOCUMENT_NAVIGATION.md) |
| Outline a work and cite passages across works | [Outline a book, chapter or paper](READING_OUTLINE_WORKFLOW.md#outline-a-book-chapter-or-paper) |
| Sample definitions and theorems or read selected feeds | [Book Sampler and Mathematics News](READING_COMPANIONS.md) |
| Reopen recent notes, PDFs and text files | [Recent Documents](RECENT_DOCUMENTS.md) |
| Use Markdown notes, WikiLinks and an optional Obsidian vault | [Notes and Obsidian](OBSIDIAN_WORKFLOW.md) |
| Understand note handoff and companion boundaries | [Notes applications](NOTE_COMPANIONS.md) |
| Configure Obsidian note creation | [Obsidian New Note command](OBSIDIAN_WORKFLOW.md#new-note) |
| Find Zotero references, insert citations and retain attachments | [Zotero](ZOTERO_WORKFLOW.md) |
| Connect and inspect shared usage history | [Usage history](USAGE_HISTORY.md) · [History activity view](HISTORY_ACTIVITY_VIEW.md) |
| Render TikZ or Xy-pic in notes and reader annotations | [Diagram rendering](TIKZ_WORKFLOW.md) |
| Retain a Stacks Project or Kerodon section | [Published sections](STACKS_WORKFLOW.md) |
| Retain a Clowder section, result or item | [Clowder](CLOWDER_WORKFLOW.md) |
| Retain an nLab page or heading | [nLab](NLAB_WORKFLOW.md) |
| Distinguish a source item, its revision and a quoted passage | [Source identifiers](SOURCE_IDENTIFIERS.md) |
| Ask about a passage using Codex or MRW's separate API connector | [AI assistance](READER_AI_WORKFLOW.md) |
| Understand a claim's grounds, assumptions and checked inference steps | [Justification Logic: purpose, example and current tools](JUSTIFICATION_WORKFLOW.md) · [Euclid's lemma](JUSTIFICATION_EUCLID_EXAMPLE.md) · [Route search and withdrawal](JUSTIFICATION_ROUTE_SEARCH.md) |
| Compare manuscript statements with pinned Lean declarations | [Paper–Lean correspondence review](CORRESPONDENCE_REVIEW.md) |
| Construct a selector and its verifier, study the Beal pilot family and inspect a recorded proof | [Artemov selector theory](../vscode/media/selector-proofs.md) |
| Run Rust `ask-kernel` on a concrete modus ponens application and animate the trace | [Selector kernel workflow](SELECTOR_KERNEL_WORKFLOW.md) |
| Write reader notes beside retained source passages | [Reader note writing](READER_NOTE_WRITING.md) |
| Select passages, review a companion proposal and admit grounds | [Grounds from existing notes](SOURCE_GROUNDS_WORKFLOW.md) |
| Inspect and edit a proof outline | [Proof outlines](PROOF_GRAPH_WORKFLOW.md) |
| Use SageMath through Jupyter and SagePod | [SagePod setup](GETTING_STARTED_WSL_SAGEPOD.md) · [SagePod notebook workflow](SAGEPOD_NOTEBOOK_WORKFLOW.md) |
| Retain, compare and export notebook results | [Notebook results](NOTEBOOK_RESULTS.md) |
| Study Lean with editable examples, native goals and Return | [Lean study](LEAN_STUDY_WORKFLOW.md) |
| Choose extensions, OCR and computation tools | [Companion software](RECOMMENDED_EXTENSIONS.md) |
| Queue SageMath batch jobs using SagePod | [SageQueue and component roles](RECOMMENDED_EXTENSIONS.md#sagemath-sagepod-jupyter-and-sagequeue) |
| Archive, restore or delete saved studies and saved sources | [Study lifecycle](STUDY_LIFECYCLE.md) · [Saved-source Trash](SAVED_SOURCE_TRASH.md) |
| Move or reconnect saved source records | [Saved-work storage](ARTIFACT_STORAGE.md) |
| Prepare to rename a folder containing an MRW workspace | [Folder renaming](FOLDER_RENAME_WORKFLOW.md) |

## Design and development

- [Architecture in brief](ARCHITECTURE.md): facade, adapters, workflow coordination,
  the canonical research model and justification engine, with SVG/PNG diagrams.
- [CoCalc adapter proposal](COCALC_ADAPTER.md): remote project/notebook handoff,
  exported results, ownership and acceptance criteria; not yet implemented.
- [Justification Logic technical specification](JUSTIFICATION_LOGIC_EXPERIMENT.md):
  calculus, admissions and checked certificates.
- [Design reconciliation register](DESIGN_RECONCILIATION.md): adopted decisions,
  implementation status and remaining work.
- [Codex maintenance from reports](CODEX_MAINTENANCE.md): compare periodic findings
  with current design, make bounded corrections and retain unresolved work.
- [Selective contract formalization](CONTRACT_FORMALIZATION.md): the first
  relocation pilot ([contract pilot](CONTRACT_PILOT.md)), later models and the
  implementation-correspondence requirement.
- [Proof outlines and mathematical atlases](PROOF_OUTLINES.md): representation
  boundaries, vertex elimination and atlas generation.
- [Workspace relocation design](WORKSPACE_RELOCATION_DESIGN.md): verified
  relocation authority, recovery and reconnection rules.
- [Source plugins](SOURCE_PLUGINS.md): source-reader API 1 contract and isolation rules.
- [Notebook provenance profile](NOTEBOOK_PROVENANCE_PROFILE.md): captured notebook
  provenance records and producer accounts.
- [Unfinished contexts](UNFINISHED_CONTEXTS.md) and [learning research](LEARNING_RESEARCH.md):
  resumption requirements and manuscript-study evaluation methodology.
- [Native test isolation](NATIVE_TEST_ISOLATION.md): disposable fixtures and
  host-isolation rules for native checks.
- [Existing-note citation rendering](ZOTERO_WORKFLOW.md#citation-rendering-in-existing-notes):
  local bibliography and read-only Zotero / Better BibTeX lookup.

- [Subsystem ownership and integration boundaries](INTEGRATION_BOUNDARIES.md):
  creation, editing, execution, synchronization and reference responsibilities
  across notes, notebooks, runtimes, queues and external services.

- [Operational feature use](OPERATIONAL_USAGE.md): existing counts, coverage gaps
  and required reports of used and persistently unused features.
- [Optional diagnostics plugin](DIAGNOSTICS_PLUGIN.md): bounded local reports
  and opt-in weekly scheduling, with further checks specified separately.

- [Notes applications](NOTE_COMPANIONS.md): current
  Obsidian handoff, Emacs capture with Denote or Org-roam, and format limits.
- [W3C PROV lab-notebook design](PROVENANCE_DESIGN.md): shared provenance model,
  plugin responsibilities and the notebook provenance export.
- [Study archive/delete requirements](ACTIVE_STUDY_DESIGN.md#archive-and-delete-studies):
  lifecycle contract, shared-data boundaries and completion checks.
- [Zotero integration design](RESEARCH_WORKSTATION_DESIGN.md#zotero-integration):
  reference, attachment and citation responsibilities.
- [Related research](RESEARCH_WORKSTATION_DESIGN.md#related-systems-and-reuse) compares
  Eigenius, Axiom Math, Google AI co-scientist and Kosmos.
- [Optional plugins and integrations](RESEARCH_WORKSTATION_DESIGN.md#optional-plugins-and-integrations) lists
  tools for notes, references, calculation and proof checking.

- [Contributing](../CONTRIBUTING.md): focused changes, bug reports and larger proposals.
- [Lean lesson packs](LEAN_LESSON_PACKS.md): explicit local content registration and API 1.
- [Development setup](../vscode/README.md#run-from-this-checkout): source launch,
  checks and packaging.
- [Research-workstation design](RESEARCH_WORKSTATION_DESIGN.md): current scope,
  terminology and proposed work.
- [Vision](../VISION.md), [domain model](../DOMAIN_MODEL.md) and
  [UX specification](../UX_SPEC.md):
  product aims, concepts and behavior.
- [Agent instructions](../AGENTS.md), [plan](../CODEX_PLAN.md) and
  [continuation](CODEX_CONTINUATION.md): development constraints and active work.

## Releases

[GitHub releases](https://github.com/flengyel/MRW/releases) provide VSIX packages,
requirements and checksums. See [installation](INSTALLATION.md) and
[release procedure](RELEASING.md).
