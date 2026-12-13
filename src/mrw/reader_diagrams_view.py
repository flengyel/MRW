"""Read-only SVG diagram validation, dark-mode adaptation, and outline enrichment.

Separated from compiler/action execution in reader_diagrams so outline_view can
enrich retained diagrams without importing action controllers.
"""

from __future__ import annotations

import base64
from hashlib import sha256
import math
import re
import xml.etree.ElementTree as ET

from .local_files import read_bounded
from .outline_primitives import fields, identity, revision, text
from .source_spans import MAX_SOURCE
from .workspace import strict_json

SCHEMA = "mrw-reader-diagrams"
RENDERERS = {
    "tikz": "mrw-isolated-pdflatex-svg-v1",
    "xymatrix": "mrw-isolated-pdflatex-xymatrix-svg-v1",
}
MAX_INDEX = 128 * 1024
MAX_RENDERS = 128
MAX_CODE = 16384
SVG_NS = "http://www.w3.org/2000/svg"
XLINK = "http://www.w3.org/1999/xlink"


def fragments(value):
    """Plain prose plus ordinary backtick/tilde fences, without executing Markdown.

    Fenced examples are excluded from equation rendering. Diagram targets use
    the fence language and exact body; other fences stay code.
    """
    lines = re.findall(r"[^\r\n]*(?:\r\n|\r|\n|$)", value)
    if lines and lines[-1] == "":
        lines.pop()
    result, prose, i, number = [], [], 0, 0
    while i < len(lines):
        opener = re.fullmatch(r" {0,3}(`{3,}|~{3,})([^\r\n]*)[\r\n]*", lines[i])
        if not opener or ("`" in opener[2] and opener[1][0] == "`"):
            prose.append(lines[i])
            i += 1
            continue
        if prose:
            result.append(dict(kind="text", text="".join(prose)))
            prose = []
        start, fence, info = i, opener[1], opener[2].strip().lower()
        i += 1
        body = i
        while i < len(lines) and not re.fullmatch(
            r" {0,3}" + re.escape(fence[0]) + "{" + str(len(fence)) + r",}[ \t]*[\r\n]*",
            lines[i],
        ):
            i += 1
        closed = i < len(lines)
        source = "".join(lines[body:i])
        i += int(closed)
        raw = "".join(lines[start:i])
        if info in RENDERERS and closed:
            result.append(dict(kind=info, code=source, raw=raw, key=sha256(source.encode()).hexdigest(), index=number))
            number += 1
        else:
            result.append(dict(kind="code", text=raw))
    if prose:
        result.append(dict(kind="text", text="".join(prose)))
    return result


def checked_svg(raw):
    """Accept a self-contained drawing profile, never arbitrary SVG/HTML/scripts."""
    if len(raw) > MAX_SOURCE or re.search(rb"<!\s*(?:DOCTYPE|ENTITY)", raw, re.I):
        raise ValueError("Diagram SVG is too large or contains a document/entity declaration")
    try:
        root = ET.fromstring(raw)
    except ET.ParseError as exc:
        raise ValueError("Diagram output is not valid SVG XML") from exc
    if root.tag != "{" + SVG_NS + "}svg":
        raise ValueError("Diagram output is not SVG")
    tags = {
        "svg", "g", "defs", "path", "symbol", "use", "clipPath", "rect", "circle", "ellipse",
        "line", "polyline", "polygon", "title", "desc", "linearGradient", "radialGradient", "stop",
    }
    presentation = {
        "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity",
        "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray",
        "stroke-dashoffset", "opacity", "clip-path", "clip-rule", "stop-color", "stop-opacity",
    }
    attrs = presentation | {
        "id", "transform", "d", "x", "y", "x1", "x2", "y1", "y2", "cx", "cy", "r",
        "rx", "ry", "points", "width", "height", "viewBox", "version", "style",
        "clipPathUnits", "gradientUnits", "gradientTransform", "offset", "fx", "fy",
    }
    nodes = list(root.iter())
    if len(nodes) > 50000:
        raise ValueError("Diagram SVG exceeds its drawing limit")
    for node in nodes:
        if not isinstance(node.tag, str) or not node.tag.startswith("{" + SVG_NS + "}") or node.tag.split("}", 1)[1] not in tags:
            raise ValueError("Diagram SVG contains unsupported active or external content")
        styles = {}
        for name, value in list(node.attrib.items()):
            if name in ("href", "{" + XLINK + "}href"):
                if not re.fullmatch(r"#[A-Za-z_][\w.:-]*", value):
                    raise ValueError("Diagram SVG may reference only its local drawing definitions")
                continue
            if name not in attrs or re.search(r"(?:https?:|data:|file:|javascript:|//|@|\\)", value, re.I):
                raise ValueError("Diagram SVG contains unsupported attributes or external resources")
            rest = re.sub(r"url\(#[A-Za-z_][\w.:-]*\)", "", value)
            if re.search(r"url\s*\(", rest, re.I):
                raise ValueError("Diagram SVG contains an external style resource")
            if name == "style":
                for declaration in value.split(";"):
                    if not declaration.strip():
                        continue
                    pair = declaration.split(":", 1)
                    if len(pair) != 2 or pair[0].strip() not in presentation:
                        raise ValueError("Diagram SVG contains unsupported styling")
                    styles[pair[0].strip()] = pair[1].strip()
        node.attrib.pop("style", None)
        node.attrib.update(styles)
    try:
        box = [float(v) for v in re.split(r"[ ,]+", root.attrib["viewBox"].strip())]
        if len(box) != 4 or not all(math.isfinite(v) for v in box) or not all(0 < v <= 16384 for v in box[2:]):
            raise ValueError
    except (ValueError, KeyError):
        raise ValueError("Diagram SVG has an invalid or oversized view box") from None
    return ET.tostring(root, encoding="utf-8")


