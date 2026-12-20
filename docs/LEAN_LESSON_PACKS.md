# Lean lesson packs: content API 1

A Lean lesson pack supplies declarative Markdown lessons, pinned Lean project
files, and book references to MRW's installed Lean integration. Packs supply no
executable MRW hooks, add no separate language client, and are registered only
on explicit user action (MRW never scans arbitrary workspaces to discover
packs).

## Try the bundled external example

1. Copy [`examples/lean-lesson-pack`](../examples/lean-lesson-pack/pack.json)
   to a directory outside your MRW installation.
2. Run **MRW: Add Lean Lesson Pack…** and select that directory.
3. Open **Commands → Examples… → Lean 4 lessons**—the external identity-proof
   lesson appears immediately with no extension edit, rebuild, or reload.
4. Run **MRW: Manage Lean Lesson Packs…** anytime to enable, disable, or remove
   registrations (existing working copies stay resumable even after a pack
   registration is disabled or removed).

## Manifest (`pack.json`)

Place `pack.json` at the pack root. API 1 accepts exactly these fields:

```json
{
  "apiVersion": 1,
  "packId": "external.identity-proof",
  "contentVersion": "1.0.0",
  "title": "External identity proof",
  "testedToolchain": "leanprover/lean4:v4.33.0",
  "projectFiles": ["lean-toolchain", "lakefile.toml", "Example.lean"],
  "notesTemplate": "Notes.md",
  "lessons": [{
    "id": "identity",
    "title": "A supplied proof",
    "order": 1,
    "explanation": "lesson.md",
    "examples": "Example.lean",
    "exercises": [],
    "solutions": [],
    "mistakes": [],
    "bookSections": [{
      "title": "Propositions and Proofs",
      "url": "https://lean-lang.org/theorem_proving_in_lean4/Propositions-and-Proofs/"
    }]
  }]
}
```

### Validation rules and size limits

| Field or resource | Constraint |
| --- | --- |
| `packId` | Stable ID independent of install path and content version; starts with lowercase letter, `[a-z0-9.-]`, max 80 chars |
| Lesson `id` / `order` | Letters, digits, and hyphens (max 80 chars); unique IDs and unique positive integer orders per pack |
| `contentVersion` / `title` | Nonempty strings: max 80 chars (`contentVersion`), max 200 chars (`title`) |
| Counts | 1–32 lessons, up to 32 `projectFiles`, up to 16 entries per `exercises`/`solutions`/`mistakes`/`bookSections` list (each exercise/solution/mistake has exact keys `title`, `file`) |
| Paths | Relative forward-slash paths only; absolute paths, `.`, `..`, backslashes, symlinks, and redirected paths are rejected. Lessons use `.md`, Lean files `.lean`, plus `lean-toolchain` and `lakefile.toml` in `projectFiles` |
| `testedToolchain` | Must exactly match trimmed `lean-toolchain` (`leanprover/lean4:vX.Y.Z` or `vX.Y.Z-rcN`) |
| `bookSections` URLs | HTTPS without credentials (shell commands, JS hooks, and VS Code command URIs are unsupported) |
| File and pack sizes | Regular UTF-8 files: max **64 KiB** manifest, **1 MiB** per file, **4 MiB** total declared content |

Pack validation checks structure and local paths only—not mathematics or Lean
project safety. Register only trusted content, because native Lean/Lake
executes user code during normal editing and builds.

## Authoring and working-copy updates

- Provide complete Markdown prose, explicit hypotheses, a pinned Lean project,
  compiled examples/solutions, and a notes template, declaring every required
  file. Keep unfinished exercises and deliberately failing examples outside the
  project's default passing `lake build` target and expose them through their
  explicit manifest lists.
- On first open, MRW copies declared files to `<parent>/Lean Study/<packId>/`
  alongside a manifest snapshot, a `.study-copy.json` ownership marker, and
  `.originals` seed text for explicit example resets. Pack/lesson IDs stay
  separate from local paths and selections, with no inferred completion state.
- Later pack updates never overwrite a working copy's manifest, edits, or
  notes—Resume keeps using the retained manifest, reports mismatches if a newly
  added lesson is absent from an older copy, and never runs automatic merges.
  Publish a new `packId` for genuinely separate content. Removing a pack
  registration never deletes existing working copies.

Implementation references: bundled pack in `vscode/media/lean-study/`, host
integration in `vscode/src/leanStudy.js`, and manifest loader in
`vscode/src/lessonPacks.js`. For source acquisition plugins, see
[Source plugins](SOURCE_PLUGINS.md).
