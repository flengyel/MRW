# Contributing to MRW

MRW is an experimental VS Code extension for mathematical study and research.
Contributions are welcome—especially changes that make mathematical work easier
to read, navigate, check, and resume.

## Useful contributions

Good starting points include reproducible bug reports, focused fixes, clearer
commands, accessibility improvements, documentation corrections, and concrete
mathematical workflow examples.

- Submit small fixes directly as pull requests.
- For substantial changes—new work modes, external integrations, storage
  formats, automatic actions, or changed command behavior—open an issue first
  describing the mathematical task, the current friction, and a short concrete
  example of the proposed interaction.
- Alternative workflows are welcome proposals when they reuse existing notes,
  sources, and records where practical (work modes remain a design exploration,
  not a frozen extension API).

## Reporting a problem

Include:

- Your MRW version, VS Code version, and host setup (for example, Windows +
  WSL2 Debian).
- Expected behavior, actual behavior, and the shortest known reproduction.
- Only minimal, publicly shareable logs, screenshots, or example documents
  (keep credentials and private research out of reports and test fixtures).

For native Obsidian creation checks, always use an isolated disposable vault
with its configured creation template—never write fixture notes into a user's
vault or fill prompts in their working Obsidian window, and never treat unit
tests with synthetic Markdown files as proof that an Obsidian template ran.

## Preparing a pull request

1. Branch from current `main` and keep each pull request focused. Explain the
   problem, resulting behavior, checks performed, and remaining limits in the
   PR description (linking any related issue).
2. Follow the [development guide](vscode/README.md#run-from-this-checkout) for
   setup and run checks matched to your change:
   - Run `python3 scripts/run-tests.py --mode fast` for quick local syntax,
     documentation-link, architecture-DAG, Diagnostics, and focused Python/JS
     checks, or `python3 scripts/run-tests.py` for the full Lean, Python,
     extension, and Diagnostics suite (matching
     [`.github/workflows/ci.yml`](.github/workflows/ci.yml)). Pass
     `--native-diagrams` or `--lean-correspondence` when the corresponding
     local companions are installed.
   - Add focused regression tests for behavioral fixes.
   - For documentation-only changes, verify links, anchors, commands, and
     examples rather than running an unrelated full runtime suite.
   - For UI changes, report the host and observed visible behavior separately
     from controller or rendering tests.
3. Update affected workflow guides and the bundled tutorial whenever commands
   or user interactions change. Pull requests do not need a release package
   unless packaging is part of the change.

## Documentation

Write for the intended reader:

- **User guides:** State purpose, current behavior, working steps,
  prerequisites, recovery, and meaningful limits.
- **Technical specifications:** Define interfaces, invariants, and clearly
  labeled proposals.
- **Change history:** Keep development notes, repair narratives, and check
  output in commits, pull requests, or issues—never append repair logs to a
  guide or create a new repository report for each fix. Release notes summarize
  user-visible changes.

Before finishing any documentation change (including AI-generated drafts):

- Verify command names, settings, and examples against the implementation.
- Check all relative links, URLs, and heading anchors.
- Reconcile status with the
  [design reconciliation register](docs/DESIGN_RECONCILIATION.md), keeping
  delivered capabilities clearly distinct from open goals.
- Remove obsolete instructions, repetition, generic reassurance, and prose that
  adds no instruction, explanation, or necessary limit.

For maintenance driven by usage or integrity reports, follow the
[maintenance contract](docs/CODEX_MAINTENANCE.md) (recording the finding,
governing requirement, diagnosis, and validation); a report recommendation alone
never authorizes expanding scope or deleting retained data.

## Design expectations

- **Feature-use coverage:** Declare
  [operational usage](docs/OPERATIONAL_USAGE.md) coverage for new or changed
  interactions (stable feature ID, child operations separated, test activity
  excluded, missing coverage never treated as zero use, low counts never
  justifying automatic removal).
- **Diagnostics boundary:** The optional
  [diagnostics plugin](docs/DIAGNOSTICS_PLUGIN.md) owns periodic integrity and
  hygiene reporting while core retains required storage checks. Inspection
  never mutates data or repairs silently, and source-plugin API 1 never grants
  maintenance authority.
- **Integration boundaries:** Follow
  [the integration contract](docs/INTEGRATION_BOUNDARIES.md) for any external
  subsystem—state its owner, supported creation/execution route, external
  identities, sync behavior, and evidence limits without bypassing the
  maintaining application.
- **Preservation and UX:** Preserve ordinary notes, unsaved buffers, Return
  destinations, and user pane layouts; keep source revisions and attribution
  distinct from editable explanations; propose incompatible schema changes
  explicitly. Follow
  [Microsoft's VS Code UX guidance](https://code.visualstudio.com/api/ux-guidelines/overview)
  and keep ordinary reading usable without Obsidian, AI accounts, Lean, or
  SageMath.
- **Epistemic precision:** Keep source preservation, software tests,
  calculations, formal proof checking, and reader assessments distinct—display
  or navigation changes never assign mathematical correctness or comprehension.
- **Larger proposals:** Consult the
  [research-workstation design](docs/RESEARCH_WORKSTATION_DESIGN.md).

## AI-assisted contributions

AI-assisted contributions are welcome under the same review standards: inspect
and understand every change, verify all references, report how it was
validated, and preserve attribution for mathematical text, examples, and
retained model responses.

## Native tests

Follow the [native-test isolation procedure](docs/NATIVE_TEST_ISOLATION.md).
The shared guard must pass before any native test activates MRW, patches a host
API, or writes test data. A new window, fixture filename, or supplied path
never proves isolation—never use genuine notes, saved stores, or working
profiles as mutation fixtures.

## Review and licensing

Pull requests are reviewed for usefulness, maintainability, and project fit;
maintainers may request revisions, defer, or decline changes without committing
to a merge or review date.

MRW uses the [Apache-2.0 license](LICENSE). Preserve license notices and supply
source, license, and attribution details for any third-party material added by
a contribution.
