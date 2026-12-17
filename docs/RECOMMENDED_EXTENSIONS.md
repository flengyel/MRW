# Companion software and recommended extensions for MRW

Use VS Code's built-in editing and preview tools alongside MRW, and install
optional companions only for the tasks you need—such as compiling LaTeX,
running SageMath notebooks, checking Lean proofs, running the Rust Artemov
Selector Kernel, or reading PDFs. Ordinary Markdown reading, navigation, and
retained-source viewing work without any optional companions.

This guide separates task recommendations from observed host compatibility. An
available VS Code extension is not automatically a tested MRW integration.
Where MRW has host observations, the linked workflow records them.

## Start with built-in VS Code Markdown

Run **Markdown: Open Preview** or **Markdown: Open Preview to the Side**. VS
Code's [built-in Markdown preview](https://code.visualstudio.com/docs/languages/markdown#_math-formula-rendering)
renders inline `$...$` and display `$$...$$` mathematics with KaTeX; you do not
need a separate math extension for basic reading.

MRW opens ordinary Markdown in the native preview and adds scoped WikiLinks,
supported note-local macros, and explicit [diagram rendering](TIKZ_WORKFLOW.md).
MRW's saved-source reader is a separate view with its own offline renderer.
Installing another Markdown preview extension does not replace MRW's native
navigation route or its saved-source reader.

## Choose extensions by task

