# Selector Kernel Workflow (Rust `ask-kernel`)

MRW integrates with an external Rust `ask-kernel` executable from
[artemov-selector-kernel](https://github.com/flengyel/artemov-selector-kernel)
to construct, literally replay, inspect, and animate concrete Hilbert modus
ponens proofs directly from VS Code without Python or shell mediation.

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
  - Stepwise animated SVG proof-construction playback (Play/Pause, Forward/Back,
    Start/End, speed control, step scrubber, milestone jumps, common-antecedent
    and inference highlighting, path-specific reversible intermediate-vertex
    hiding with ordered and repeated premises preserved on expansion, and
    `prefers-reduced-motion` support). Peano Arithmetic terms, formulas, and
    Hilbert proof judgments ($\vdash_{\mathrm{PA}} A$,
    $\vdash_{\mathrm{PA}}^{\mathrm{sent}} A$, bounded contexts, and
    substitutions) are typeset locally via bundled KaTeX MathML alongside
    inference-rule displays and a collapsible exact kernel term view. The
    banner clearly separates **live checks**, **saved verification records
    (offline)**, and **imported traces (offline)**.
  - Completely offline playback of saved `.mrw-selector.json` receipts and raw
    `ask.apply-flat-trace` v1 JSON traces when `ask-kernel` is not configured.
    Opening from an editor title action honors the supplied file URI over any
    other active editor and rejects unsupported resource schemes without
    choosing another file.
- **Open mathematical work (distinct from this workflow):**
  - Uniform Peano Arithmetic (PA) verification of selector composition remains
    open in the proof-theory repository.
  - Every `ask-kernel` verification receipt carries
    `verification.scope = "concrete_instance_only"`. Concrete instance replay
    never establishes the uniform PA theorem and never creates a Justification
    Logic `PremiseAdmission` or alters Lean `J_0` derivation checking.

## Configuration

No configuration is needed for offline trace or receipt playback, or when
`ask-kernel` is already installed on your `PATH` (for example via
`cargo install --path .` or in `~/.local/bin`).

When `mrw.selectorKernelExecutable` is empty and `ask-kernel` is not on `PATH`:

- Running **MRW: Check Selector Kernel Identity** or **MRW: Run Selector Kernel
  Application (Rust)…** opens a native file picker to locate your local
  `ask-kernel` binary, verifies its `ask.kernel-info` v1 identity, saves the
  path to `mrw.selectorKernelExecutable` automatically, and continues.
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

All commands are available from the Command Palette and under **MRW → Proofs**:

1. **MRW: Check Selector Kernel Identity** (`mrw.inspectSelectorKernel`)
   - Hashes the configured `ask-kernel` binary, runs `ask-kernel info --json`,
     validates `ask.kernel-info` v1, and displays the binary SHA-256, crate
     version, build profile, optional Git commit, and trace schema version.
2. **MRW: Run Selector Kernel Application (Rust)…** (`mrw.runSelectorApplication`)
   - Prompts for three local `.buss` files (`major`, `minor`, `goal`), hashes
     them before and after execution, runs `ask-kernel apply-flat --trace-json`
     inside a cancellable progress notification, and opens the animated
     playback panel.
   - Exit code `0` opens the accepted construction; exit codes `1`, `3`, `4`,
     and `5` open the partial trace up to the rejection point; exit code `2`
     reports CLI or I/O usage diagnostics without producing a receipt.
   - Use **Save Receipt…** in the playback toolbar to save an immutable
     `.mrw-selector.json` receipt (refuses to overwrite existing files).
3. **MRW: Open Saved Selector Trace / Record…** (`mrw.openSelectorTrace`)
   - Opens any saved `.mrw-selector.json` verification record or imported
     `ask.apply-flat-trace` v1 JSON trace completely offline with zero
     `ask-kernel` execution.

### Playback controls and reversible vertex hiding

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
- **Inert rendering and historical provenance:** The playback webview uses a
  strict nonce Content Security Policy (`default-src 'none'`, `base-uri 'none'`,
  `form-action 'none'`) and inserts all formulas, rules, details, and digests
  strictly via `textContent`. Offline playback labels recorded verdicts as
  historical and notes that a local SHA-256 digest verifies byte integrity but
  cannot authenticate external authorship.
- **Atomic no-overwrite receipts:** Receipts are staged in a private `0600`
  same-directory file, synced with `fsync`, published atomically with
  no-replace `link(2)` (rejecting pre-existing files, concurrent races, and
  symlinks), followed by parent-directory `fsync` and safe staging cleanup. A
  mid-write failure leaves the destination free for retry; a post-link cleanup
  error preserves the published destination intact.

See also [Integration boundaries](INTEGRATION_BOUNDARIES.md),
[Proof graph workflow](PROOF_GRAPH_WORKFLOW.md), and
[Justification logic experiment](JUSTIFICATION_LOGIC_EXPERIMENT.md).
