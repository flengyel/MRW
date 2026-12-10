# Reading Clowder in MRW

Choose **Sources and References… → Import Clowder…**. Enter a tag such as
`clowder:02HX` or a [Clowder tag URL](https://clowderproject.com/tag/02HX.html).
The generic **Import Source…** picker also lists Clowder.

The example opens the subsection on the Yoneda lemma. Its context, [theorem
02HY](https://clowderproject.com/tag/02HY.html), and proof have separate reading
positions. Import an individual result or numbered item by its own tag. A tag
such as [00ZU](https://clowderproject.com/tag/00ZU.html) leads to a contents list.
Follow its links to find a subsection, then import the tag you want to read.

The confirmation identifies the page hash, attribution and destination.
**Saved text** reads the retained page, formulas and supported diagrams offline.
Use **Exact retained HTML** for the quoted source and **Original page** or
**Open in browser** for the current site. A link such as `[[clowder:02HY]]`
identifies the published theorem. A saved-passage citation also identifies the
original response and the selected span.

An import retains the exact HTML response, the upstream
[GNU Free Documentation License 1.2](https://github.com/The-Clowder-Project/the-clowder-project/blob/main/LICENCE.md)
and supported SVG diagrams from that page. MRW records a dated snapshot with an
exact SHA-256 hash. The same tag can acquire a new snapshot when the page or a
diagram changes. Existing annotations and citations keep their recorded source.
The display uses the existing restricted MathML/SVG renderer and local
KaTeX. When an asset is unavailable or outside the supported format, the
reader marks its location and offers the published image when it has a verified
Clowder URL.

Each import reads one tagged page. Clowder diagrams share the existing 2 MiB
acquisition limit with the page and license, with up to fourteen same-site
SVG files retained. The [source plugin contract](SOURCE_PLUGINS.md) describes
the boundaries of retained display and acquisition.
