# Publish a GitHub release

MRW is distributed as a workspace-extension VSIX (`flengyel.mrw`) paired with
the optional **MRW Diagnostics** VSIX (`flengyel.mrw-diagnostics`). The current
release is [0.24.31](https://github.com/flengyel/MRW/releases/tag/v0.24.31).
Updates require downloading and installing a newer VSIX; there is no automatic
update channel or VS Code Marketplace listing.

This procedure publishes packages on GitHub only—it never installs into or
reloads your working VS Code window.

## Release policy

- Publish normal releases with `prerelease: false` and mark the newest release
  as **Latest**. Reserve the prerelease flag only for explicitly designated
  test candidates (MRW's experimental status does not require marking releases
  as prereleases).
- **Promoting an existing prerelease:** Clear **Set as a pre-release**, select
  **Set as the latest release**, and save. Keep its tag, version, assets, and
  checksums unchanged (no rebuild required), then verify the release page and
  the [latest-release link](https://github.com/flengyel/MRW/releases/latest).

## 1. Prepare release commits A and B

1. Fetch `origin`, reconcile `main` without discarding local work, and inspect
   remote tags and all releases (including drafts). Choose an unused patch
   version; never move a published tag or overwrite a published asset. Use an
   isolated worktree when needed, keeping your working VS Code window and
   private data untouched.
2. Update version metadata and links, then commit as **A**:
   - Bump `vscode/package.json`, matching root metadata in
     `vscode/package-lock.json`, `pyproject.toml`, and `src/mrw/__init__.py` to
     the same version (preserving dependency pins).
   - Set the `mrw` Activity Bar container title in `vscode/package.json` to
     `MRW <version>` (package verification rejects stale titles).
   - Update versioned release and VSIX links in [README.md](../README.md),
     [vscode/README.md](../vscode/README.md), and
     [INSTALLATION.md](INSTALLATION.md). Keep release facts and check results
     in release notes or the pull request.
3. Update `vscode/media/build-info.json` with the selected version, **A**'s
   full commit SHA, and `"localChanges": false`, then commit only that file as
   **B**. Verify that the **A**-to-**B** diff contains only `build-info.json`.
   Build strictly from clean **B** (any change to source or the bundled
   tutorial requires rebuilding and re-running checks before tagging).

## 2. Build and verify VSIX packages

With Linux Node.js 22+, `npm`, and Python 3.11+, run from the repository root:

```sh
npm ci --prefix vscode --ignore-scripts
node --test vscode/test/tutorial.test.js
TZ=UTC SOURCE_DATE_EPOCH=1792094267 npm run package --prefix vscode
core_version=$(node -p "require('./vscode/package.json').version")
diagnostics_version=$(node -p "require('./diagnostics/package.json').version")
npm run check --prefix diagnostics
npm test --prefix diagnostics
TZ=UTC SOURCE_DATE_EPOCH=1792094267 npm run package --prefix diagnostics
python3 vscode/scripts/verify-vsix.py "vscode/mrw-$core_version.vsix" \
  --diagnostics "diagnostics/mrw-diagnostics-$diagnostics_version.vsix"
```

Complete these release checks before generating checksums:

- Verify changed documentation and links; record dependency audit findings
  without silently altering pinned versions.
- Compare runtime files against the prior verified baseline and run regressions
  for uncovered runtime changes. Shared reader/plugin changes require the full
  Python and extension test suites, syntax checks, a clean wheel install, an
  extracted-VSIX bridge check, and isolated interface checks (documentation-only
  shortcuts do not apply to code changes).
- Confirm no stale generated `.vsix` files are present, and inspect product
  names, icons, command labels, manifest, build marker, tutorial, guide links,
  packaged README, and bundled licenses/notices in both extracted VSIX files
  (confirming no vault files, private settings, logs, or test evidence are
  bundled).
- Verify fresh workspace setup, reopening a differently named workspace, and
  following a registered move (see [Workspace setup](WORKSPACE_SETUP.md)). Keep
  one-time conversions and original evidence outside maintained source and
  installation directories.

## 3. Generate checksums

Stage both packages outside tracked source and compute `SHA256SUMS`:

```sh
release_dir=$(mktemp -d)
cp "vscode/mrw-$core_version.vsix" "diagnostics/mrw-diagnostics-$diagnostics_version.vsix" "$release_dir/"
(cd "$release_dir" && sha256sum *.vsix > SHA256SUMS && sha256sum -c SHA256SUMS)
```

Keep packages, checksums, and build/check logs outside tracked source, retain
local logs and exit statuses, and upload only the intended release assets.

## 4. Tag and publish on GitHub

1. Fetch again, reconcile any concurrent `main` commits, and confirm **B** is
   on `main`.
2. Tag **B** as `v<core_version>` and push the tag.
3. Create a **draft release** with `prerelease: false`, attach both `.vsix`
   files and `SHA256SUMS`, and write release notes identifying commits **B**
   and **A**, actual changes, requirements, installation, optional companions,
   known limits, manual update steps, and links to
   [INSTALLATION.md](INSTALLATION.md),
   [READING_OUTLINE_WORKFLOW.md](READING_OUTLINE_WORKFLOW.md), and
   [TIKZ_WORKFLOW.md](TIKZ_WORKFLOW.md).
4. Publish the completed draft and mark it **Latest**. If publication fails,
   leave it pending and preserve the ready assets and release-note text.
5. Verify the published release:
   - Confirm the public release page, `prerelease: false`, latest-release link,
     tag target, and README link.
   - Download both `.vsix` files and `SHA256SUMS` from their versioned URLs,
     compare the extracted manifest against the local build, and verify both
     packages with `sha256sum -c SHA256SUMS`.
   - Record URLs, commits, checksums, and actual checks in the release notes or
     linked pull request.

See
[GitHub's release documentation](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository).
