# Install Mathematical Research Workstation

The recommended installation pairs **MRW** with **MRW Diagnostics** on the same
Linux, WSL2, or Remote - SSH workspace host.

- [MRW 0.24.31](https://github.com/flengyel/MRW/releases/download/v0.24.31/mrw-0.24.31.vsix) (`flengyel.mrw`): reading, notes, sources, proof tools, and research workflows.
- [MRW Diagnostics 0.1.13](https://github.com/flengyel/MRW/releases/download/v0.24.31/mrw-diagnostics-0.1.13.vsix) (`flengyel.mrw-diagnostics`): optional read-only feature-use and integrity reports.
- [Release notes and SHA256SUMS](https://github.com/flengyel/MRW/releases/tag/v0.24.31)

MRW is distributed through GitHub Releases (there is no VS Code Marketplace
listing). You can omit MRW Diagnostics; core MRW retains all essential storage
checks and usage recording. Weekly diagnostics reports remain opt-in even when
both extensions are installed. To build VSIX packages from source, see
[Package and install a VSIX](../vscode/README.md#package-and-install-a-vsix).

## Prerequisites

| Requirement | Minimum version | Notes |
| --- | --- | --- |
| Workspace host | Linux, WSL2, or Linux Remote - SSH | Windows VS Code can serve as the UI connected to WSL2 or SSH. Native Windows/macOS backends remain unqualified. |
| VS Code | 1.95 (core) / 1.96 (with Diagnostics) | Install both VSIX packages on the Linux workspace host, not only on the Windows UI host. |
| Python | 3.11 or later on the Linux host | Set `mrw.pythonExecutable` only if `python3` is not your target interpreter. |
| Optional companions | None required for reading | Obsidian, Lean 4, Zotero, SagePod/Jupyter, TikZ/Bubblewrap, Rust `ask-kernel`, and AI tools are needed only for their respective workflows. |

<a id="a-mrw-for-reading"></a>

## A. Install MRW for reading and research

### 1. Connect VS Code to your Linux workspace host

On Windows, install Microsoft's [WSL extension](https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-wsl)
(`ms-vscode-remote.remote-wsl`) and follow
[Microsoft's WSL setup](https://code.visualstudio.com/docs/remote/wsl#_installation).
Run `wsl --list --verbose` in Windows PowerShell to verify that your
distribution uses WSL2.

For a fresh installation, run **WSL: Connect to WSL using Distro…** and choose
your Linux distribution (for example, Debian). An empty connected window is
sufficient for installing MRW. If you are upgrading an active installation, save
all open drafts first. Do not use a Stacks study, a temporary test folder, or
the MRW source checkout as your general working workspace.

For a Linux SSH host, connect using Microsoft's Remote - SSH extension instead.
See the [host compatibility table](../vscode/README.md#workspace-hosts-and-dependencies)
for observed vs. intended host arrangements.

In the connected window's integrated Linux terminal, confirm your Python
version:

```sh
python3 --version
```

Keep your MRW workspace and MRW's private saved-work storage on the Linux
filesystem. Your ordinary notes folder can remain on Windows (reached through
`/mnt/c/…`), but Windows-backed private artifact storage is not qualified.

<a id="2-install-both-vsix-packages-in-that-workspace-host"></a>

### 2. Install both VSIX packages on the workspace host

Run **Extensions: Install from VSIX…** in the connected window and install
`mrw-0.24.31.vsix` first, then `mrw-diagnostics-0.1.13.vsix`. Alternatively,
install from that window's integrated Linux terminal:

```sh
code --install-extension /absolute/path/to/mrw-0.24.31.vsix
code --install-extension /absolute/path/to/mrw-diagnostics-0.1.13.vsix
code --list-extensions --show-versions
```

Confirm that `flengyel.mrw@0.24.31` and `flengyel.mrw-diagnostics@0.1.13`
appear under the WSL/SSH host's installed extensions. Save any unfinished work
and reload the window once if VS Code prompts you. Keep existing workspace
storage when upgrading.

After activation:

- Hover over MRW's Activity Bar icon or inspect the sidebar heading to confirm
  the version.
- Run **MRW: Open Tutorial** to verify the active extension build (including
  when a newly installed update is waiting for a reload).
- Access diagnostics reports from **Tools and setup → History and diagnostics…**
  or the Command Palette. To enable opt-in weekly reports, enable
  `mrwDiagnostics.weeklyEnabled` (see [MRW Diagnostics](../diagnostics/README.md)).

<a id="3-open-existing-work"></a>

### 3. Set up your workspace and open a document

1. Press **F1** and run **MRW: Set Up MRW Workspace…**. On a fresh installation,
   setup creates `~/mrw-work/MRW.code-workspace`, checks Python, and offers to
   open the workspace in the current window or a new window. On an upgrade,
   reopen the existing workspace reported by setup. Always reopen the
   `.code-workspace` file (opening `~/mrw-work` as a plain folder selects a
   different VS Code workspace identity). See [Workspace setup](WORKSPACE_SETUP.md).
2. Open the MRW Activity Bar view and choose **Open Document…** (or press **F1**
   and run **MRW: Open Document…**).
3. Choose **Original file** to open a document in place, or **Saved copy** to
   reopen a previously retained source revision.
4. For linked notes, run **Choose Notes Folder…** and pick the folder containing
   your notes (it can live outside the workspace and need not be an Obsidian
   vault).
5. Run **Show Contents** to inspect Markdown headings and links. Follow a link,
   then run **Return to Document** to jump back to that exact occurrence.

Opening or following an ordinary note creates no study record or registration
form. Use **Reopen Document** to restore your last opened file and matching
Markdown selection (preview scroll position and PDF pages are not restored).
See [Documents and Contents](READING_OUTLINE_WORKFLOW.md).

## Optional tools and workflows

### AI assistance

MRW supports two separate, explicit AI workflows (ordinary reading and manual
study require neither):

- **Codex companion (manual clipboard handoff):** Optional source-study and
  proof-work tools prepare exact clipboard payloads containing selected passages
  and your question. MRW never monitors the clipboard or sends requests
  automatically. Import question proposals with **Import questions from
  clipboard**, or review and retain replies with **Paste companion response…**.
  Pasted author labels do not authenticate authorship or mathematical
  correctness. See [Active study workflow](ACTIVE_STUDY_WORKFLOW.md).
- **Separate MRW API connector:** **Ask OpenAI API about Selection…** and **Ask
  OpenAI API About Reader Passage…** prepare a frozen UTF-8 request preview;
  **Send Exact Preview** transmits it using `OPENAI_API_KEY` from the Linux
  extension host's environment (a Codex sign-in does not configure this
  connector, and exporting a variable in an integrated terminal does not update
  an already-running host). Keep credentials out of files and version control.
  See [Reader AI workflow](READER_AI_WORKFLOW.md).

### B. Add SagePod for SageMath computation

[SagePod](https://github.com/flengyel/sagepod) runs SageMath and Jupyter inside
a rootless Podman container. Microsoft's Jupyter extension owns notebook editing
and kernel connections while MRW's Python stays on the workspace host. Opening
MRW never starts a container or executes notebook cells. See the
[SagePod WSL setup guide](GETTING_STARTED_WSL_SAGEPOD.md).

### Reading companions, proof tools, and data transfers

- **Companion extensions:** See [Recommended extensions](RECOMMENDED_EXTENSIONS.md)
  for LaTeX Workshop, Markdown previews, PDF readers, Jupyter, Lean 4, and the
  Rust Artemov Selector Kernel (`ask-kernel`).
- **Obsidian and TikZ:** [Obsidian](OBSIDIAN_WORKFLOW.md) can edit the same
  Markdown files without vault conversion. [Diagram rendering](TIKZ_WORKFLOW.md)
  uses isolated Linux TeX tools on explicit request; cached diagrams open
  offline.
- **Moving workspaces and saved data:** [Folder renaming](FOLDER_RENAME_WORKFLOW.md)
  and [saved-work storage](ARTIFACT_STORAGE.md) move supported source and
  annotation records. Current-study checkpoints and interaction history remain
  in VS Code workspace storage on the Linux host; use **Inspect Study History**
  and **Export Study History…** for readable or JSON copies (note that exports
  may contain private source text and attempts). See
  [Storage and transfers](../README.md#storage-and-transfers).
