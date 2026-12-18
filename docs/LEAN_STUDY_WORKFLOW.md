# Study Lean 4

Open MRW's introductory Lean 4 unit from **Commands → Examples… → Lean 4
lessons**. The unit contains three linked lessons sharing editable Lean
examples and an ordinary Markdown note:

1. **Introduction and functions** — Explains formalization, defines terms,
   types, binders, and scope, and builds and evaluates a composite function.
2. **Implication as a function on proofs** — Constructs a proof term, then
   walks through the same argument using `intro`, `have`, and `exact`.
3. **Dependent application** — Introduces proposition families, universal
   instantiation, and substitution in the result type.

Start at the
[introduction](../vscode/media/lean-study/lessons/01-functions-and-proofs.md#introduction)
and [tutorial contents](../vscode/media/lean-study/lessons/01-functions-and-proofs.md#tutorial-contents).
The primary reference text is
[*Theorem Proving in Lean 4*](https://lean-lang.org/theorem_proving_in_lean4/)
by Jeremy Avigad, Leonardo de Moura, Soonho Kong, and Sebastian Ullrich, with
contributions from the Lean Community; the companion MRW lessons and examples
were prepared separately with Codex.

## Prerequisites and host setup

Install the optional **Lean 4** extension (`leanprover.lean4`) on your Linux
workspace host for elaboration, diagnostics, hovers, Go to Definition, and live
goals. Under Windows + WSL2, choose **Install in WSL: Debian** and install
Lean/`elan` inside Debian rather than on Windows (see the
[official Lean installation guide](https://lean-lang.org/install/)).

MRW delegates to the official extension's **Lean 4: InfoView: Display Goal**
command (`lean4.displayGoal`) and runs no separate Lean language server. The
bundled project pins `leanprover/lean4:v4.33.0` (core Lean only) without
altering your global `elan` default or other research projects. Opening MRW
starts no Lean build or toolchain download; if the pinned toolchain is not yet
installed, the official Lean extension handles installation when you open a
`.lean` file. Without the Lean extension, MRW still opens the prose lessons and
source files and offers the setup link.

## Files and live goals

1. Open `Study/Examples.lean` in the editor (code blocks inside the Markdown
   lessons are read-only illustrations; Lean checks `.lean` files as you edit).
2. Focus `Examples.lean`, press **Ctrl+Shift+P**, and run **Lean 4: InfoView:
   Display Goal** to display live messages and goals at the cursor.
3. Try each lesson interactively:
   - **Lesson 1:** Click `#eval compose ... 2` to see `14`, change `2` to `3`
     to observe `16`, then undo (no build command is needed). Adjacent `#check`
     lines show types; completed definitions have no open proof goal.
   - **Lesson 2:** Place the cursor before and after each tactic in
     `implication_comp_tactic` (before `exact hQR hQ`, the goal is `R` with
     `hQ : Q`; afterward the proof is complete).
   - **Lesson 3:** Hover over `h` and `a` in `specialize` to inspect their
     types, then check the following `#check` message.
4. Open the `Practice` links when you want to write terms yourself. Replace `_`
   with your expression (unfinished variations report a missing term;
   deliberate errors report a type mismatch). Use native Undo as needed, and
   compare against `Study/Solutions.lean`.

MRW opens the lesson preview and editable Lean code in ordinary VS Code tabs
while the Lean extension opens InfoView beside the code; switch tabs or resize
editor groups freely.

## Icons and controls

Hover over any toolbar or InfoView icon to see its command name:

| Icon or label | What it does |
| --- | --- |
| `∀` in the editor toolbar | Opens the official Lean command menu, including InfoView and setup. |
| **Pin** in InfoView | Keeps an extra goal view pinned at the current cursor location while you inspect elsewhere (unpin to close). |
| **Pause** / **Play** | Freezes or resumes live InfoView updates. |
| **Refresh** (while paused) | Updates the paused InfoView display once. |
| **Cog** beside the goal | Configures which hypotheses and goal details appear. |
| **MRW Document** (list icon) | Opens MRW's document navigation menu. |

**Lean Study Actions…** is MRW's menu for lessons, examples, notes, and
practice variations. The `∀` menu and InfoView controls belong to the official
Lean extension (see its
[status bar and InfoView manual](https://github.com/leanprover/vscode-lean4/blob/master/vscode-lean4/manual/manual.md#status-bar)).

## Your working copy

MRW creates your editable project at `<parent>/Lean Study/lean-foundations/`
without touching files inside the installed extension or requiring a new vault.
The parent directory comes from **MRW: Lean Study Parent** (`~/mrw-work` under
the default [MRW workspace setup](WORKSPACE_SETUP.md), independent of your
notes folder), falling back to **MRW: Notes Folder** or a folder picker.
Resuming a study always keeps its existing location even if you later change
those settings.

| File | Purpose |
| --- | --- |
| `lessons/01-functions-and-proofs.md` | Introduction, contents, functions, and composition |
| `lessons/02-implication.md` | Implication and tactic proofs |
| `lessons/03-dependent-application.md` | Dependent application |
| `Study/Examples.lean` | Complete editable examples A, B, and C |
| `Study/Solutions.lean` | Completed solutions to the three variations |
| `Notes.md` | Associated ordinary Markdown note |
| `Practice/*.lean` | Explicitly opened unfinished variations and deliberate errors |
| `lean-toolchain`, `lakefile.toml`, `Study.lean` | Core-only Lean project with a passing default build |

Native VS Code editors own Save, Undo, and draft recovery, and the project
stays usable without MRW or the lesson pack. MRW rejects occupied unrelated
folders and never silently overwrites existing working copies when the
extension or lesson pack updates (pack `1.1.4` supplies the current three
lessons for fresh copies while preserving earlier working copies intact).

## Actions, verification, and resumption

Open **Lean Study Actions…** from the examples editor toolbar, from **MRW
Document → Lean Study Actions…** in a lesson preview or working note, or from
the Command Palette:

- **Navigate within the unit:** Reopen your active lesson (**Read lesson**),
  working examples, InfoView, associated note, practice variations, solutions,
  deliberate errors, or external book links.
- **Return and resume:** Choose **Return to prior MRW document** (or run
  **MRW: Return from Lean Study**) to restore your originating MRW Markdown
  document and exact captured range (if external edits break the range pin, MRW
  reports that rather than guessing). Run **MRW: Resume Lean Study** to reopen
  your lesson and code location after closing tabs or restarting VS Code.
- **Reset examples:** Choose **Reset working examples in editor…** to restore
  the original examples after confirmation (cancelled if a concurrent edit
  occurs, undoable via native Undo, never auto-saved, and never resets
  `Notes.md`).

### Check the project with Lake

Run `lake build` inside `<parent>/Lean Study/lean-foundations/` to verify all
completed examples and solutions (`Practice/*.lean` files are excluded from the
default build and are expected to show unfinished goals or type mismatches when
opened individually). Illustrated goals in lesson prose are static text, not
cached compiler results, no checked badge survives an edit, and formal checking
remains distinct from judging agreement with an informal mathematical statement.

To reproduce the shipped-source verification from the MRW repository root
without modifying installed files, run:

```sh
python3 vscode/scripts/check-lean-lessons.py --output /tmp/mrw-lean-check
```

This script copies projects into temporary directories using the installed
pinned toolchain and records exact source hashes, compiler output, and exit
statuses. To author your own local lessons, see
[Declarative lesson packs](LEAN_LESSON_PACKS.md).
