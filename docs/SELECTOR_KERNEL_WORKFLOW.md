# Selector Kernel Workflow (Rust `ask-kernel`)

## Start with the offline tutorial

Run **MRW: Open Artemov Selector Theory Tutorial** (`mrw.openSelectorTutorial`)
or choose **Examples… → Artemov selector theory**. The
[lesson](../vscode/media/selector-proofs.md) builds a selector and its
verifier on paper and works through the verified infinite Beal pilot family.
Choose **Examples… → PA modus ponens** to inspect the recording used in the
lesson. Both commands work without a Rust installation.
The tutorial is also available under **Proofs** and in the selector kernel
setup menu. Opening it starts no proof check.

## Concrete applications

MRW invokes the Rust `ask-kernel` executable from the
[Artemov Selector Proof Kernel](https://github.com/flengyel/artemov-selector-kernel)
directly from VS Code. It constructs, replays and displays concrete Hilbert
modus ponens proofs without Python or shell mediation.

## Purpose and mathematical scope

In Justification Logic, the application operation combines a reason for an
implication with a reason for its antecedent:

$$
t : (A \to B),\quad u : A \quad \Longrightarrow \quad (t \cdot u) : B
$$

The Rust `ask-kernel` binary implements concrete Hilbert proof application
(`apply-flat`) over `.buss` proof files, replaying the merged proof against
the supplied goal formula and emitting a bounded, versioned JSON trace and
verification receipt.

### Implemented capabilities vs. open goals

- **Implemented in MRW:**
  - Direct Rust execution of `ask-kernel info --json` and
    `ask-kernel apply-flat --trace-json MAJOR.buss MINOR.buss GOAL.buss`
    through `child_process.spawn` with `shell: false` (no Python, no shell).
  - Strict validation of `ask.kernel-info` v1 and `ask.apply-flat-trace` v1
    (shared across live ingestion and offline viewing), enforcing strict UTF-8,
    SHA-256 verification of the executable, all three `.buss` inputs before and
    after execution, inline `buss_hex` output bytes, and structural agreement
    across exit codes, kernel descriptors, named endpoints, ordered premises,
    sentence closure, line counts, goal/result conclusions, and terminal replay
    and verdict steps while preserving genuine partial rejections.
  - Immutable local verification receipts (`mrw.selector-kernel-receipt` v1),
    embedding the exact captured UTF-8 stdout bytes (`raw_trace_utf8`, up to
    4 MiB) for offline digest and display verification while keeping consistent
    legacy v1 receipts readable with an explicit unverifiable-digest notice.
    Receipts are published via same-directory `0600` staging, `fsync`, atomic
    no-overwrite `link(2)`, parent-directory `fsync`, and safe cleanup.
  - Stepwise animated proof-construction playback with three synchronized views:
    **Proof Net** (default: top-to-bottom Girard-style geometric view with axiom
    links, fan-out contraction nodes, and an animated common-antecedent
    cut/detachment arch, explicitly labeled as a geometric view of the checked
    Hilbert derivation, not an MLL translation), **Gentzen Tree** (paper-style
    depth-bounded horizontal inference bars typeset in bundled KaTeX MathML,
    folding deeper sub-derivations into labeled dotted sub-proofs $\mathcal{D}_1,
    \mathcal{D}_2, \dots$ with user-selectable **vertical dots (`⋮`)** or
    **dotted cone (`△`)** style and **Drill in (breadcrumbs)** or **Expand
    inline** click behavior), and **Hilbert Graph** (the full left-to-right DAG
    with path-specific reversible intermediate-vertex hiding preserving ordered
    and repeated premises on expansion). Supports Play/Pause, Forward/Back,
    Start/End, speed control, step scrubber, milestone jumps, Logical core /
    Full proof folding, and `prefers-reduced-motion`. Peano Arithmetic terms,
    formulas, and Hilbert proof judgments ($\vdash_{\mathrm{PA}} A$,
    $\vdash_{\mathrm{PA}}^{\mathrm{sent}} A$, bounded contexts, and
    substitutions) are typeset locally via bundled KaTeX MathML alongside a
    collapsible exact kernel term view. The banner clearly separates **live
    checks**, **saved verification records (offline)**, and **imported traces
    (offline)**.
  - Bundled 31-line PA modus ponens example directly under **MRW → Examples…**
    and **MRW: Play Artemov Proof…**, plus a workspace QuickPick listing saved
    `.mrw-selector.json` verification records from `selector-proofs/` and the
    workspace root. Completely offline playback works when `ask-kernel` is not
    configured. Opening from an editor title action honors the supplied file URI
    over any other active editor and rejects unsupported resource schemes
    without choosing another file.
- **External kernel verification and open mathematical work (distinct from this workflow):**
  - Uniform Peano Arithmetic (PA) selector verification and registration
    (such as the infinite Beal pilot family described in §7 of the
    [tutorial](../vscode/media/selector-proofs.md#7-a-verified-infinite-family--the-beal-pilot))
    are executed in the external Artemov Selector Proof Kernel, not inside MRW.
  - Uniform PA verification of general selector composition (`apply-flat`),
    arbitrary numeral payloads and the mod-336 enumerator remain open in the
    proof-theory repository.
  - Every MRW `ask-kernel` verification receipt carries
    `verification.scope = "concrete_instance_only"`. Concrete instance replay
    never establishes a uniform PA theorem and never creates a Justification
    Logic `PremiseAdmission` or alters Lean `J_0` derivation checking.

## Configuration

No configuration is needed for offline trace or receipt playback, or when
`ask-kernel` is already installed on your `PATH` (for example via
`cargo install --path .` or in `~/.local/bin`).

When `mrw.selectorKernelExecutable` is empty and `ask-kernel` is not on `PATH`:

- Running **MRW: Check Artemov Selector Kernel (Rust)** or **MRW: Run Artemov
  Selector Kernel (Modus Ponens)…** opens a native file picker to locate your
  local `ask-kernel` binary, rejects accidental `.json` or `.buss` selections
  with guidance, verifies its `ask.kernel-info` v1 identity, saves the path to
  `mrw.selectorKernelExecutable` automatically, and continues.
- Relative `PATH` entries (such as `.`) are skipped so workspace files are
  never run implicitly.
- You can also set `mrw.selectorKernelExecutable` explicitly in VS Code User
  or Remote settings (one executable path, without shell arguments):

```json
{
  "mrw.selectorKernelExecutable": "/path/to/artemov-selector-kernel/target/release/ask-kernel"
}
```

MRW never invokes `ask-kernel` during activation, document opening, workspace
reload, or offline trace playback.

## Commands and usage

All commands are available from the Command Palette, under **MRW → Proofs**,
and from **Tools and setup → Companions and setup status → Artemov Selector
Kernel (Rust)**:

1. **MRW: Play Artemov Proof…** (`mrw.openSelectorTrace`)
   - Lists saved `.mrw-selector.json` verification records in the workspace
     (`selector-proofs/` and workspace root), the bundled 31-line PA modus
     ponens example, and a file browser for any other `ask.apply-flat-trace` v1
     JSON trace — completely offline with zero `ask-kernel` execution.
2. **MRW: Play Artemov Proof Example (PA Modus Ponens)** (`mrw.openSelectorExample`)
   - Also available directly under **MRW → Examples…**; opens the bundled
     31-line PA modus ponens derivation offline in one click.
3. **MRW: Run Artemov Selector Kernel (Modus Ponens)…** (`mrw.runSelectorApplication`)
   - Offers one-click bundled PA proof samples (`0 = 0` accepted, `1 = 1`
     accepted, and `1 = 1` vs `0 = 0` antecedent mismatch) or lets you pick any
     three local `.buss` files (`major`, `minor`, `goal`), remembering your
     last-used `.buss` folder.
   - Hashes the inputs before and after execution, runs `ask-kernel apply-flat
     --trace-json` inside a cancellable progress notification, and opens the
     animated playback panel.
   - Exit code `0` opens the accepted construction; exit codes `1`, `3`, `4`,
     and `5` open the partial trace up to the rejection point; exit code `2`
     reports CLI or I/O usage diagnostics without producing a verification
     record.
   - Use **Save Verification Record…** in the playback toolbar to save an
     immutable `.mrw-selector.json` verification record (refuses to overwrite
     existing files; recently saved records appear directly in **MRW: Play
     Artemov Proof…**).
4. **MRW: Check Artemov Selector Kernel (Rust)** (`mrw.inspectSelectorKernel`)
   - Hashes the configured `ask-kernel` binary, runs `ask-kernel info --json`,
     validates `ask.kernel-info` v1, and displays the binary SHA-256, crate
     version, build profile, optional Git commit, and trace schema version.

### Playback views, controls, and reversible vertex hiding

- **Views:** Switch between **Proof Net** (`1`, default), **Gentzen Tree**
  (`2`), and **Hilbert Graph** (`3`); use `+`, `−`, and `Fit` to scale any view
  (including compact scaling on wide Gentzen trees), and press `C` (or click
  **Logical core / Full proof**) to fold or unfold syntactic well-formedness
  subtrees.
- **Transport:** `⏮ Start` (`Home`), `◀ Back` (`←`), `▶ Play / ⏸ Pause`
  (`Space`), `Forward ▶` (`→`), `End ⏭` (`End`), speed (`0.5×`, `1×`, `2×`),
  and step scrubber (`1..N`).
- **Milestones:** Jump directly to *Inputs*, *Major proof*, *Minor proof*,
  *Common antecedent*, *New inferences*, *Literal replay*, or *Verdict*.
- **Reversible vertex hiding:** Select any non-pinned intermediate proof line
  and choose **Hide intermediate vertex** to project derivations through it
  while attributing omitted vertices strictly per directed path (`via` lists
  only intermediates on paths from that specific visible premise to the target)
  and retaining all original ordered and repeated premises. Use **Expand
  original steps** on a downstream vertex or **Restore all hidden** to recover
  the complete original graph. Premise leaves, current goal leaves, the active
  step, and matched common-antecedent endpoints stay pinned.

## Security and resource bounds

- **Direct execution:** `spawn(executable, argv, { shell: false, stdio: ['ignore', 'pipe', 'pipe'] })`.
- **Size limits:** 8 MiB per `.buss` input and per JSON trace/receipt, 4 MiB
  for embedded `raw_trace_utf8` stdout in new receipts, 64 MiB for the
  `ask-kernel` executable, 64 KiB for `stderr`, 4,096 proof lines, 8,192 trace
  steps, and 65,536 bytes per formatted formula.
- **Inert rendering and offline provenance:** The playback webview uses a
  strict nonce Content Security Policy (`default-src 'none'`, `base-uri 'none'`,
  `form-action 'none'`) and inserts all formulas, rules, details, and digests
  strictly via `textContent` or offline KaTeX MathML (`trust: false`,
  `strict: 'error'`). Offline playback labels verdicts as recorded (kernel not
  run) and notes that a local SHA-256 digest verifies byte integrity but cannot
  authenticate external authorship.
- **Atomic no-overwrite receipts:** Receipts are staged in a private `0600`
  same-directory file, synced with `fsync`, published atomically with
  no-replace `link(2)` (rejecting pre-existing files, concurrent races, and
  symlinks), followed by parent-directory `fsync` and safe staging cleanup. A
  mid-write failure leaves the destination free for retry; a post-link cleanup
  error preserves the published destination intact.

See also [Integration boundaries](INTEGRATION_BOUNDARIES.md),
[Proof graph workflow](PROOF_GRAPH_WORKFLOW.md), and
[Justification logic experiment](JUSTIFICATION_LOGIC_EXPERIMENT.md).
