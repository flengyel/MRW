"""Read-only Kerodon / Gerby HTML parser and offline view enricher."""

from __future__ import annotations

from html import unescape
from html.parser import HTMLParser
import re

from ._json import sha256_hex as digest
from .outline_primitives import fields
from .published_sources import citation, qualified_tag, qualify_view
from .source_api import source_span
from .source_spans import span_text
from .stacks_tex import display_tokens
from .workspace import strict_json

SOURCE_ID = "kerodon"
LIMIT = 1024 * 1024
PACKET = "mrw.kerodon-acquisition"
MANIFEST = "mrw.kerodon-section"


class Page(HTMLParser):
    VOID = {"br", "hr", "img", "meta", "link", "input", "wbr", "source"}

    def __init__(self, text, *, coalesce_text=False):
        self.coalesce_text = coalesce_text
        super().__init__(convert_charrefs=False)
        self.text = text
        self.starts = [0] + [m.end() for m in re.finditer("\n", text)]
        self.nodes = []
        self.root = dict(name="root", attrs={}, start=0, end=len(text), children=[])
        self.stack = [self.root]
        self.feed(text)
        self.close()

    def source_offset(self):
        line, col = self.getpos()
        return self.starts[line - 1] + col

    def handle_starttag(self, name, attrs):
        at = self.source_offset()
        if self.stack[-1]["name"] == "p" and name in ("p", "article", "div", "ul", "ol", "h1", "h2", "h3", "section"):
            self.stack.pop()["end"] = at
        if self.stack[-1]["name"] == "li" and name == "li":
            self.stack.pop()["end"] = at
        node = dict(name=name, attrs=dict(attrs), start=at, end=None, children=[])
        self.stack[-1]["children"].append(node)
        self.nodes.append(node)
        if len(self.nodes) > 30000 or len(self.stack) > 100:
            raise ValueError("Kerodon page structure exceeds its limit")
        if name in self.VOID:
            node["end"] = at + len(self.get_starttag_text())
        else:
            self.stack.append(node)

    def handle_startendtag(self, name, attrs):
        self.handle_starttag(name, attrs)
        if name not in self.VOID:
            self.stack.pop()["end"] = self.source_offset() + len(self.get_starttag_text())

    def handle_endtag(self, name):
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i]["name"] == name:
                node = self.stack[i]
                node["end"] = self.text.find(">", self.source_offset()) + 1
                self.stack = self.stack[:i]
                return

    def handle_data(self, data):
        children = self.stack[-1]["children"]
        if self.coalesce_text and children and isinstance(children[-1], str):
            children[-1] += data
        else:
            children.append(data)

    def handle_entityref(self, name):
        self.handle_data(unescape("&" + name + ";"))

    def handle_charref(self, name):
        self.handle_data(unescape("&#" + name + ";"))


def plain(node):
    if isinstance(node, str):
        return node
    if node["name"] in ("script", "style", "template"):
        return ""
    return "".join(plain(c) for c in node["children"])


def recipe(node, targets, refs, warnings, *, render_math=False, source_spec=None):
    if isinstance(node, str):
        equation = re.fullmatch(r"\s*\\begin\{(eqnarray\*?)\}(.*?)\\end\{\1\}\s*", node, re.S) if render_math else None
        if equation and len(node) <= 65536:
            body = re.sub(r"\\label\{[^{}]{1,200}\}", "", equation[2])
            return [dict(kind="math", text=r"\begin{array}{rcl}" + body + r"\end{array}", display=True)]
        result, warning = display_tokens(node, {})
        if warning:
            warnings.add(warning)
        return result
    name, attrs = node["name"], node["attrs"]
    if name in ("script", "style", "template"):
        return []
    children = lambda: [
        t for c in node["children"] for t in recipe(c, targets, refs, warnings, render_math=render_math, source_spec=source_spec)
    ]
    if name == "a":
        base = re.escape(source_spec["origins"][0]) if source_spec else r"https://kerodon\.net"
        route = re.escape(source_spec["urlRules"]["itemPath"]).replace(re.escape("{id}"), r"([A-Z0-9]{4})") if source_spec else r"/tag/([A-Z0-9]{4})"
        match = re.fullmatch("(?:" + base + ")?" + route, attrs.get("href", ""))
        if match:
            tag = match[1]
            if attrs.get("data-tag", tag) != tag:
                raise ValueError("Kerodon citation identity differs from its target")
            refs.add(tag)
            return [dict(kind="reference", label=plain(node), tag=tag, retained=tag in targets)]
    if name in ("ul", "ol"):
        return [
            dict(
                kind="list",
                ordered=name == "ol",
                items=[
                    recipe(c, targets, refs, warnings, render_math=render_math, source_spec=source_spec)
                    for c in node["children"]
                    if isinstance(c, dict) and c["name"] == "li"
                ],
            )
        ]
    if name in ("em", "strong", "code"):
        return [dict(kind=name, children=children())]
    if name in ("img", "svg", "iframe", "object", "canvas", "math"):
        warnings.add("Embedded media is not rendered; consult the exact retained HTML or canonical page")
        return [dict(kind="raw", text="[Embedded media: " + name + "]")]
    result = children()
    if name in ("p", "div", "br", "article", "li"):
        result.append(dict(kind="paragraph"))
    return result


