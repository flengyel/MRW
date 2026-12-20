# Read nLab pages in MRW

Import an official [nLab](https://ncatlab.org/nlab/show/HomePage) page or
section into MRW to read math offline, attach reader annotations, and cite
exact passages.

## Import a page or section

1. Choose **Sources and references → Import nLab Page…** (or select **nLab** in
   **Import Source…**) and enter an official URL such as
   `https://ncatlab.org/nlab/show/adjoint+functor`.
2. Choose **Whole page** or a specific heading with its subsections (a valid
   URL fragment preselects that section; missing or unsupported fragments
   report an error).
3. Review the hash, revision evidence, attribution, destination, and producing
   plugin, then confirm import.

## Identity, revisions, and display

- **Qualified names:** Identifiers preserve case, Unicode, punctuation, literal
  plus signs, and slashes—for example, `nlab:adjoint%20functor` (the site
  writes spaces as `+`) and `nlab:A%2BB%2F%CE%B1` for `A+B/α`. Heading
  fragments locate a section rather than creating a different page identity.
- **Revision evidence:** MRW downloads official HTML directly without mixing
  Git mirrors. An explicit revision URL such as
  `https://ncatlab.org/nlab/revision/adjoint+functor/156` must match the
  acquired page's **Cite** link (MRW never infers a revision number from a
  previous-revision link). Ordinary page imports record dated, hashed snapshots
  without claiming a numbered revision.
- **Offline rendering:** **Saved text** renders headings, supported MathML, and
  inline SVG while excluding sidebars, scripts, and generated contents (the
  complete response remains available under **Open retained source**).
  Unsupported media shows a visible fallback; MRW neither downloads scripts nor
  compiles TeX. Local heading links jump inside the saved scope (out-of-scope
  anchors report their absence so you can use **Open in browser**). Because
  nLab sends `X-Frame-Options: DENY`, **Original page** explains that embedding
  is blocked and directs you to **Open in browser**.

## Attribution, licensing, and limits

nLab encourages reuse with source acknowledgment and notes that no formal
license has been agreed ([nLab HowTo](https://ncatlab.org/nlab/show/HowTo));
MRW records that distinction and preserves page-specific credits in the
retained bytes without substituting MRW's or Stacks Project's license.

- **Bounds:** UTF-8 HTML up to **2 MiB**, at most **120 mathematical
  headings**, and under **256 KiB** per passage between adjacent headings.
- **Scope:** Unsupported layouts or exceeded bounds report an error. Offline
  reading and annotations need neither network nor plugin access, and source
  hashes never substitute for mathematical checking.
