# Mathematical Research Workstation

<p align="center">
  <a href="docs/assets/avatars/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/mrw-logo-dark.png">
      <img src="docs/assets/mrw-logo-dark.png" width="224" alt="MRW emblem. A spear and Turing tape on the left, books and a threaded spindle on the right.">
    </picture>
  </a>
</p>

**Mathematical Research Workstation (MRW)** is an experimental VS Code
extension for reading, annotating, verifying, and resuming mathematical work.

[Download MRW 0.24.31 (VSIX)](https://github.com/flengyel/MRW/releases/download/v0.24.31/mrw-0.24.31.vsix)
· [Release and checksums](https://github.com/flengyel/MRW/releases/tag/v0.24.31)
· [Installation](docs/INSTALLATION.md)
· [Documentation index](docs/README.md)

## Requirements

- **Host:** Linux (local, WSL2, or Remote - SSH)
- **VS Code:** 1.95 or later (1.96 or later when using [MRW Diagnostics](diagnostics/README.md))
- **Python:** 3.11 or later on the workspace host
- **Extension ID:** `flengyel.mrw`

Ordinary reading and note-taking require no Obsidian vault, Lean toolchain,
SageMath server, Rust binary, or AI account. Optional features use their own
companion tools.

<a id="open-existing-work"></a>

## Quick start

1. Install the VSIX package and run **MRW: Set Up MRW Workspace…** from the
   Command Palette (**F1**). Open the workspace that setup reports (on a first
   installation, `~/mrw-work/MRW.code-workspace`). Run **MRW: Open Tutorial**
   at any time to check your active build and read task-first instructions.
   See [Workspace setup](docs/WORKSPACE_SETUP.md).
2. Select **Open Document…** to open an existing paper or note. To create notes,
   select **Choose Notes Folder…**, then **New Note…**.
   See [Mathematics in ordinary notes](docs/MATHEMATICS_WITH_NOTES.md).
3. Follow a link from **Contents** in a Markdown document, then use **Return to
   Document** to return to that exact occurrence. Use **Recent Documents…** to
   reopen recent notes, PDFs, and text files.

<a id="optional-source-study"></a>
<a id="justification"></a>

## Core capabilities

| Goal | How to do it in MRW |
| --- | --- |
| Cite an online mathematical source | Use [**Import Source…**](docs/SOURCE_PLUGINS.md) for the Stacks Project, Kerodon, Clowder, or nLab. Every retained citation pins the exact revision and passage. |
| Outline a book, chapter, or paper | Run [**Outline a Work…**](docs/READING_OUTLINE_WORKFLOW.md#outline-a-book-chapter-or-paper) to build an editable Markdown overview with exact citations across multiple works. |
| Map dependencies inside a proof | Select a Markdown or LaTeX passage and run [**Generate Mathematical Atlas…**](docs/PROOF_STUDY_WORKFLOW.md#start-an-atlas-from-a-passage). Inspect citations in **Proof map**, read statements and proofs in **Blueprint**, and refine structure in **Reading list**. |
| Animate Hilbert proofs as proof nets and Gentzen trees | Run [**Play Artemov Proof…**](docs/SELECTOR_KERNEL_WORKFLOW.md) (or open **Examples… → Artemov selector proof (PA modus ponens)**) to step through verified concrete Peano Arithmetic proofs in **Proof Net**, paper-style **Gentzen Tree**, and **Hilbert Graph** views. |
| Inspect grounds and dependency routes | In [**Justification…**](docs/JUSTIFICATION_WORKFLOW.md), open **Explore Euclid’s lemma** to compare proofs using Bézout’s identity and unique factorization. MRW’s Lean checker verifies derivations under explicitly admitted premises in a non-factive fragment of Artemov’s Justification Logic. |
| Sample definitions or follow feeds | Enable [**Book Sampler…** or **Mathematics News…**](docs/READING_COMPANIONS.md) for your workspace and choose which works or RSS/Atom feeds to read. |
| Practice and revisit a difficult step | Select a saved passage and run **Study Current Material**. Write a recall question, choose **Keep for spaced review**, and return later with **Resume Study**. See [Active study workflow](docs/ACTIVE_STUDY_WORKFLOW.md#review-and-effort). |
| Retain and compare calculations | Run [**Retain Notebook Result…**](docs/NOTEBOOK_RESULTS.md) to snapshot a saved `.ipynb` file with its code and outputs, then choose **Compare with another retained result** without executing any kernel. |

## Optional companions and integrations

| Companion | Role with MRW |
| --- | --- |
| [Obsidian](docs/OBSIDIAN_WORKFLOW.md) | Create notes using your vault’s configured command and template, and link vault notes to retained passages. |
| [Emacs](docs/NOTE_COMPANIONS.md#capture-a-passage-in-emacs) | Send a retained passage and its source link to a Denote or Org-roam capture template. |
| [Zotero](docs/ZOTERO_WORKFLOW.md) | Search references read-only through Zotero’s local API, retain attachments, and insert or preview Pandoc citations. |
| [Lean 4](docs/LEAN_STUDY_WORKFLOW.md) | Work through interactive Lean lessons and inspect live proof goals in the official Lean 4 InfoView. |
| [Artemov Selector Kernel (`ask-kernel`)](docs/SELECTOR_KERNEL_WORKFLOW.md) | Run a local Rust executable directly (without Python or a shell) to construct and replay concrete Hilbert modus ponens proofs (`scope: concrete_instance_only`). |
| [Jupyter and SagePod](docs/SAGEPOD_NOTEBOOK_WORKFLOW.md) | Execute SageMath cells in Jupyter using SagePod’s rootless Podman kernel. |
| [Codex and the OpenAI API](docs/READER_AI_WORKFLOW.md) | Copy exact context to Codex manually, or preview exact UTF-8 bytes and explicitly send a request through MRW’s separate API connector. |
| [MRW Diagnostics](diagnostics/README.md) | On VS Code 1.96+, run read-only integrity and feature-use reports without mutating research data. |

## Related research

| System | Focus |
| --- | --- |
| [Eigenius](https://eigenius.io/docs/platform/justification-logic/) | Records evidence for research claims using Justification Logic. |
| [Axiom Math](https://axiommath.ai/mission/) | Develops AI systems to propose conjectures, find proofs, and translate between Lean and informal proofs. |
| [Google AI co-scientist](https://research.google/blog/accelerating-scientific-breakthroughs-with-an-ai-co-scientist/) | Proposes, compares, and revises scientific hypotheses. |
| [Kosmos](https://advances.edisonscientific.com/research/announcing-kosmos/) | Analyzes data and links conclusions to code and passages in the literature. |

See [Further comparisons](docs/RESEARCH_WORKSTATION_DESIGN.md#related-systems-and-reuse).

## Architecture

![MRW architecture](docs/assets/mrw-architecture.png)

The VS Code extension owns commands, webviews, document navigation, and direct
local adapters; its bundled Python core handles source imports, record
validation, exact request preparation, and immutable artifact storage.
See [Architecture in brief](docs/ARCHITECTURE.md) and [Domain model](DOMAIN_MODEL.md).

<a id="data-and-transfers"></a>

## Storage and transfers

MRW stores retained passages, annotations, and study records separately from
your ordinary notes.

- Use [**Move Saved Work Directory…**](docs/ARTIFACT_STORAGE.md#what-moves) to
  relocate saved sources, annotations, and justification records.
- Use [**Move Workspace…**](docs/WORKSPACE_RELOCATION_DESIGN.md#using-the-commands)
  to relocate a workspace together with its study history and retained notebook
  results.

For the archived former desktop editor, see the
[v0.23.66 archive](https://github.com/flengyel/MRW/blob/v0.23.66/README.md#qt-editor-source-installation).

## Contributors

- [Florian Lengyel](https://github.com/flengyel) maintains MRW.
- [Codex](https://github.com/codex) contributed to implementation, regression
  testing, and release verification.

## Documentation and license

[Documentation index](docs/README.md)
· [Vision](VISION.md)
· [Implementation status](docs/DESIGN_RECONCILIATION.md)
· [Contributing](CONTRIBUTING.md)
· [Avatar images](docs/assets/avatars/)

Copyright 2026 F. Lengyel. Licensed under [Apache-2.0](LICENSE). Third-party
material retains its [source licenses and notices](tests/fixtures/stacks/README.md).
