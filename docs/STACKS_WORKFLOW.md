# Read Stacks Project and Kerodon sections in MRW

Import published **Stacks Project** and **Kerodon** sections into MRW so you
can read, follow citations, and annotate passages offline.

Every identifier includes its collection prefix (`stacks-project:08ZH`,
`kerodon:0004`) so collections that reuse tag codes never collide. A stable ID
names an item, while each retained citation separately pins its exact content
revision and passage range. See [Source identifiers](SOURCE_IDENTIFIERS.md).

## Compare Stacks Project and Kerodon imports

| Aspect | Stacks Project | Kerodon |
| --- | --- | --- |
| Command | **MRW: Import Stacks Project…** | **MRW: Import Kerodon Section…** |
| Upstream source | Official GitHub repository (`stacks/stacks-project`) at a single resolved `master` commit | Official `kerodon.net` section or subsection HTML page |
| Retained provenance | Commit SHA + chapter TeX, `tags/tags`, `COPYING` (GFDL), and `preamble.tex` | Exact HTML bytes, SHA-256 digest, and acquisition timestamp (no Git revision) |
| Import bounds | 2 MiB combined download, 64 passages per outline | 2 MiB combined bytes, 128 passages per new plugin import |
| Scope | Whole chapter retained; reader displays selected section or tagged result and proof | One section or subsection page (does not follow linked subsections) |

## Stacks Project

### Import and annotate a section or result

