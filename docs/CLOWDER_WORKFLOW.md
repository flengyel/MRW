# Read Clowder pages in MRW

Import published [Clowder](https://clowderproject.com/) tags into MRW to read
statements, proofs, formulas, and supported SVG diagrams offline.

## Import a tag

1. Choose **Sources and references → Import Clowder…** (or select **Clowder**
   in **Import Source…**).
2. Enter a qualified tag such as `clowder:02HX` or a
   [Clowder tag URL](https://clowderproject.com/tag/02HX.html) (the subsection
   on the Yoneda lemma, giving separate reading positions for context,
   [theorem `02HY`](https://clowderproject.com/tag/02HY.html), and proof).
   - Import an individual result by its own tag, or follow links on a contents
     tag such as [`00ZU`](https://clowderproject.com/tag/00ZU.html) to find the
     subsection tag you want.
3. Review the page hash, attribution, and destination, then confirm import.

## Offline reading, links, and diagrams

- **Saved text vs. live site:** **Saved text** displays the retained page,
  formulas (via restricted MathML/SVG and local KaTeX), and supported diagrams
  offline. Use **Exact retained HTML** to inspect raw bytes and **Original
  page** or **Open in browser** for the live site.
- **Citations:** A link such as `[[clowder:02HY]]` names the published theorem,
  while a saved-passage citation pins the exact retained response and span.
  Reimporting a changed page or diagram creates a new dated SHA-256 snapshot
  while preserving earlier annotations and citations.
- **Diagrams and fallbacks:** Unavailable or unsupported assets display a
  placeholder at their location and offer the verified Clowder image URL.

## Provenance and limits

Each import retains one tagged HTML page, the upstream
[GNU Free Documentation License 1.2](https://github.com/The-Clowder-Project/the-clowder-project/blob/main/LICENCE.md),
and up to **14 same-site SVG diagrams** within a shared **2 MiB** acquisition
limit. See the [source plugin contract](SOURCE_PLUGINS.md) for acquisition and
rendering boundaries.
