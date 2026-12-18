# Study notebooks with VS Code Jupyter and SagePod

Pair ordinary `.ipynb` notebooks (edited through Microsoft's Jupyter extension
against a running SagePod container) with MRW's retained sources, exact passage
links, annotations, and Markdown **Contents**.

Following [the integration contract](INTEGRATION_BOUNDARIES.md), Jupyter owns
notebook editing and kernel connections, SagePod owns the SageMath container
runtime, SageQueue owns batch jobs, and MRW keeps its Python backend on the
workspace host without adding a second notebook controller or container
service. For step-by-step first-time setup, follow
[Install MRW and use SagePod in WSL2](GETTING_STARTED_WSL_SAGEPOD.md); for
reading-only setup, see [Installation](INSTALLATION.md).

## Batch jobs with SageQueue

[SageQueue](https://github.com/flengyel/sagequeue) runs batch SageMath scripts
against an existing SagePod instance and owns submissions, partitions, workers,
resource limits, and job logs. Use Jupyter for interactive notebooks and
SageQueue for batch runs (see
[SageMath, SagePod, Jupyter, and SageQueue](RECOMMENDED_EXTENSIONS.md#sagemath-sagepod-jupyter-and-sagequeue)).

MRW neither submits nor monitors queue jobs, and opening MRW starts no workers
or notebook execution. Any future queue adapter must delegate through
SageQueue's supported CLI/API and preserve its task IDs, status, and
cancellation/retry semantics rather than editing queue internals. Synchronizing
notebook files or MRW links never synchronizes live kernels, worker state, or
container environments.

## Prepare the extensions and container

### Install extensions in the workspace host

Install both extensions on your Linux/WSL2 workspace host (not only locally on
Windows):

- **Jupyter** (`ms-toolsai.jupyter`, including its renderer and keymap
  companions).
- **SageMath Enhanced** (`Lov3.sagemath-enhanced`) to register the `sage` cell
  language—without it, Jupyter may display the kernel yet leave `sage` cells
  unexecutable. Save open work and reload the window after installing it.

Use Jupyter's notebook execution controls (this workflow does not use **Run
SageMath File** or require a host SageMath installation). MRW requires Python
3.11+ on the workspace host, while the Sage kernel uses Python and Sage inside
SagePod. Python/Pylance extensions are optional and do not install SageMath.

### Inspect the running SagePod container

From your SagePod checkout on the workspace host:

```bash
podman ps --format '{{.Names}} {{.Status}} {{.Ports}} {{.Image}}'
podman port sagepod
podman inspect sagepod --format '{{json .Mounts}}'
```

Reuse your configured container name, image, port, and mounts. If the container
is stopped, confirm the expected image exists and start it with
`./man-up.sh --no-follow` using your existing overrides (note that it can build
a missing image; never rerun setup or permission repair on a working mount, and
save other sessions before changing containers).

Retrieve the current authenticated URL privately with `bin/jupyter-url.sh`
(without restarting kernels; older checkouts can inspect startup output or
`podman logs --tail 2000 sagepod`). Keep token-bearing URLs out of notes,
settings, issues, and Git, and always connect to the **published host port**
(typically `http://127.0.0.1:8889`, mapped to container port `8888`).

Open a study folder inside your persistent notebook mount on the same VS Code
workspace host (trusting only folders you control), then open or create an
`.ipynb` notebook (**Create: New Jupyter Notebook**).

## Select SagePod explicitly

1. Click **Select Kernel** at the upper right (or run **Notebook: Select
   Notebook Kernel**; pick **Select Another Kernel…** if recent kernels appear
   first).
2. Choose **Existing Jupyter Server…**, paste the authenticated URL, and assign
   a clear name such as `SagePod (WSL, 8889)`.
3. Select the **SageMath** kernel (for example, **SageMath 10.10**, kernelspec
   `sagemath`). If it is missing, diagnose server discovery rather than falling
   back to the server's default `python3` kernel.
4. Execute only the cells you intend to run via per-cell Run or **Run All** (a
   trusted notebook or remembered kernel never proves cells have run).

Jupyter owns the saved server connection and credentials (see Microsoft's
[kernel selection](https://code.visualstudio.com/docs/datascience/jupyter-kernel-management#_existing-jupyter-server)
and
[notebook operations](https://code.visualstudio.com/docs/datascience/jupyter-notebooks)
guides).

## Keep paths and state distinct

| Location | Role |
| --- | --- |
| Workspace host `~/Jupyter` | Persistent ordinary files edited and saved by VS Code |
| SagePod `/home/sage/notebooks` | Same bind mount as seen inside the container |
| Workspace-host MRW private storage | Retained sources and annotations (outside the notebook mount) |
| Live Sage kernel | Runtime variables and unsaved computation state (separate from `.ipynb` bytes) |

Host `~/Jupyter/mrw-sagepod-study/sagepod-study.ipynb` corresponds to container
`/home/sage/notebooks/mrw-sagepod-study/sagepod-study.ipynb`; host home paths
do not resolve inside the container. Check `Path.cwd()` in the kernel before
reading relative files. Saving a notebook in VS Code writes the host file
directly without requiring Jupyter's Contents API.

Link a companion Markdown working note from a notebook Markdown cell (such as
`[Working note](overview.md)`), insert MRW passage links in that note with
**MRW: Insert Source or Passage Link…**, and navigate them from the Markdown
editor via **MRW: Follow Source or Passage Link at Cursor** or **MRW: Show
Contents**. MRW reference commands run in Markdown editors, not notebook cells.

Copying `.ipynb` and `.md` files preserves those files and relative links, but
**never transfers MRW's private targets**. Use
[Move Workspace…](WORKSPACE_RELOCATION_DESIGN.md) to relocate a workspace and
its private MRW stores, or [Saved-work storage](ARTIFACT_STORAGE.md) for the
narrower source/research store. Calculations and references never confer
proof-checking status.

## Save, reopen, and reproduce deliberately

- **Save and reopen:** Press **Ctrl+S**, close the notebook, and reopen it from
  Explorer. Saved cells and outputs remain visible, though they do not prove
  live kernel memory or fresh execution.
- **Deliberate reproduction:** Run **Restart Kernel and Run All Cells** on the
  notebook (confirming restart) to discard kernel memory and execute cells top
  to bottom without restarting other notebooks or shutting down SagePod. Save
  the new outputs explicitly and record the Sage/kernel version and external
  data dependencies.
- **Boundaries:** Opening or restoring MRW starts no container and executes no
  cells. Direct notebook-cell AI assistance, automatic response insertion,
  automatic execution, and kernel-memory restoration remain outside MRW.