For example, to import
[Topology, Hausdorff spaces (`08ZD`)](https://stacks.math.columbia.edu/tag/08ZD):

1. Open your MRW workspace and run **MRW: Import Stacks Project…**. Enter
   `stacks-project:08ZD`, `08ZD`, or the canonical URL above.
2. MRW fetches the source at a pinned official Git commit. Review the section,
   revision, saved-work destination, and project, then choose **Import
   section** (cancelling leaves saved work unchanged).
3. Read **Hausdorff spaces** in the saved-source reader:
   - Use statement/proof controls to step through the section, or toggle
     **Proofs** for the entire section.
   - Open **Exact retained TeX for this passage** or **Open retained source**
     to inspect the exact source behind rendered math.
   - Follow local citations (such as `stacks-project:08ZE`) to their retained
     statements, or choose **Open original source ↗** to view the live website.
     Chapter context and remaining citations appear under **Source details and
     tools**.
4. Choose **Add a note** beside any passage, enter your annotation (and origin
   or author under **Attribution** when known), and choose **Save**. Save
   before closing—unsaved reader drafts are not ordinary VS Code text buffers.
5. Reopen anytime offline with **Open Document… → Saved copy** or **MRW: Open
   Saved Source…**.

To retain a single result and its adjacent proof instead of a whole section,
enter a bare or qualified tag such as `05SG` (or its
[official URL](https://stacks.math.columbia.edu/tag/05SG)) and choose **Import
source**. Choose **Original page** to compare the published layout and
numbering.

### Diagrams (Xy-pic and TikZ)

The saved proof of [05SG](https://stacks.math.columbia.edu/tag/05SG) contains
an Xy-pic square. MRW renders supported `\xymatrix` diagrams offline using
KaTeX for objects and arrow labels—including straight and diagonal arrows,
fractional label positions, nonnegative row/column spacing, and basic adjacent
two-cells such as `\rtwocell^F_G{t}` in
[0013](https://stacks.math.columbia.edu/tag/0013).

- Unsupported diagram constructs display their exact retained TeX.
- Choose **TikZ code** for editable `tikzcd` output wherever conversion is
  supported (see [Convert Xy-pic to TikZ](TIKZ_WORKFLOW.md#convert-xy-pic-to-tikz)).
- Open **Exact retained TeX for this passage** for the verbatim original.

### Reimport and link to Obsidian

Reimporting a tag at the same Git commit reopens its existing saved source and
annotations. A newer commit creates a separate retained source while keeping
earlier references and annotations pinned to their original revision and range.
**Refresh saved source** reloads only local state and annotations.

To link a saved source or passage to an Obsidian note, expand **Source details
and tools → Source links and Obsidian notes** (for whole sources) or a
passage's **This passage** group. See the [Obsidian guide](OBSIDIAN_WORKFLOW.md);
copying a Markdown link alone does not transfer its private retained target.

## Reopen saved material

Choose **Open Saved Source…** (next to **Open Document…** in **Commands**) and
search by section title, author, or tag (for example, `Hausdorff`, `08ZH`, or
`Kerodon`). Each entry shows its reader-note count and retained revision, and
opens strictly from local retained bytes with no network call.

The list is scoped to the current workspace and project. A source saved in
another workspace does not appear merely because a vault note is open—reopen
that saved workspace instead. Changing your notes folder affects only note-link
and backlink lookup and never moves retained sources.

## Kerodon

1. Run **MRW: Import Kerodon Section…** and enter `kerodon:0004` or
   `https://kerodon.net/tag/0004` (Section 1.1, Simplicial Sets).
2. Review the page SHA-256 digest and saved-work destination, then choose
   **Import section**.

The importer retains a single official section or subsection page (up to 2 MiB
and 128 passages) without following linked subsections. Individual result pages
or unsupported layouts return an error rather than synthesizing a substitute
outline.

Kerodon is authored by Jacob Lurie. Its retained record stores exact HTML,
SHA-256, and acquisition time without claiming a Git revision or applying the
Stacks Project license. Scripts and HTML comments are stripped from passages,
and unsupported embedded media displays a warning while keeping the exact
retained HTML available. Reimporting identical bytes reopens the existing saved
source and annotations; changed bytes create a new snapshot under the same
`kerodon:0004` identifier while earlier citations stay pinned.

In either the Stacks or Kerodon reader, **Show backlinks** searches your
selected notes folder for the qualified item (matching canonical URLs,
qualified IDs, and retained links across revisions while preserving complete
references without assuming identical quotations).

## Stacks Project acquisition, fidelity, and limits

MRW resolves `master` once against the official
[Stacks Project Git repository](https://github.com/stacks/stacks-project) and
retrieves the chapter TeX, `tags/tags`, `COPYING` (GNU Free Documentation
License), and `preamble.tex` at that commit, hashing and retaining each file.
The live website may display a different revision or numbering; MRW never mixes
website HTML with the retained Git TeX.

- **Network boundaries:** Endpoints are fixed HTTPS addresses with no
  credentials, proxies, redirects, or automatic retries. Only explicit import
  (or explicit reimport to check a newer revision) accesses the network. Failed
  acquisition or storage leaves existing work intact.
- **TeX and macro rendering:** The adapter recognizes supported section,
  result, and proof environments, nested lists, labels, and explicit
  references, keeping reference and history blocks as exact TeX. It extracts
  simple argument-free math macros (`\Ob`, `\Hom`, `\Sh`, and standalone
  `\def`/`\newcommand`/`\renewcommand`/`\providecommand` definitions) from the
  retained preamble and applies them per formula offline with bounded expansion
  and KaTeX trust disabled. Unsupported constructs show exact TeX with a
  warning; unsupported source layouts offer **Retain source only**. Downloaded
  TeX is treated strictly as data.
- **Attribution and licensing:** Authorship is recorded as **The Stacks Project
  Authors** alongside upstream `COPYING`, the matching preamble, and the tag
  map. Editable bibliographic labels and reader annotations stay separate from
  source provenance.
- **Out of scope:** No whole-corpus ingestion, automatic updates or diffs,
  cross-revision annotation relocation, prerequisite synthesis, complete proof
  graphs, or mathematical proof checking.
  [Saved-work storage limits](ARTIFACT_STORAGE.md) apply independently.

## Shared reader and source plugins

Both direct import actions stay available in **Commands** while documents are
open. Inside the reader, **Original page** explicitly loads the current
official web page, **Saved text** switches back to your retained revision and
annotations, and **Open in browser** opens your system browser. Switching
between views preserves reader drafts, selection, and **Return**, keeping the
frame mounted across local updates (remember that live websites may have
changed since import).

Stacks Project and Kerodon run on the same
[source plugin API 1](SOURCE_PLUGINS.md) as [nLab](NLAB_WORKFLOW.md) and
user-installed profiles/adapters. Existing identities and citations remain
unchanged, and new snapshots record normalized display data, mappings, and
producer version so offline reopening requires neither the website nor any
plugin.
