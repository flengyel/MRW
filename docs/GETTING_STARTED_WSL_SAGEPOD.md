# Install MRW and use SagePod in WSL2

Connect a VS Code window in WSL2 to a SageMath notebook running inside
[SagePod](https://github.com/flengyel/sagepod) using Microsoft's Jupyter
extension, then retain saved notebooks and link them to your working notes in
MRW. (The SagePod helper commands below refer to revision `4bc1bc3`.)

For reading alone, follow
[the MRW installation guide](INSTALLATION.md#a-install-mrw-for-reading-and-research)
and download the
[latest published MRW VSIX](https://github.com/flengyel/MRW/releases/latest).
Ordinary reading needs no SagePod, Lean, or AI account. For optional TikZ
diagrams, see [TikZ rendering](TIKZ_WORKFLOW.md). For batch jobs,
[SageQueue](https://github.com/flengyel/sagequeue) shares the same SagePod
runtime and is optional here (see
[SageMath, SagePod, Jupyter, and SageQueue](RECOMMENDED_EXTENSIONS.md#sagemath-sagepod-jupyter-and-sagequeue)).

| Component | Where it runs | What it supplies |
| --- | --- | --- |
| VS Code | Windows | Windows, tabs, editing, saving, and Undo |
| MRW and Python 3.11+ | Your WSL2 distribution | Retained sources, reader annotations, and Markdown Contents |
| Jupyter extension | The same WSL2 workspace host | Notebook editing and connection to the SagePod server |
| SagePod | Rootless Podman container in WSL2 | Jupyter server and the SageMath kernel |

## 1. Open your workspace in WSL2

1. Install
   [VS Code on Windows and Microsoft's WSL extension](https://code.visualstudio.com/docs/remote/wsl#_installation)
   with a WSL2 distribution (such as Debian). Confirm WSL2 in Windows
   PowerShell with `wsl --list --verbose`.
2. Reopen your [saved MRW workspace](WORKSPACE_SETUP.md) from a WSL terminal
   (replace the path if setup reported another filename):

   ```bash
   code "$HOME/mrw-work/MRW.code-workspace"
   ```

   All shell commands below run **inside WSL2**. SagePod's persistent notebook
   folder (normally `~/Jupyter`) stays independent of this workspace—open its
   notebooks in place rather than switching workspaces just to open a notebook.
3. Confirm the bottom-left indicator displays **WSL: Debian** (or your chosen
   distribution), open **Terminal → New Terminal**, and verify Python 3.11+:

   ```bash
   python3 --version
   ```

   MRW uses Python 3.11+ on the WSL2 host independently of Python inside
   SagePod (set `mrw.pythonExecutable` in Remote settings if needed).

If SagePod is not yet installed, complete
[step 3](#3-obtain-sagepods-current-login-url) before opening its notebook
directory. Keep notebooks and MRW's private storage on the Linux filesystem
(Windows-backed private artifact storage is not qualified).

## 2. Install MRW and notebook extensions

In the WSL2 VS Code window, press **Ctrl+Shift+X** and install each extension
in the location listed:

| Extension | Identifier | Installation location |
| --- | --- | --- |
| WSL | `ms-vscode-remote.remote-wsl` | Windows / Local |
| MRW | `flengyel.mrw` | WSL (from VSIX) |
| Jupyter | `ms-toolsai.jupyter` | WSL |
| SageMath Enhanced | `Lov3.sagemath-enhanced` | WSL |

Install MRW via **F1 → Extensions: Install from VSIX…** (`mrw-0.24.33.vsix`),
or from the WSL integrated terminal:

```bash
code --install-extension /absolute/path/to/mrw-0.24.33.vsix
code --list-extensions --show-versions
```

Confirm that `flengyel.mrw@0.24.33`, Jupyter, and SageMath Enhanced appear
under **WSL: \<distro\> — Installed** (click **Install in WSL** if any appears
only under **Local — Installed**; see Microsoft's
[WSL extension guide](https://code.visualstudio.com/docs/remote/wsl#_managing-extensions)).

Save ordinary documents and open MRW annotation forms, then reload the window
after installing **SageMath Enhanced** so it registers the `sage` cell
language. Use Jupyter's notebook Run controls (**Run SageMath File** is a
separate command; Sage does not need to be installed directly on the WSL host).
An installed VSIX requires no Node/npm, Lean, or separate Python package
install, and upgrading never requires deleting workspace storage.

## 3. Obtain SagePod's current login URL

Run these commands inside the WSL user and checkout that own your SagePod
installation (assuming the defaults `~/src/sagepod` and container `sagepod`):

```bash
cd ~/src/sagepod
podman ps -a --format '{{.Names}} {{.Status}} {{.Ports}} {{.Image}}'
```

- **Running container:** Print the current authenticated URL without restarting
  kernels:

  ```bash
  bin/jupyter-url.sh
  ```

  Copy the printed URL (normally `http://localhost:8889/…` with a login token)
  for step 4. Treat this URL as a secret—keep it out of notes, notebook cells,
  workspace settings, screenshots, and Git. (If password authentication is
  configured, the helper reports that instead.)
- **Stopped container:** Save work in other sessions and follow
  [SagePod's start instructions](https://github.com/flengyel/sagepod#start-and-stop)
  with your existing overrides. Note that `./man-up.sh --no-follow` can build a
  missing image or recreate the container when configuration changes; never
  rerun setup or permission repair just to reconnect VS Code.
- **First installation:** Follow
  [SagePod prerequisites](https://github.com/flengyel/sagepod#prerequisites) and
  [installation steps](https://github.com/flengyel/sagepod#install). Review
  `bin/setup.sh` before running it (especially if notebooks already exist),
  then return here once it prints the login URL.

Always use the **published host port** (normally `8889`), not the internal
container port `8888`. Check the port mapping with:

```bash
podman port sagepod
```

## 4. Select the server and SageMath kernel

In your WSL2 VS Code window:

1. Create a notebook with **F1 → Create: New Jupyter Notebook** and save it as
   an `.ipynb` file in your persistent study folder (or open an existing
   notebook).
2. Click **Select Kernel** at the upper right (choose **Select Another
   Kernel…** if recent kernels appear first).
3. Choose **Existing Jupyter Server…**, paste the authenticated URL from step
   3, and give it a clear display name such as `SagePod (WSL, 8889)`.
4. Select **SageMath** (for example, **SageMath 10.10**, kernelspec
   `sagemath`)—do not choose **Python 3 (ipykernel)**.

Confirm **SageMath** appears in the upper-right corner. Jupyter owns this
server connection and token storage (see Microsoft's
[existing Jupyter server guide](https://code.visualstudio.com/docs/datascience/jupyter-kernel-management#_existing-jupyter-server)).

### Add and run a verification cell

Click **+ Code** (or press **Esc**, then **B**) and enter:

```python
from sage.env import SAGE_VERSION
print(SAGE_VERSION)
factor(2^10 - 1)
```

Click **▶ Run** (or press **Ctrl+Enter** / **Shift+Enter**) and press
**Ctrl+S** to save. On the recorded SagePod image this prints `10.10` and
`3 * 11 * 31`. See Microsoft's
[Jupyter cell controls](https://code.visualstudio.com/docs/datascience/jupyter-notebooks#_add-additional-code-cells).

## 5. Read, take notes, and calculate together

Keep an ordinary Markdown working note beside your notebook (no template is
required):

1. In the **same workspace**, open a UTF-8 source text, save edits, select a
   passage, and run **Retain Document as Source** (use **Add Selected Passage**
   for additional passages, or **Open Saved Source…** for existing retained
   work).
2. In your working note, run **Insert Source or Passage Link…** and pick the
   retained source or passage.
3. Run **Show Contents** with that Markdown file active to navigate headings
   and source references, and use **Return to Document** to jump back to the
   exact citing occurrence.
4. Link from a notebook Markdown cell with a relative link such as
   `[Working note](overview.md)` and link back to the notebook from the note.
   MRW reference commands run in Markdown editors, not inside notebook cells.

Use [Stacks/Kerodon import](STACKS_WORKFLOW.md) when you need a published
section; opening retained sources, Contents, and annotations starts no network
or code execution. See [Documents and Contents](READING_OUTLINE_WORKFLOW.md).

Retained sources and annotations live in workspace-scoped private storage.
Copying only `.ipynb` and `.md` files does not transfer private MRW targets;
keep the same workspace or use [Saved-work storage](ARTIFACT_STORAGE.md) for
explicit transfers.

## 6. Save and return later

Press **Ctrl+S** to save notebooks and Markdown files, and save MRW annotation
forms with their own **Save** button. When you reopen the workspace, saved
notebook outputs stay visible, while live Sage variables belong to the kernel
and may require reconnecting and rerunning cells deliberately—reopening MRW
runs no cells and starts no container.

With the default mount, host `~/Jupyter` maps to `/home/sage/notebooks` inside
SagePod. Use container paths inside Sage code and host paths in VS Code.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| No MRW commands or icon | Check the bottom-left WSL indicator, MRW under **WSL — Installed**, Python 3.11+, and Workspace Trust. Use **F1** if Activity Bar placement changed. |
| No SagePod container | Verify container name and WSL user/distribution. Start SagePod directly; MRW never starts containers. |
| Login rejected | Run `bin/jupyter-url.sh` for a fresh URL and verify the published host port (`8889`). |
| No **Existing Jupyter Server** option | Confirm Microsoft's Jupyter extension is installed in WSL, then choose **Select Another Kernel…**. |
| Notebook runs Python instead of Sage | Select the SagePod server's `sagemath` kernel; Python extensions do not install SageMath. |
| Sage selected, but Run does nothing | Verify **SageMath Enhanced** is installed in WSL to register `sage`, save work, and reload the window. |
| Sage cannot find a file VS Code sees | Compare host (`~/Jupyter`) vs. container (`/home/sage/notebooks`) paths and check `Path.cwd()` in the kernel. |
| MRW link reports wrong workspace or missing target | Reopen the originating workspace and valid retained store; never recreate replacement records to fix a link. |

## Build the VSIX and further help

- **Build from source:** See [Installation](INSTALLATION.md) and
  [Package and install a VSIX](../vscode/README.md#package-and-install-a-vsix)
  (keep the source checkout separate from your MRW workspace and `~/Jupyter`).
- **Next guides:** [Retained notebook results](NOTEBOOK_RESULTS.md),
  [Optional source study](ACTIVE_STUDY_WORKFLOW.md), and
  [Reader AI](READER_AI_WORKFLOW.md).
