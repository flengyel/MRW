# TikZ and Xy-pic diagrams in notes and annotations

Render fenced `tikz` and `xymatrix` code blocks into SVG diagrams inside
ordinary Markdown notes and saved-source reader annotations. Diagrams compile
only when you click **Render diagram**; opening, saving, refreshing, and
switching themes never invoke TeX.

The Stacks Project reader also displays supported `\xymatrix` diagrams directly
from retained proofs (see
[Stacks Project diagrams](STACKS_WORKFLOW.md#stacks-project)).

## Render a Markdown note

1. Open a `.md` or `.markdown` file with **MRW: Open Document…** and view its
   Markdown preview.
2. Add a fenced `tikz` or `xymatrix` block (or locate an existing one):

   ````markdown
   ```tikz
   \begin{tikzcd}
   A \arrow[r,"f"] \arrow[d,"g"'] & B \arrow[d,"h"] \\
   C \arrow[r,"k"'] & D
   \end{tikzcd}
   ```
   ````

   ````markdown
   ```xymatrix
   \xymatrix{
   A \ar[r]^f \ar[d]_g & B \ar[d]^h \\
   C \ar[r]_k & D
   }
   ```
   ````

3. Click **Render diagram** beneath the block. The rendered SVG appears above
   the action; expand **TikZ source** or **Xy-pic source** to inspect the code.
4. After editing diagram code, click **Render diagram** (or **Render diagram
   again**) to recompile.

MRW verifies that the note and block still match the preview before compiling;
if the note changed, use the refreshed preview. Light and dark views adapt to
your VS Code theme and are cached in extension workspace storage by fence
language and exact code. Failed renders leave both your Markdown file and prior
cached views intact.

## Convert Xy-pic to TikZ

Select an `\xymatrix` expression or fenced `xymatrix` block in an editor and
run **MRW: Copy Xy-pic Selection as TikZ**, or expand **TikZ code** beside a
supported matrix in the Stacks reader. Paste the generated `tikzcd` environment
into a TeX file loading `tikz-cd` or into an MRW `tikz` fence; conversion reads
only the selected text and leaves the source untouched.

- **Supported syntax:** Relative directions (`drr`, `[1,2]`), common arrow tips
  and line styles, bends (`@/^1pc/`), dimensional shifts, matrix spacing,
  compass curves (`@(ur,ul)`), empty-target self-loops (`[]`), explicitly empty
  matrix cells, label sides and fractional positions (`^(.3){f}`), and basic
  two-cells (`\rtwocell^F_G{t}`) converted into two curved arrows joined by a
  double arrow.
- **Quiver curve package:** Bends and two-cells use Quiver's cubic curve style.
  MRW bundles and loads Quiver automatically; for standalone TeX documents, add
  `\usepackage{quiver}` to your preamble.
- **Unsupported constructs:** Named targets, custom decorations, and two-cell
  orientation/placement switches produce an error (keep those as exact Xy-pic).
  The destination document supplies any custom macros used in objects or labels.

References: [Xy-pic guide](https://ctan.org/pkg/xypic) ·
[TikZ-cd manual](https://tikz.dev/tikz-cd/diagram-options).

## Write, save, and render in annotations

Saved-source annotations support the same `tikz` and `xymatrix` fences:

1. Open a saved source and choose **Add a note** beside a passage (add
   attribution under optional details when known).
2. Enter your diagram fence and choose **Save** (unsaved edits are not rendered
   until saved).
3. Expand **Reader notes (N)** and click **Render diagram** beneath the saved
   block.
4. Inspect the rendered SVG beside **Exact TikZ code** or **Exact Xy-pic
   code**, and use **Render diagram again** to regenerate if needed.

### Supported environments and packages

- **`tikz` fences:** Use `tikzpicture` for general drawings or `tikzcd` for
  commutative diagrams. MRW loads TikZ, `tikz-cd`, and the bundled attributed
  Quiver `1.7.0` package.
- **`xymatrix` fences:** Use `\xymatrix{...}` notation. MRW loads
  `\usepackage[all]{xy}` from the host TeX installation.
- **Document wrapper:** Both formats load `standalone`, `amsmath`, and
  `amssymb`. Bare environments can omit `\begin{document}` / `\end{document}`;
  explicit document bodies may include preamble commands for installed
  packages, while MRW supplies the document class. Always close the code fence
  and produce one PDF page per block (split multipage output into separate
  fences).
- **Obsidian notes:** Obsidian's TikZJax plugin uses the same `tikz` fences for
  its own preview. In VS Code, balanced note-local macros in front matter apply
  to equations, while diagram blocks supply their own preamble for installed
  packages.

## Appearance and color

Ordinary-note diagrams follow your VS Code light or dark theme automatically.
Saved-source annotations also provide **Diagram appearance → Theme / Paper /
Dark**:

- **Theme (default):** Follows VS Code light, dark, and high-contrast themes.
- **Paper:** Displays the retained SVG on a white background.
- **Dark:** Adapts black and white strokes for a dark background while
  preserving explicit colors.

Changing appearance never rewrites source text or retained SVGs and never
triggers compilation. Explicit TikZ colors such as `\draw[red,thick]` and
`\node[blue]` stay unchanged (try **Paper** if a palette has low contrast).

## Rendering host and bounds

Rendering requires a Linux or WSL2 workspace host with trusted system tools
under `/usr`: **pdfLaTeX**, **Poppler** (`pdftocairo` and `pdfinfo`),
**bubblewrap** (`bwrap`), and the required TeX packages (on Debian, install
`texlive-pictures` for `xypic`).

### Sandbox isolation

Only an explicit render action starts the compiler. Each job runs inside a
`bubblewrap` sandbox exposing only system runtime/TeX files and a private
temporary directory:

- No workspace, home, or vault files are mounted.
- Networking is isolated and environment credentials are omitted.
- Shell escape (`-shell-escape`) and first-line TeX engine selection are
  disabled; LuaLaTeX is not used.
- Sandbox creation failure returns an error and never falls back to an
  unrestricted compile.

### Resource and storage limits

| Resource | Limit |
| --- | --- |
| Compilation deadline | 20 seconds total (timeouts terminate the entire process group) |
| PDF output | Single page only (multipage output fails cleanly) |
| SVG profile | Restricted self-contained SVG (no scripts, external images, remote fonts, or links) |
| Ordinary-note diagram block | 16 KiB |
| Whole saved-source annotation | 16 KiB |
| Single retained SVG | 2 MiB |
| Cached diagram targets per outline | 128 |
| Base retained SVGs per reader response | 8 MiB |

Oversized or unsupported input displays an error while preserving your exact
source code.

## Retention and failures

- **Ordinary notes:** Cached SVGs are derived workspace data; copying a
  Markdown file does not copy cached images, and reopening reuses matching
  cached SVGs without invoking TeX.
- **Saved-source annotations:** A separate `diagram-renders.json` index tracks
  annotation ID, exact code digest, render timestamp, SVG digest, renderer
  identity (distinguishing TikZ from Xy-pic), and compiler/converter
  fingerprints alongside immutable SVG blobs. Reopening validates retained SVGs
  offline without the original file, network, or TeX tools (note that recorded
  fingerprints do not fully reproduce the host package environment). Restoring
  earlier code can reuse its prior valid SVG.
- **Failures and storage moves:** Failed rerenders preserve the last valid SVG.
  Uncertain private-store writes block further private writes until host reload
  (preserve unsaved text first). Supported saved-work moves include annotation
  diagram indexes and SVGs, while ordinary-note caches stay separate in
  workspace storage and Windows-backed private stores remain unqualified.

Diagram rendering is visual typesetting only—it does not verify commutativity,
proof validity, or logical dependencies, and never alters source or annotation
attribution.