def _index(store):
    path = store.directory / "diagram-renders.json"
    try:
        raw = read_bounded(path, MAX_INDEX, "retained diagram index")
    except FileNotFoundError:
        raw = None
        value = dict(schema=SCHEMA, version=1, project_root=str(store.root), outline=store.id, renders=[])
    else:
        value = strict_json(raw)
    fields(value, {"schema", "version", "project_root", "outline", "renders"}, "diagram index")
    if (
        value["schema"] != SCHEMA
        or type(value["version"]) is not int
        or value["version"] != 1
        or value["project_root"] != str(store.root)
        or value["outline"] != store.id
        or not isinstance(value["renders"], list)
        or len(value["renders"]) > MAX_RENDERS
    ):
        raise ValueError("Retained diagram index has incompatible identity, version or size")
    seen = set()
    for item in value["renders"]:
        fields(item, {"annotation", "code", "svg", "renderer", "at", "tools"}, "retained diagram")
        identity(item["annotation"])
        revision(item["code"])
        revision(item["svg"])
        key = (item["annotation"], item["code"], item["renderer"])
        if item["renderer"] not in RENDERERS.values() or key in seen:
            raise ValueError("Retained diagram identity is duplicated or incompatible")
        seen.add(key)
        text(item["at"], "rendering time", 128)
        fields(item["tools"], {"pdflatex", "pdftocairo"}, "rendering tools")
        for digest in item["tools"].values():
            revision(digest)
    return path, raw, value


def _svg(store, item):
    raw = store.artifact(dict(revision=item["svg"]))
    if checked_svg(raw) != raw:
        raise ValueError("Retained diagram is not its validated SVG representation")
    return raw


def dark_view(raw):
    """A derived appearance only: adapt monochrome ink, preserve other colors."""
    root = ET.fromstring(raw)
    root.attrib.setdefault("fill", "#e5e5e5")
    colors = {
        "black": "#e5e5e5", "#000": "#e5e5e5", "#000000": "#e5e5e5",
        "rgb(0,0,0)": "#e5e5e5", "rgb(0%,0%,0%)": "#e5e5e5",
        "white": "#1e1e1e", "#fff": "#1e1e1e", "#ffffff": "#1e1e1e",
        "rgb(255,255,255)": "#1e1e1e", "rgb(100%,100%,100%)": "#1e1e1e",
    }
    for node in root.iter():
        for name in ("fill", "stroke"):
            value = re.sub(r"\s+", "", node.attrib.get(name, "")).lower()
            if value in colors:
                node.attrib[name] = colors[value]
    return checked_svg(ET.tostring(root, encoding="utf-8"))


def validate_retained(store):
    _, _, value = _index(store)
    for item in value["renders"]:
        _svg(store, item)


def enrich(store, view):
    try:
        _, _, value = _index(store)
        saved = {(r["annotation"], r["code"], r["renderer"]): r for r in value["renders"]}
        index_error = None
    except (OSError, ValueError) as exc:
        saved, index_error = {}, str(exc)
    notes = view["annotations"] + [n for r in view["regions"] for n in r["annotations"]]
    displayed = 0
    for note in notes:
        note["fragments"] = fragments(note["text"])
        for block in note["fragments"]:
            if block["kind"] not in RENDERERS:
                continue
            block["image"], block["dark_image"], block["error"] = None, None, index_error
            item = saved.get((note["id"], block["key"], RENDERERS[block["kind"]]))
            if item:
                try:
                    svg = _svg(store, item)
                    displayed += len(svg)
                    if displayed > 8 * 1024 * 1024:
                        raise ValueError("This view exceeds its 8 MiB retained-diagram display limit; exact code is preserved")
                    block["image"] = "data:image/svg+xml;base64," + base64.b64encode(svg).decode("ascii")
                    block["dark_image"] = "data:image/svg+xml;base64," + base64.b64encode(dark_view(svg)).decode("ascii")
                    block["rendered_at"] = item["at"]
                except (OSError, ValueError) as exc:
                    block["error"] = str(exc)
