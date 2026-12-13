"""Revision-pinned UTF-8/UTF-16 span extraction and passage title helpers."""

from __future__ import annotations

from functools import lru_cache
import re

from .local_files import read_bounded
from .outline_primitives import SPAN_FIELDS, fields, local_path, revision
from .source import SourceDocument

MAX_SOURCE = 2 * 1024 * 1024
MAX_REGION = 256 * 1024
TEXT_FORMATS = {".txt", ".md", ".markdown", ".tex", ".rst", ".org", ".lean"}

NUMBERED_TITLE = re.compile(
    r"(?:Lemma|Theorem|Definition|Proposition|Corollary|Remark|Example|Conjecture|Axiom)"
    r" [0-9]+(?:\.[0-9]+)*(?=$|[ .:()–—])",
    re.IGNORECASE,
)


def ordinary_source(path, expected, *, limit=MAX_SOURCE):
    path = local_path(path)
    if path.suffix.lower() not in TEXT_FORMATS:
        raise ValueError(
            "Saved sources support saved UTF-8 .txt, .md, .tex, .rst, .org and .lean text. "
            "PDF regions, OCR, notebooks and binary formats are unsupported."
        )
    source = SourceDocument.from_bytes(path, read_bounded(path, limit, "outline source"))
    if "\0" in source.text:
        raise ValueError("Saved sources require ordinary UTF-8 text without NUL")
    if source.revision != revision(expected):
        raise ValueError("Source changed; save/reload and select it again")
    return source


def logical_text(source):
    # The byte snapshot retains a BOM; VS Code text positions do not include it.
    return source.text.removeprefix("\ufeff")


@lru_cache(maxsize=2)
def line_table(source):
    value = logical_text(source)
    starts = [0] + [m.end() for m in re.finditer(r"\r\n|\r|\n", value)]
    lines = re.split(r"\r\n|\r|\n", value)
    return value, starts, lines


def select_span(source, start, end):
    """Convert host zero-based UTF-16 positions to revision-pinned scalar spans."""
    _, _, lines = line_table(source)
    converted = []
    for point in (start, end):
        if not isinstance(point, list) or len(point) != 2 or any(type(n) is not int or n < 0 for n in point):
            raise ValueError("Invalid source selection position")
        line, column = point
        if line >= len(lines) or column * 2 > len(lines[line].encode("utf-16-le")):
            raise ValueError("Source selection is outside the retained text")
        try:
            prefix = lines[line].encode("utf-16-le")[: column * 2].decode("utf-16-le")
        except UnicodeDecodeError as exc:
            raise ValueError("Source selection splits a Unicode character") from exc
        converted.append((line + 1, len(prefix)))
    if converted[0] >= converted[1]:
        raise ValueError("Select a nonempty forward passage")
    a, b = converted
    return dict(source_revision=source.revision, start_line=a[0], start_col=a[1], end_line=b[0], end_col=b[1])


def span_text(source, span, limit=MAX_REGION):
    fields(span, SPAN_FIELDS, "source span")
    if span["source_revision"] != source.revision:
        raise ValueError("Selection revision differs from the retained source")
    value, starts, lines = line_table(source)
    offsets = []
    for side in ("start", "end"):
        line, column = span[f"{side}_line"], span[f"{side}_col"]
        if type(line) is not int or type(column) is not int or not 1 <= line <= len(lines) or not 0 <= column <= len(lines[line - 1]):
            raise ValueError("Saved selection is outside the retained source")
        offsets.append(starts[line - 1] + column)
    if offsets[0] >= offsets[1]:
        raise ValueError("Select a nonempty forward passage")
    selected = value[offsets[0] : offsets[1]]
    if len(selected.encode("utf-8")) > limit:
        raise ValueError(f"Selected passage exceeds its {limit}-byte limit")
    return selected


def passage_title(exact_text, *, proposal=True):
    """Suggest a short caption from the first nonempty line of a selection."""
    first = next((line.strip() for line in exact_text.splitlines() if line.strip()), "")
    heading = re.match(r"^#{1,6}\s+(.*)", first)
    if heading:
        first = re.sub(r"\s+#+$", "", heading[1])
    marks = r"\*\*|__|\*|_" if proposal else r"\*\*|__"
    first = re.sub(rf"^({marks})(.+?)\1", r"\2", first)
    if proposal:
        first = re.sub(r"^\\(?:textit|emph)\{([^{}]+)\}", r"\1", first)
    first = " ".join(first.split())
    first = "".join(c if c.isprintable() else f"U+{ord(c):04X}" for c in first)
    numbered = NUMBERED_TITLE.match(first)
    if numbered:
        first = numbered[0]
    if proposal and re.match(r"^Proof(?:$|[.:](?:\s|$))", first, re.IGNORECASE):
        return "Proof"
    if len(first) <= 80:
        return first
    prefix = first[:79].rstrip()
    words, _, _ = prefix.rpartition(" ")
    return (words if len(words) >= 40 else prefix) + "…"


def preceding_numbered_result(source, span, regions):
    """Read the source label of an adjacent retained result."""
    start_line, start_column = span["start_line"], span["start_col"]

    def end(region):
        return region["span"]["end_line"], region["span"]["end_col"]

    previous = max((region for region in regions if end(region) <= (start_line, start_column)), key=end, default=None)
    if previous is None:
        return None
    end_line, end_column = end(previous)
    source_text, starts, _ = line_table(source)
    gap = source_text[starts[end_line - 1] + end_column : starts[start_line - 1] + start_column]
    if gap.strip():
        return None
    title = passage_title(span_text(source, previous["span"]))
    if NUMBERED_TITLE.fullmatch(title) and title.split()[0].casefold() in {
        "lemma",
        "theorem",
        "proposition",
        "corollary",
    }:
        return title


def host_point(source, span, side):
    _, _, lines = line_table(source)
    line, column = span[f"{side}_line"] - 1, span[f"{side}_col"]
    return [line, len(lines[line][:column].encode("utf-16-le")) // 2]
