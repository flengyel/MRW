# Artemov Selector Kernel workflow (Rust `ask-kernel`)

MRW integrates with an external Rust `ask-kernel` executable from
[artemov-selector-kernel](https://github.com/flengyel/artemov-selector-kernel)
to construct, replay, inspect, and animate concrete Hilbert modus ponens proofs
directly from VS Code—without Python or shell mediation.

## Purpose and mathematical scope

In Justification Logic, the application operation combines a reason for an
implication with a reason for its antecedent:

$$
t : (A \to B),\quad u : A \quad \Longrightarrow \quad (t \cdot u) : B
$$

The Rust `ask-kernel` binary implements concrete Hilbert proof application
(`apply-flat`) over `.buss` proof files, replays the merged proof from scratch
against the supplied goal formula, and emits a bounded, versioned JSON trace
(`ask.apply-flat-trace` v1).

### Implemented capabilities vs. open goals

- **Implemented in MRW:**
  - **Direct Rust execution:** Invokes `ask-kernel info --json` and
    `ask-kernel apply-flat --trace-json MAJOR.buss MINOR.buss GOAL.buss`
    through `child_process.spawn` with `shell: false` (no Python, no shell).
  - **Shared strict validation:** Validates `ask.kernel-info` v1 and
    `ask.apply-flat-trace` v1 identically on live execution and offline viewing,
    enforcing strict UTF-8, SHA-256 verification of the executable, all three
    `.buss` inputs before and after execution, inline `buss_hex` output bytes,
    and structural consistency across exit codes, kernel descriptors, named
    endpoints, ordered premises, sentence closure, line counts, goal/result
    conclusions, and terminal replay and verdict steps (while preserving genuine
    partial rejections).
  - **Immutable local verification records:** Saves `mrw.selector-kernel-receipt`
    v1 files (`.mrw-selector.json`) embedding exact captured UTF-8 stdout bytes
    (`raw_trace_utf8`, up to 4 MiB) for offline digest verification, while
    keeping consistent legacy v1 records readable with an explicit
    unverifiable-digest notice. Publication uses same-directory `0600` staging,
    `fsync`, atomic no-overwrite `link(2)`, parent-directory `fsync`, and safe
    cleanup.
  - **Three synchronized animated playback views:**
    - **Proof Net** (default, shortcut `1`): Top-to-bottom Girard-style geometric
      view of the checked Hilbert derivation (explicitly labeled as a geometric
      view, not a linear-logic MLL translation) with curved axiom links,
      explicit fan-out contraction nodes for shared premises, clickable syntax
      capsules, and an animated common-antecedent cut/detachment arch.
    - **Gentzen Tree** (shortcut `2`): Paper-style depth-bounded horizontal
      inference bars typeset offline in bundled KaTeX MathML, folding deeper
      sub-derivations into labeled dotted sub-proofs ($\mathcal{D}_1,
      \mathcal{D}_2, \dots$) with selectable **vertical dots (`⋮`)** or
      **dotted cones (`△`)**, selectable **Drill in (breadcrumbs)** or **Expand
      inline** click behavior, and automatic scale-to-fit.
    - **Hilbert Graph** (shortcut `3`): Full left-to-right derivation DAG with
      path-specific reversible intermediate-vertex hiding that preserves ordered
      and repeated premises on expansion.
  - **Bundled offline and live examples:** Ships a 31-line PA modus ponens
    offline example under **MRW → Examples…** and **MRW: Play Artemov Proof…**,
    plus three one-click `.buss` live samples inside **MRW: Run Artemov Selector
    Kernel (Modus Ponens)…**.
- **Open mathematical work (distinct from this workflow):**
  - Uniform Peano Arithmetic (PA) verification of selector composition remains
    open in the proof-theory repository.
  - Every verification record carries `verification.scope = "concrete_instance_only"`.
    Concrete replay never establishes the uniform PA theorem, never creates a
    Justification Logic `PremiseAdmission`, and does not alter Lean `J_0`
    derivation checking.

## Quick start (no configuration needed)

Offline playback works immediately without installing Rust or configuring
`ask-kernel`:

1. Open the MRW sidebar and choose **Examples… → Artemov selector proof (PA
   modus ponens)** (or press **F1** and run **MRW: Play Artemov Proof…**).
2. Press **Play** (`Space`) or click milestone chips (**Major proof**, **Minor
   proof**, **Common antecedent**, **New inferences**, **Literal replay**,
   **Verdict**) to watch the derivation unfold.
3. Switch between **Proof Net** (`1`), **Gentzen Tree** (`2`), and **Hilbert
   Graph** (`3`), and press `C` to toggle **Logical core** vs. **Full proof**.

## Configuration for live Rust runs

No configuration is needed if `ask-kernel` is on your `PATH` (for example, in
`~/.local/bin` or via `cargo install --path .`). Relative `PATH` entries such
as `.` are skipped so workspace files are never executed implicitly.

When `mrw.selectorKernelExecutable` is empty and `ask-kernel` is not on `PATH`:

1. Run **MRW: Check Artemov Selector Kernel (Rust)** or **MRW: Run Artemov
   Selector Kernel (Modus Ponens)…**.
2. Select your compiled `ask-kernel` executable in the file picker (if you
   accidentally pick a `.json` or `.buss` file, MRW rejects it with guidance).
3. MRW verifies `ask.kernel-info` v1, saves the verified path to
   `mrw.selectorKernelExecutable`, and continues.

You can also set `mrw.selectorKernelExecutable` directly in VS Code User or
Remote settings (one executable path, without shell arguments):

```json
{
  "mrw.selectorKernelExecutable": "/path/to/artemov-selector-kernel/target/release/ask-kernel"
}
```

MRW never invokes `ask-kernel` during activation, document opening, workspace
reload, or offline playback.

## Commands

All commands are available from the Command Palette (**F1**), under **MRW →
Proofs**, and from **Tools and setup → Companions and setup status → Artemov
Selector Kernel (Rust)**:

| Command | Command ID | What it does |
| --- | --- | --- |
| **MRW: Play Artemov Proof…** | `mrw.openSelectorTrace` | Lists saved `.mrw-selector.json` verification records (recent records, `selector-proofs/`, and workspace root), the bundled PA modus ponens example, and a file picker for any `ask.apply-flat-trace` v1 JSON file. Runs completely offline. When invoked from an editor title button, honors that editor's file URI and rejects unsupported URI schemes. |
| **MRW: Play Artemov Proof Example (PA Modus Ponens)** | `mrw.openSelectorExample` | Opens the bundled 31-line PA modus ponens derivation offline in one click (also listed under **Examples…**). |
| **MRW: Run Artemov Selector Kernel (Modus Ponens)…** | `mrw.runSelectorApplication` | Offers three bundled live `.buss` samples (`0 = 0` accepted, `1 = 1` accepted, and `1 = 1` vs. `0 = 0` antecedent mismatch) or lets you pick any three local `.buss` files (`major`, `minor`, `goal`), remembering your last `.buss` folder. Exit `0` opens the accepted proof; exits `1`, `3`, `4`, and `5` open the partial trace up to rejection; exit `2` reports CLI/I/O diagnostics. Use **Save Verification Record…** to write an immutable `.mrw-selector.json` file. |
| **MRW: Check Artemov Selector Kernel (Rust)** | `mrw.inspectSelectorKernel` | Hashes `ask-kernel`, runs `ask-kernel info --json`, validates `ask.kernel-info` v1, and opens a report with the binary SHA-256, crate version, build profile, optional Git commit, and schema version. |

## Playback controls and views

- **Views:** Switch between **Proof Net** (`1`, default), **Gentzen Tree**
  (`2`), and **Hilbert Graph** (`3`). Use `+`, `−`, and **Fit** to scale any
  view, and press `C` (or click **Logical core / Full proof**) to fold or unfold
  syntactic well-formedness subtrees.
- **Gentzen Tree options:** In the Gentzen subbar (visible from Step 1), choose
  between **Dotted: ⋮ 𝒟ᵢ** (vertical dots) and **Dotted: △ 𝒟ᵢ cone** (Buss /
  Girard cones), and choose whether clicking a dotted sub-derivation **drills
  in** with breadcrumbs or **expands inline** (with automatic scale-to-fit and
  per-branch `↩` refold).
- **Transport:** `⏮ Start` (`Home`), `◀ Back` (`←`), `▶ Play / ⏸ Pause`
  (`Space`), `Forward ▶` (`→`), `End ⏭` (`End`), speed (`0.5×`, `1×`, `2×`),
  step scrubber (`1..N`), and milestone jump buttons.
- **Mathematical notation:** Peano Arithmetic terms, formulas, contexts, and
  Hilbert proof judgments ($\vdash_{\mathrm{PA}} A$,
  $\vdash_{\mathrm{PA}}^{\mathrm{sent}} A$, bounded contexts, and
  substitutions) render offline via bundled KaTeX MathML alongside a collapsible
  **Exact kernel term** disclosure.
- **Reversible vertex hiding (Hilbert Graph):** Select any non-pinned
  intermediate line and choose **Hide intermediate vertex** to project
  derivations through it while attributing omitted vertices per directed path
  (`via` lists only intermediates on paths from that visible premise to the
  target) and preserving all ordered and repeated premises. Use **Expand
  original steps** or **Restore all hidden** to recover the full graph. Premise
  leaves, current goal leaves, the active step, and matched common-antecedent
  endpoints stay pinned.

## Security, bounds, and integrity limits

- **Direct execution:** `spawn(executable, argv, { shell: false, stdio: ['ignore', 'pipe', 'pipe'] })`.
- **Resource bounds:** 8 MiB per `.buss` input and per JSON trace or record,
  4 MiB for embedded `raw_trace_utf8` stdout in new verification records, 64 MiB
  for the `ask-kernel` executable, 64 KiB for `stderr`, 4,096 proof lines,
  8,192 trace steps, and 65,536 bytes per formatted formula.
- **Inert rendering and provenance clarity:** The playback webview enforces a
  strict nonce Content Security Policy (`default-src 'none'`, `base-uri 'none'`,
  `form-action 'none'`) and inserts all untrusted text via `textContent` or
  strict offline KaTeX MathML (`trust: false`, `strict: 'error'`). The banner
  clearly distinguishes **Live check**, **Saved verification record (offline —
  kernel not run)**, and **Imported trace (offline — kernel not run)**, and
  notes that a local SHA-256 digest verifies byte integrity but cannot
  authenticate external authorship.
- **Atomic no-overwrite publication:** Verification records are staged in a
  private `0600` same-directory file, synced with `fsync`, published atomically
  via no-replace `link(2)` (rejecting pre-existing files, concurrent races, and
  symlinks), followed by parent-directory `fsync` and safe staging cleanup. A
  mid-write failure leaves the destination free for retry; a post-link cleanup
  error preserves the published destination intact.

## See also

- [Integration boundaries](INTEGRATION_BOUNDARIES.md)
- [Proof graph workflow](PROOF_GRAPH_WORKFLOW.md)
- [Justification Logic specification](JUSTIFICATION_LOGIC_EXPERIMENT.md)