def compact_paragraphs(tokens):
    """Nested HTML blocks contribute one visual paragraph boundary, not many."""
    result = []
    for token in tokens:
        token = dict(token)
        if "children" in token:
            token["children"] = compact_paragraphs(token["children"])
        if "items" in token:
            token["items"] = [compact_paragraphs(item) for item in token["items"]]
        if token["kind"] == "paragraph":
            while result and result[-1]["kind"] == "text" and not result[-1]["text"].strip():
                result.pop()
            if result and result[-1]["kind"] != "paragraph":
                result.append(token)
        elif token["kind"] == "text" and not token["text"].strip():
            if result and result[-1]["kind"] != "paragraph":
                result.append(dict(kind="text", text=" "))
        else:
            result.append(token)
    while result and (result[-1]["kind"] == "paragraph" or result[-1]["kind"] == "text" and not result[-1]["text"].strip()):
        result.pop()
    return result


def extract(source, tag, *, coalesce_text=False, source_spec=None):
    page = Page(source.text.removeprefix("\ufeff"), coalesce_text=coalesce_text)
    mains = [n for n in page.nodes if n["name"] == "section" and n["attrs"].get("id") == "main"]
    if len(mains) != 1 or not mains[0]["end"]:
        raise ValueError("Kerodon page has no complete unique mathematical body")
    main = mains[0]
    wrappers = [n for n in main["children"] if isinstance(n, dict) and n["attrs"].get("id") == "tag"]
    if len(wrappers) == 1:
        main = wrappers[0]
    headings = [n for n in main["children"] if isinstance(n, dict) and re.search(r"\btex-(?:sub)?section\b", n["attrs"].get("class", ""))]
    if len(headings) != 1:
        raise ValueError("Choose a Kerodon section or subsection tag, rather than an individual result or chapter")
    heading = headings[0]
    heading_tags = [
        n["attrs"].get("data-tag")
        for n in page.nodes
        if heading["start"] < n["start"] < (heading["end"] or 0) and n["attrs"].get("data-tag")
    ]
    if heading_tags != [tag]:
        raise ValueError("Kerodon page identity differs from the requested tag")
    title = " ".join(plain(heading).split())
    number, _, title = title.partition(" ")
    if not re.fullmatch(r"\d+(?:\.\d+)+", number) or not title:
        raise ValueError("Unsupported Kerodon section heading")
    body = []
    for node in main["children"][main["children"].index(heading) + 1 :]:
        if isinstance(node, dict) and (node["name"] in ("h1", "h2", "h3", "section") or node["attrs"].get("id") in ("structure", "comments")):
            break
        body.append(node)
    articles = [n for n in body if isinstance(n, dict) and n["name"] == "article"]
    targets, last, parts = set(), None, []
    for node in articles:
        env = node["attrs"].get("class", "")
        if not re.fullmatch(r"env-[a-z]+", env) or not node["end"]:
            raise ValueError("Unsupported or incomplete Kerodon result boundary")
        if env != "env-proof":
            key = node["attrs"].get("id")
            if not key or not re.fullmatch(r"[A-Z0-9]{4}", key) or key in targets:
                raise ValueError("Missing or duplicate Kerodon result identity")
            targets.add(key)
        if any(n["name"] == "article" and node["start"] < n["start"] < node["end"] for n in page.nodes):
            raise ValueError("Nested Kerodon result boundaries are unsupported")
    refs = set()
    for node in body:
        if isinstance(node, str):
            if node.strip():
                raise ValueError("Unsupported unwrapped Kerodon mathematical content")
            continue
        media = any(
            n["name"] in ("img", "svg", "iframe", "object", "canvas", "math") and node["start"] <= n["start"] < (node["end"] or 0)
            for n in page.nodes
        )
        if not plain(node).strip() and not media:
            continue
        is_article = node["name"] == "article"
        env = node["attrs"].get("class", "")
        if is_article and env == "env-proof":
            if last is None:
                raise ValueError("Kerodon proof has no immediately preceding published result")
            key, role, label = last, "proof", "Proof"
            last = None
        elif is_article:
            key, role = node["attrs"]["id"], "statement"
            label = env.removeprefix("env-").capitalize()
            last = key
        else:
            key, role, label = tag, "context", "Source context"
            last = None
        if not node["end"]:
            raise ValueError("Incomplete Kerodon mathematical content")
        own_warnings = set()
        tokens = recipe(node, targets, refs, own_warnings, render_math=coalesce_text, source_spec=source_spec)
        if coalesce_text:
            tokens = compact_paragraphs(tokens)
        parts.append(
            dict(
                tag=key,
                role=role,
                title=qualified_tag(SOURCE_ID, key) + " — " + label,
                span=source_span(source, node["start"], node["end"]),
                tokens=tokens,
                warning="; ".join(sorted(own_warnings)) or None,
            )
        )
    if not parts or len(parts) > 64:
        raise ValueError("Kerodon page must contain between 1 and 64 supported passages; choose a smaller subsection")
    return dict(
        tag=tag,
        title=title,
        chapter="Kerodon",
        chapter_tag=None,
        section_number=number,
        previous=None,
        next=None,
        limitation=None,
        parts=parts,
        reference_tags=sorted(refs),
    )


