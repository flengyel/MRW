# The MRW workspace

On a fresh installation, setup creates `~/mrw-work/MRW.code-workspace` on the
Linux host. To resume existing work, open the same saved workspace. Its filename,
directory, settings and workspace-scoped records can stay in place.

A workspace is VS Code's session boundary: it selects folders, settings and
workspace-scoped MRW records. A **notes folder** supplies ordinary files and the
scope for note links and backlinks. These locations need not coincide.

| Location | Purpose |
| --- | --- |
| `~/mrw-work/MRW.code-workspace` | Default saved workspace on a fresh installation |
| `~/mrw-work/` | General Linux working directory; default parent for new Lean projects |
| A separately selected notes folder | Notes, links and attachments; an Obsidian vault is optional |
| VS Code's private storage on the Linux host | Retained sources, annotations, studies and history, according to their existing stores |
| An MRW source checkout | Extension development; unnecessary for using the VSIX |

For example, `/home/alice/mrw-work/MRW.code-workspace` can read notes at
`/mnt/c/Users/Alice/Notes`. The latter is a valid WSL path to Windows
files. Linux builds work more efficiently on the Linux filesystem; Windows
notes can stay where Obsidian uses them. See
[Microsoft's filesystem guidance](https://learn.microsoft.com/en-us/windows/wsl/filesystems).

## First installation on Windows and WSL2

1. Install VS Code on Windows and Microsoft's **WSL** extension there. Install
   a WSL2 distribution such as Debian; `wsl --list --verbose` in PowerShell
   confirms its name and WSL version. Follow the
   [official WSL setup](https://code.visualstudio.com/docs/remote/wsl#_installation).
2. Run **WSL: Connect to WSL using Distro…**, select Debian and check that the
   bottom-left indicator says **WSL: Debian**. This can be an empty window.
3. In its terminal, run `python3 --version`. MRW requires Python 3.11 or later
   on this host. If absent, install Debian's `python3` package; if its version
   is too old, upgrade the distribution or configure an installed supported
   interpreter with `mrw.pythonExecutable` in Remote settings.
4. [Install the current MRW VSIX](INSTALLATION.md#2-install-both-vsix-packages-on-the-workspace-host)
   on **WSL: Debian**, rather than only the Windows interface.
5. Press **F1** and run **MRW: Set Up MRW Workspace…**. Setup reports the
   workspace path and the Python check. Choose
   **Open in this window** to switch after saving your work, or **Open in new
   window** to keep both sessions open. Repeating setup in the default workspace
   does not open another window.
6. Use **Choose Notes Folder…** for your notes and **Open Document…** to read.
   No import, copied vault or study form is required.

Setup is available on Linux, including Linux SSH hosts. On Windows or macOS
it asks you to connect to a Linux host. It does not install WSL, Python or other
software. Ordinary reading needs no Node/npm, Lean, SageMath or AI account.
Workspace Trust remains VS Code's decision; trust only folders you control.
No setup can promise to suppress every VS Code warning or remote timeout.

## What repeating setup does

If an MRW workspace prepared by setup is already open, setup keeps that workspace.
From another window, it prefers `MRW.code-workspace` or the destination recorded
by **Move Workspace…**. If the default is absent, setup can reuse a differently
named workspace in `~/mrw-work/` or its recorded destination. If several qualify,
open the intended workspace and run setup again.

Setup identifies a differently named file in `~/mrw-work/` by its
`.code-workspace` extension, a folder path resolving to `~/mrw-work/`, and a
saved `mrw.*` setting. For a project workspace elsewhere, use VS Code's
**File → Open Workspace from File…**.

Setup creates `mrw-work`, a saved workspace file and a short README only if missing.
Complete files are published without overwriting a competing or existing file,
then synchronized to disk. If interrupted, rerunning completes missing files.
A reported write/synchronization failure is not reported as successful setup.
Existing settings, comments, README edits and files remain byte-for-byte intact.
A preexisting malformed workspace file is preserved for you to repair in VS Code.

On first creation, setup carries over the configured notes folder, if any, and
sets `mrw.leanStudyParent` to the Linux working directory. Later runs do not
reset either setting. The home and working directory are checked for known
Windows/network filesystems and volatile memory-backed mounts; redirected target
paths are rejected. Setup neither
runs on activation nor moves data. It switches windows only after your explicit
choice. Switching in this window checks unsaved documents and MRW drafts first.

To reopen the default workspace from a Debian terminal:

```sh
code "$HOME/mrw-work/MRW.code-workspace"
```

If setup reports another workspace path, open that path instead.
Opening `~/mrw-work` as a folder instead selects a different workspace identity.
Use **Move Workspace…** to change its location. Different dedicated
project workspaces remain possible, but a new topic or document does not require
one. Reopen Document, sources, studies and history belong to the selected session.

## Existing work and relocation

Creating the default workspace does **not** merge other workspaces. Keep the
original sessions available: their notes, annotated sources, study drafts,
history and Lean working copies remain at their existing locations. Do not
replace or edit VS Code's live state databases. Setup does not change Obsidian
links or the companion `.obsidian/mrw.json` routing file.

Use **Show Artifact Location** in the original session to identify retained
source storage. The [saved-work guide](ARTIFACT_STORAGE.md) describes explicit,
verified source-store moves/adoption. It does not move active Studies, recorder
history, editor recovery, Lean resumption state or all navigation state. The
[folder preparation workflow](FOLDER_RENAME_WORKFLOW.md) has the same limits;
it is not an atomic move of the whole workspace.

**Move Workspace…** copies and verifies the workspace and its private MRW work,
then commits one destination. **Recover Workspace Move** resolves interruptions.
Originals remain available. Opening the destination is explicit and uses this
window. Setup follows the committed destination on subsequent runs. Read the
[relocation guide](WORKSPACE_RELOCATION_DESIGN.md) for scope, root-relative locations
and remaining limits. This relocates one workspace; it does not merge several.

## Optional companions

| Task | Additional setup |
| --- | --- |
| Lean study and proof development | Official Lean 4 extension and elan/Lean on the Linux workspace host. [Lean setup](LEAN_STUDY_WORKFLOW.md). New projects use `mrw.leanStudyParent`; existing copies stay in place. |
| SageMath notebooks | Jupyter and SageMath support on the workspace host, with an explicitly connected SagePod kernel. [SagePod setup](GETTING_STARTED_WSL_SAGEPOD.md). Its notebook mount is separate from the MRW workspace. |
| Obsidian editing | Select the same notes folder both applications use. [Obsidian setup](OBSIDIAN_WORKFLOW.md). No Obsidian installation is required for plain Markdown. |
| TikZ and Xy-pic diagrams | The tools and explicit render action in [Diagram setup](TIKZ_WORKFLOW.md). |
| Zotero references | Zotero's enabled local API. [Zotero setup](ZOTERO_WORKFLOW.md). |
| Artemov Selector Kernel | Bundled PA proof playback works out of the box; live Rust runs use `mrw.selectorKernelExecutable`. [Selector kernel setup](SELECTOR_KERNEL_WORKFLOW.md). |

## Troubleshooting

- **No MRW command:** check MRW under the connected host's installed extensions,
  its active version, and Workspace Trust. Installing locally alone is insufficient.
- **Records appear missing:** reopen their original `.code-workspace` file or
  folder. Do not create replacement records to compensate for a different session.
- **The notes folder is wrong:** choose the intended folder or a recent entry
  with **Choose Notes Folder…**. Opening a document does not change this setting.
- **WSL timed out:** reconnect to Debian, then open the same saved workspace.
  A timeout does not require creating another workspace.
- **Python check failed:** verify the executable in the connected host's terminal
  and its Remote setting. Python inside SagePod does not supply MRW's interpreter.
