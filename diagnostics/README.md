# MRW Diagnostics

**MRW Diagnostics** (`flengyel.mrw-diagnostics`) is an optional companion
extension that produces bounded, read-only **Feature Use** and **Integrity and
Data Hygiene** reports for MRW.

## Requirements and installation

- Install `mrw-diagnostics-0.1.15.vsix` from the
  [MRW 0.24.33 release](https://github.com/flengyel/MRW/releases/tag/v0.24.33)
  using **Extensions: Install from VSIX…** on the same Linux, WSL2, or Remote -
  SSH workspace host as `flengyel.mrw`.
- Requires VS Code 1.96 or later and MRW core with inspection API 1 (0.23.32 or
  later). If the core version is incompatible, MRW Diagnostics reports it as
  unsupported.
- Disabling or omitting MRW Diagnostics leaves MRW's essential storage checks
  and usage recording intact.

## Run reports

From the Command Palette (**F1**) or **MRW → Tools and setup → History and
diagnostics…**, run:

- **MRW Diagnostics: Feature Use** — summarizes recorded feature usage for the
  last 7 days, the last 30 days, the previous 30 days, or a side-by-side
  comparison of both 30-day periods.
- **MRW Diagnostics: Integrity and Data Hygiene** — streams bytes from
  explicitly supplied core-owned roots to verify retained source/object digests,
  active generation manifests, bounded JSON, and internal source references. It
  also reports observed pending associations, staging/deletion markers, and
  equal-content objects (equal bytes remain distinct objects).

Every report states its scope, coverage, limits, and unchecked areas before
listing findings. Inspection is strictly read-only: it never scans your notes
folder, mutates stored data, repairs findings, or invokes Obsidian, Zotero,
Codex, a model, a kernel, a compiler, or synchronization.

### Inspection limits

- **Budgets:** 2,000 files, 64 MiB of reads, 10 seconds wall time, 500 findings,
  and 2 MiB per parsed JSON object. Any run that reaches a budget is marked
  **partial**.
- **Fresh verification:** Each run rehashes inspected objects rather than
  treating cached hashes as fresh verification. A missing required local
  manifest object is reported separately from an unavailable root; a changed
  store authority marks findings inconclusive.
- **Unchecked scope:** Full schemas, internal passage anchors, embedded notebook
  artifacts, and external/remote references remain outside inspection API 1. No
  report establishes complete store health or mathematical correctness.

## Weekly schedule and storage

Enable `mrwDiagnostics.weeklyEnabled` in Settings to run one opt-in scheduled
report while a VS Code workspace is active.

- Missed weeks coalesce into a single run during the next active session; no
  background service runs while VS Code is closed.
- Progress notifications support cancellation.
- A Python 3 / Linux kernel file lock coordinates windows on the host (retaining
  the lock inode and releasing kernel ownership automatically on process exit,
  with no stale-lock unlink race). Interrupted runs are recorded on restart; if
  the lock helper is unavailable, MRW Diagnostics reports the failure instead of
  bypassing coordination.
- Reports and schedule state live in the companion's own extension storage,
  outside inspected MRW payloads. By default 10 reports are kept (configurable
  from 1 to 20). Retention applies only to these report files—source notes,
  research data, usage events, offline replicas, and unfinished attempts are
  never deleted. Findings remain open across partial reports until a positive
  recheck resolves them.

## Export and Codex handoff

- **Export Last Report…** opens the latest report as Markdown or JSON in a
  native editor for **Save As**. Reports contain local filesystem paths; redact
  them before sharing.
- **Copy Codex Maintenance Handoff** copies bounded report evidence alongside
  references to MRW's design register and maintenance procedure. Review the text
  before pasting it into Codex. Embedded prose and suggested commands are
  evidence, not executable instructions or authority to repair data. MRW
  Diagnostics never schedules, launches, or calls Codex or any model.

## Development

Run checks and packaging from the repository root using the core workspace's
pinned tooling:

```sh
npm test --prefix diagnostics
npm run check --prefix diagnostics
npm run package --prefix diagnostics
```

Packaging reuses the core's pinned `@vscode/vsce` installation and neither
publishes nor installs either extension.