def _manifest(store):
    acquisition = store.state["acquisition"]
    if acquisition["kind"] != "kerodon-section":
        raise ValueError("This retained source is not Kerodon")
    artifact = next(a for a in store.state["artifacts"] if a["id"] == acquisition["artifact"])
    manifest = strict_json(store.artifact(artifact))
    fields(manifest, {"schema", "version", "source_id", "tag", "retrieved_at", "source_revision", "parts"}, "Kerodon provenance")
    if manifest["schema"] != MANIFEST or manifest["version"] != 1 or manifest["source_id"] != SOURCE_ID or manifest["source_revision"] != store.source().revision:
        raise ValueError("Retained Kerodon provenance differs from its exact source")
    section = extract(store.source(), manifest["tag"])
    expected = [{k: v for k, v in p.items() if k != "region"} for p in manifest["parts"]]
    if expected != section["parts"]:
        raise ValueError("Retained Kerodon structure differs from its exact source")
    return manifest, section


def enrich(store, value):
    try:
        manifest, _ = _manifest(store)
        section = extract(store.source(), manifest["tag"], coalesce_text=True)
        parts = {}
        for retained, displayed in zip(manifest["parts"], section["parts"], strict=True):
            if any(retained[key] != displayed[key] for key in ("tag", "role", "title", "span")):
                raise ValueError("Display projection differs from the exact retained passage")
            parts[retained["region"]] = {
                **retained,
                "tokens": displayed["tokens"],
                "warning": displayed["warning"],
                "exact_text": span_text(store.source(), retained["span"]),
                "format": "html",
            }
        value["published"] = qualify_view(
            dict(
                **{k: v for k, v in section.items() if k != "parts"},
                parts=parts,
                source_file="kerodon-" + manifest["tag"] + ".html",
                source_revision=manifest["source_revision"],
                citation=citation(SOURCE_ID, manifest["tag"]),
                authors="Jacob Lurie",
                commit=None,
                retrieved_at=manifest["retrieved_at"],
                format="html",
                revision_kind="page-snapshot",
                license="No license statement supplied by the retrieved page; not labeled as Stacks Project GFDL",
                acquisition_artifacts=[value["acquisition"]["artifact"]],
                error=None,
            ),
            SOURCE_ID,
        )
        value["source_status"] = "retained upstream page snapshot"
    except (OSError, ValueError, KeyError, TypeError, StopIteration) as exc:
        value["published"] = {"error": "Retained Kerodon import unavailable: " + str(exc)}
    return value