| Extension | Use with MRW | Additional requirements |
| --- | --- | --- |
| [LaTeX Workshop](https://marketplace.visualstudio.com/items?itemName=James-Yu.latex-workshop) (`James-Yu.latex-workshop`) | Recommended for manuscript editing, compilation, PDF preview, and source/PDF navigation. | A working TeX distribution and build recipe on its execution host. |
| [Markdown Preview Enhanced](https://marketplace.visualstudio.com/items?itemName=shd101wyy.markdown-preview-enhanced) (`shd101wyy.markdown-preview-enhanced`) | Optional richer Markdown preview, diagrams, and export (open through its own named command). | Some export and diagram features require external tools; does not replace MRW's native preview route. |
| [Jupyter](https://marketplace.visualstudio.com/items?itemName=ms-toolsai.jupyter) (`ms-toolsai.jupyter`) | Edit `.ipynb` notebooks and connect to the SagePod Jupyter server. | Requires a kernel such as [SagePod](https://github.com/flengyel/sagepod); the extension does not include a kernel. |
| [SageMath Enhanced](https://marketplace.visualstudio.com/items?itemName=Lov3.sagemath-enhanced) (`Lov3.sagemath-enhanced`) | SageMath syntax support for notebooks and `.sage` files. | Follow the [SagePod workflow](GETTING_STARTED_WSL_SAGEPOD.md). **Run SageMath File** is a separate execution route. |
| [Lean 4](https://marketplace.visualstudio.com/items?itemName=leanprover.lean4) (`leanprover.lean4`) | Edit Lean proofs and inspect live goals in InfoView. | The project's Lean toolchain. Opening a file from MRW does not itself record a formal check in MRW. |
| [vscode-pdf](https://marketplace.visualstudio.com/items?itemName=tomoki1207.pdf) (`tomoki1207.pdf`) | Optional viewer for standalone PDFs when no other reader is installed. | Handoff between a WSL workspace host and this local UI extension remains unobserved; keep a working PDF viewer. |

MRW currently provides file-level PDF opening and Return without PDF Contents,
text extraction, or page restoration. See
[Documents and Contents](READING_OUTLINE_WORKFLOW.md).

### LaTeX Workshop and TeX toolchains

Keep a working LaTeX Workshop configuration on the same host where it runs. See
the [LaTeX Workshop installation guide](https://github.com/James-Yu/LaTeX-Workshop/wiki/Install)
for TeX Live, TinyTeX, and MiKTeX (note that the default `latexmk` recipe needs
Perl, which MiKTeX does not bundle).

For a WSL-hosted LaTeX Workshop installation, the TeX tools must be accessible
inside WSL; a Windows MiKTeX installation alone does not configure the WSL
toolchain. MRW's [diagram renderer](TIKZ_WORKFLOW.md) has its own Linux
requirements (`pdflatex`, Poppler, and `bwrap`).

## OCR for scanned PDFs

A PDF viewer can search embedded text, whereas an image-only scan needs OCR
first. The two VS Code extensions below were reviewed from their maintainers'
documentation on **2026-11-13** and have not been tested in MRW's WSL host.

| Tool | Function | Status and requirements |
| --- | --- | --- |
| [OCRmyPDF](https://ocrmypdf.readthedocs.io/en/latest/introduction.html) | Adds a searchable text layer to a PDF so you can open the copy in your reader. | Command-line tool (not a VS Code extension). Supports Debian and WSL ([installation guide](https://ocrmypdf.readthedocs.io/en/latest/installation.html)). Run from the integrated terminal; MRW has no built-in OCR command. |
| [Werkbank / PDF Workbench](https://marketplace.visualstudio.com/items?itemName=juurpa.pdf-workbench) (`juurpa.pdf-workbench`) | Local OCR with selectable text, PDF editing, and annotation. | Candidate, not an observed MRW integration. Maintainer docs note that formulas are not recognized reliably. |
| [PDF Extractor Plus](https://marketplace.visualstudio.com/items?itemName=kathirvel-labs.pdf-extractor-plus) (`kathirvel-labs.pdf-extractor-plus`) | **OCR Scanned PDF** using Tesseract with text preview and export. | Candidate, not an observed MRW integration. Requires VS Code 1.115 or later; language data may download on first use. |

For a scanned book, test OCR on a few representative pages first and write a
separate output file. Keep the original scan and verify copied formulas,
subscripts, and superscripts against it. OCR text helps locate passages, but it
is neither an exact retained quotation nor a mathematical verification, and it
does not add PDF Contents or page restoration to MRW.

## Artemov Selector Kernel (Rust `ask-kernel`)

[artemov-selector-kernel](https://github.com/flengyel/artemov-selector-kernel)
provides an optional standalone Rust executable (`ask-kernel`) that constructs
and replays concrete Hilbert modus ponens proofs over `.buss` files.

- **Offline playback** works out of the box with no Rust installation (open
  **MRW → Examples… → Artemov selector proof (PA modus ponens)** or run
  **MRW: Play Artemov Proof…**).
- **Live checks** use `ask-kernel` from your `PATH` or from
  `mrw.selectorKernelExecutable`, invoked directly without Python or a shell.
  See [Selector kernel workflow](SELECTOR_KERNEL_WORKFLOW.md).

## SageMath: SagePod, Jupyter, and SageQueue

| Component | Role |
| --- | --- |
| [SagePod](https://github.com/flengyel/sagepod) | Runs SageMath and Jupyter in a rootless Podman container. |
| [Jupyter extension](https://marketplace.visualstudio.com/items?itemName=ms-toolsai.jupyter) | Edits notebooks and connects VS Code to SagePod's SageMath kernel. |
| [SageQueue](https://github.com/flengyel/sagequeue) | Queues SageMath batch jobs in a running SagePod instance with partitions, workers, resource limits, and logs. |
| MRW | Connects reading and retained sources with working files and [retains, compares, and exports saved notebook results](NOTEBOOK_RESULTS.md). |

SageQueue shares SagePod's runtime and requires Python 3.10+, rootless Podman,
and Linux/WSL2 ACL tools (see the
[SageQueue README](https://github.com/flengyel/sagequeue/blob/main/README.md)
and [command reference](https://github.com/flengyel/sagequeue/blob/main/docs/commands.md)).
Use Jupyter for interactive work and SageQueue for batch jobs, tuning worker
concurrency for their shared resources. MRW has no SageQueue submission or
monitoring commands. Follow [SagePod WSL setup](GETTING_STARTED_WSL_SAGEPOD.md)
for interactive notebooks.

## Sagebrush

[Sagebrush](https://sagebrush.space/) provides mathematical notebooks in a
browser and standalone desktop application with its own engines (it is not a VS
Code extension or the SagePod kernel).

To retain a Sagebrush calculation in MRW:

1. Download the notebook from Sagebrush as `.ipynb` (**File → Download**).
2. In MRW, run **Retain Notebook Result…** (use **Include companion files…**
   and record the Sagebrush version in a companion note, since exported
   notebooks label the kernel **SageMath** without recording Sagebrush's
   version).
3. Use **Open Retained Notebook Result…** to inspect or compare captures
   offline.

MRW labels imported `.ipynb` outputs as having unknown execution context; see
[Notebook results](NOTEBOOK_RESULTS.md) and
[Sagebrush design notes](RESEARCH_WORKSTATION_DESIGN.md#sagebrush).

## Obsidian

[Obsidian](https://obsidian.md) is an optional standalone application for
editing the same Markdown files that MRW opens. Select the vault root with
**MRW: Choose Notes Folder…** (or set `mrw.notesFolder` to its absolute path on
the extension host; for Windows Obsidian from WSL, use `/mnt/c/…`).

- **Open in Obsidian** uses Obsidian's registered URI handler (the CLI is
  optional). Set `mrw.obsidianVault` only if the vault name or ID differs from
  the folder name.
- **New Note…** runs your configured Obsidian creation command and template
  (see [Obsidian New Note setup](OBSIDIAN_WORKFLOW.md#new-note)). Ordinary
  non-vault folders open a blank VS Code Markdown editor.
- See [Configure Obsidian with MRW](OBSIDIAN_WORKFLOW.md#configure-obsidian-with-mrw)
  for settings, refresh behavior, and rendering limits. The Archive's desktop
  integration has not been tested.

## Zotero

[Zotero](https://www.zotero.org/) manages bibliographic references and
attachments. MRW reads Zotero through its local desktop API for search,
citation insertion, Pandoc citation preview, and retained attachments—no Zotero
VS Code extension is required. Enable Zotero's local API setting and see
[Zotero workflow](ZOTERO_WORKFLOW.md).

## WSL and remote hosts

Use Microsoft's [WSL](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-wsl)
(`ms-vscode-remote.remote-wsl`) for Windows VS Code connected to WSL2, or
[Remote - SSH](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-ssh)
(`ms-vscode-remote.remote-ssh`) for a Linux SSH host.

Install extensions from the connected window's Extensions view and inspect the
**Local** vs. **WSL/SSH** groups rather than forcing every extension into one
location. See
[Microsoft's remote extension guidance](https://code.visualstudio.com/docs/remote/wsl#_managing-extensions).

<a id="identify-an-existing-markdown-previewer"></a>

## Identify the active Markdown previewer

Open Extensions (**Ctrl+Shift+X**):

- Search `@enabled markdown` to inspect enabled Markdown extensions across the
  Local and WSL/SSH groups.
- Search `@builtin markdown` to inspect VS Code's built-in Markdown features.

The command you invoke determines which previewer opens; installing an
extension alone does not change MRW's default preview route. See
[VS Code extension view filters](https://code.visualstudio.com/docs/configure/extensions/extension-marketplace#_extensions-view-filters).
