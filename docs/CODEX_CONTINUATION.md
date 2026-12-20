# Continue MRW development

Before modifying code or documentation, read [AGENTS.md](../AGENTS.md), the
mandatory [documentation requirements](../CONTRIBUTING.md#documentation), the
[development plan](../CODEX_PLAN.md), and the
[design register](DESIGN_RECONCILIATION.md). Active user instructions define the
current task; the design register supplies governing requirements and verified
status.

## Resume the authorized task

1. Inspect `main`, the working tree, and relevant source files before making
   changes. Preserve uncommitted work, ordinary documents, private stores,
   drafts, and open requests, and verify the actual workspace and installed
   versions directly rather than copying paths or versions from earlier
   sessions.
2. Carry forward the stated objective and unresolved findings (follow-up
   questions refine active work unless they explicitly replace or cancel it).
   Never repeat a delivered increment, restore a removed interaction from an
   older prompt, or treat a committed design proposal as authorization to build
   unrequested scope.
3. Delegate to existing workflows and maintaining applications first under the
   [integration contract](INTEGRATION_BOUNDARIES.md), and run the
   [native-test isolation guard](NATIVE_TEST_ISOLATION.md) before any mutation
   test. Opening a note starts no exercise; source study and proof study start
   only on explicit user commands.

## Verify and complete

- Run checks matched to the change, keeping source inspection, component tests,
  native observations, and mathematical-use evidence distinct and reporting
  unavailable checks explicitly (documentation-only changes verify links,
  commands, and examples rather than running unrelated runtime campaigns).
- Update affected guides alongside implementation changes and update the
  design register once per changed requirement. Put the problem, changes,
  verification, and remaining limits in the commit or pull-request description.
- Follow the [release procedure](RELEASING.md) only when release work is
  authorized. Report repository revision, package/release, and installation
  separately—publishing a release never authorizes installing it into or
  reloading the working window.
