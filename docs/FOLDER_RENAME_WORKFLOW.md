# Rename a study folder without losing saved MRW work

Prepare and reconnect a single-folder MRW study workspace on a Linux, WSL2, or
Linux Remote - SSH host before renaming or moving its directory. MRW preserves
its retained sources, passages, annotations, and other saved research records
while your own file tools perform the directory rename and VS Code owns
ordinary documents.

For a general multi-store workspace move (including active Studies and
history), see [Workspace relocation](WORKSPACE_RELOCATION_DESIGN.md). For a
new general workspace, use [the MRW default workspace](WORKSPACE_SETUP.md)
rather than a subject-specific study folder.

## Before renaming

1. Open the **study folder itself** in the connected VS Code window (opening a
   single Markdown file or a parent development checkout does not open that
   study's private records).
2. Save all ordinary documents, notebooks, reader annotation forms, and human
   investigation summaries, finish or discard unsent MRW requests, and close
   other MRW windows using this store.
3. Run **MRW: Prepare Folder Rename…**, review the project and saved-work
   locations, and choose **Prepare saved work**.
4. Wait for **Saved MRW work prepared**. MRW copies and verifies the
   workspace's saved artifacts into private host-local extension storage
   outside the study folder and commits the binding before removing exact old
   owned payloads (ordinary files stay untouched).
5. Record the displayed saved-work location, close the workspace normally,
   rename or move the study folder with your file tools, and reopen the new
   folder in VS Code connected to the **same host and profile**.

When renaming a parent directory, prepare **each MRW study workspace inside
it** separately—preparing a parent checkout never discovers nested studies.
Keep the host-local saved-work location in place (this workflow does not move
VS Code storage or your Linux home directory).

## After reopening the renamed folder

1. Run **MRW: Reconnect Saved Work After Folder Rename…**.
2. Pick the prepared study by its previous folder and saved-work location,
   review the old-to-current folder mapping, and choose **Reconnect saved
   work**.
3. Run **MRW: Open Saved Source…** to confirm retained sources, exact ranges,
   and attributed annotations are intact, then reopen your Markdown overview
   and run **MRW: Show Contents** as needed.
4. Inline MRW references keep their exact targets. For an older external link
   naming the old folder path, copy it and run **MRW: Open Link from
   Clipboard** in the reconnected window (MRW resolves it using the verified
   store identity and local mapping without rewriting the link).

Reconnection verifies store identity, complete manifest, and record
dependencies—the saved shortcut is only a locator and cannot substitute
material. Any existing binding or saved records in the receiving workspace
block reconnection (no overwrite or merge).

## Failures and limits

| Aspect | Behavior |
| --- | --- |
| Preparation blockers | Unsaved reader forms, assistance drafts, unresolved transmissions, incompatible filesystems, or unfinished artifact operations block preparation (cancellation makes no change). |
| Interrupted preparation | Leave the ordinary folder in place and run **MRW: Recover Artifact Move**. Uncertain publication never reports success or retries automatically; [artifact recovery rules](ARTIFACT_STORAGE.md#commit-cancellation-and-recovery) govern authority and cleanup. |
| Shortcut save failure after move | Keep the reported committed path and run **MRW: Open Saved Work Directory…** in the new empty workspace for explicit verification and mapping. Missing or changed stores fail without creating replacements. |
| Already-renamed folders | Preparation must run **before** renaming; MRW never scans old workspace storage or guesses which study belongs to a renamed folder. |
| Multi-project stores | Use [Move/Open Saved Work Directory](ARTIFACT_STORAGE.md) and map all projects explicitly. |
| Not transferred | VS Code recovery, unsent requests, return pins, reading-outline UI preferences, and live webview drafts (save first and reopen ordinary documents). Jumps to original source files at their old paths may be unavailable while exact retained copies stay readable. |

This workflow adds no cross-machine synchronization, Windows private-storage
qualification, or native Windows backend support.
