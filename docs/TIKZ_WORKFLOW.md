# TikZ and Xy-pic diagrams in notes and annotations

MRW renders fenced TikZ and Xy-pic diagrams in ordinary Markdown notes and in
saved-source annotations. Choose **Render diagram** to typeset a block.
Opening, saving and refreshing display the source and any available rendering.

The Stacks Project reader also lays out supported Xy-pic diagrams directly
from the retained proof. [Example and supported syntax](STACKS_WORKFLOW.md#stacks-project)

## Render a Markdown note

1. Open a `.md` or `.markdown` file through **MRW: Open Document…**, then view
   its Markdown preview.
2. Add a fenced `tikz` or `xymatrix` block, or use one already present in
   the note.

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

3. Choose **Render diagram** below the block. The result appears above the
   action. Expand **TikZ source** or **Xy-pic source** to read the code.
4. After changing the code, render the block again. **Render diagram
   again** recompiles a rendered block.

The action checks that the note and block still match the preview before
compiling. If the note has changed, use the refreshed preview. Ordinary-note
light and dark views follow the VS Code theme. Extension workspace storage
caches them by fence language and code. A failed render leaves the Markdown
file and earlier cached views intact.

## Convert Xy-pic to TikZ

Select one `\xymatrix` expression or fenced `xymatrix` block in an editor and
run **MRW: Copy Xy-pic Selection as TikZ**. Paste the resulting `tikzcd`
environment into a TeX document that loads `tikz-cd` or into an MRW `tikz`
fence. In the Stacks reader, expand **TikZ code** beside a supported matrix to
copy the same editable environment. Conversion reads the selected text and
keeps the source unchanged.

The converter handles relative directions such as `drr` and `[1,2]`, common
arrow tips and line styles, bends, dimensional shifts and matrix
spacing. For curves, a compass pair such as `@(ur,ul)` sets the departure and
arrival directions. Use an empty target `[]` with a compass pair for a self-loop.
Basic Xy-pic two-cells such as `\rtwocell^F_G{t}` become two curved arrows
joined by a double arrow. The export uses Quiver's curve style for the
two-cell's default curvature. Two-cell orientation and placement switches
require exact Xy-pic.
An arrow can start or end in an explicitly empty matrix cell. Labels keep
their sides and can specify a start, midpoint, end or fractional position
such as `^(.3){f}`. The resulting diagram uses TikZ-cd's
layout and fonts, and the destination supplies any macros used in the objects
or labels. For a bend such as `@/^1pc/`, the converter preserves the midpoint
displacement using Quiver's cubic curve style. MRW loads Quiver for these
blocks. For a standalone TeX document, load `\usepackage{quiver}` in the
preamble. Unsupported constructs such as named targets and custom decorations
produce an error. [Xy-pic guide](https://ctan.org/pkg/xypic) · [TikZ-cd manual](https://tikz.dev/tikz-cd/diagram-options)

## Write, save and render

Saved-source annotations use the same fenced syntax.

1. Open a saved source and choose **Add a note** beside a passage.
   Attribution is available in optional details.
2. Add the diagram block and choose **Save**.
3. Expand **Reader notes (N)** and choose **Render diagram** beneath the saved
   block. Newer text in an annotation editor is not included until it is saved.
4. The SVG appears beside **Exact TikZ code** or **Exact Xy-pic code**.
   Use **Render diagram again** to regenerate it.

In a `tikz` fence, use `tikzpicture` for general drawings or `tikzcd` for
commutative diagrams. The renderer loads TikZ and `tikz-cd` and bundles the
attributed Quiver 1.7.0 package for exported curves. In an `xymatrix` fence,
use `\xymatrix{...}` with Xy-pic notation. The renderer loads `\usepackage[all]{xy}`
from the host TeX installation. Both formats use `standalone`, `amsmath`
and `amssymb`. [Xy-pic documentation](https://ctan.org/pkg/xypic)

A bare drawing environment or matrix can omit `\begin{document}` and
`\end{document}`. A block with an explicit document body can include preamble
commands for installed packages. MRW supplies the document class. Use a closing
fence and one PDF page per block. Put multipage output in separate fences.

Obsidian's TikZJax plugin also uses `tikz` fences. Obsidian handles diagram
rendering in its own preview. In VS Code, supported balanced command
definitions from leading front matter apply to the note's equations.
Diagram blocks can supply their own preamble for installed packages.

## Appearance and color

Ordinary-note diagrams follow the VS Code light or dark theme. Saved-source
annotations also offer **Diagram appearance → Theme / Paper / Dark**.
**Theme**, the default, follows light, dark and high-contrast theme changes.
**Paper** shows the retained SVG against white. **Dark** adapts black and white
drawing values for a dark background while preserving other colors.

These are display choices: neither the source nor retained SVG is rewritten,
and no compiler runs when the theme changes. Annotation appearance is remembered
in workspace UI state. Explicit TikZ colors such as `\draw[red,thick]` and
`\node[blue]` remain unchanged; some palettes may be easier to read on Paper.

## Rendering host and bounds

Rendering requires Linux/WSL with trusted system tools under `/usr`:
**pdfLaTeX**, **Poppler** (`pdftocairo` and `pdfinfo`), **bubblewrap** (`bwrap`),
and the TeX packages required by the block. These tools are available on the
checked Debian WSL host. For Xy-pic, install `xypic` in TeX Live. Debian
provides it in `texlive-pictures`. Use a Linux workspace host when running
VS Code on Windows.

Only an explicit render action starts the tools. The job receives an isolated
filesystem containing system runtime/TeX files and a private temporary directory.
Workspace, home and vault files are not mounted. Networking is isolated,
environment credentials are absent, and shell escape and first-line engine
selection are disabled. LuaLaTeX is not used. Failure to create the sandbox
produces an error rather than an unrestricted compile.

Compilation has a 20-second total deadline, resource limits and monitored
output. A timeout terminates its process group. Multipage output fails rather
than displaying a partial diagram. Output uses a restricted, self-contained
SVG profile without scripts, external images, remote fonts or links;
unsupported output is reported.

Ordinary-note blocks are limited to 16 KiB. Annotation storage has a 16 KiB
limit for the whole annotation, a 2 MiB limit per SVG, up to 128 cached code
targets per outline, and up to 8 MiB of base retained SVGs in one reader response.
Oversized or unsupported material keeps its source code and an error message.

## Retention and failures

For ordinary notes, cached SVG views are derived data in extension workspace
storage. The note remains the source, and copying it does not copy the cached
images. Reopening can reuse an available view of the same format and code
without the compiler.

For saved-source annotations, a separate `diagram-renders.json` index records
the annotation ID, exact code digest, render time, SVG digest, renderer identity
and compiler/converter fingerprints. The renderer identity distinguishes TikZ
from Xy-pic. SVGs are retained as immutable blobs.
Those fingerprints do not fully reproduce the tool and package environment.
Reopening validates the retained view without requiring the original source
file, network access or rendering tools. Restoring a block's original format
and code can reuse its earlier valid rendering.

A failed rerender preserves the previous valid output. If saving private state
has an uncertain result, further private writes are blocked; preserve unsaved
text before reloading. Supported saved-work moves include annotation diagram
indexes and SVGs. Ordinary-note diagram caches are separate workspace data.
Windows-backed private-store placement remains unqualified.

Rendering does not establish commutativity, proof validity or a dependency.
Source and annotation attribution remain unchanged.
