"""Read-only plugin snapshot validation, view enrichment, and published identity."""

from __future__ import annotations

from copy import deepcopy
from urllib.parse import urlsplit

from ._json import sha256_hex as digest
from .outline_primitives import encoded
from .source_adapters import old_reader
from .source_rendering import validate_tokens
from .source_spans import span_text
from .source_specs import LIMIT, manifest, page_url, qualified
from .stacks_core import retained_math_macros
from .workspace import strict_json


def model_check(value, source):
    if (
        not isinstance(value, dict)
        or set(value) - {"navigation"} != {"displayVersion", "title", "format", "parts", "choices", "default"}
        or type(value["displayVersion"]) is not int
        or value["displayVersion"] != 1
    ):
        raise ValueError("Unsupported normalized source display model")
    if value["format"] not in ("html", "tex") or not isinstance(value["title"], str) or not 1 <= len(value["title"]) <= 1024:
        raise ValueError("Invalid source display title or format")
    if not isinstance(value["parts"], list) or not 1 <= len(value["parts"]) <= 128:
        raise ValueError("A source display must contain 1–128 exact mapped passages")
    nav = value.get("navigation")
    if nav is not None:
        if not isinstance(nav, dict) or set(nav) != {"chapter", "chapter_tag", "section_number", "previous", "next"}:
            raise ValueError("Invalid source navigation")
        number = nav["section_number"]
        if not isinstance(nav["chapter"], str) or len(nav["chapter"]) > 1024 or number is not None and type(number) is not int:
            raise ValueError("Invalid source chapter")
        for key in ("previous", "next"):
            n = nav[key]
            if n is not None and (not isinstance(n, dict) or set(n) != {"title", "tag"} or not isinstance(n["title"], str) or len(n["title"]) > 1024):
                raise ValueError("Invalid source neighbour")
        for tag in [nav["chapter_tag"], *(n["tag"] for n in (nav["previous"], nav["next"]) if n)]:
            if tag is not None:
                qualified("source", tag)
    keys = set()
    for p in value["parts"]:
        if (
            not isinstance(p, dict)
            or set(p) != {"key", "itemId", "anchor", "role", "title", "span", "tokens", "warning"}
            or not isinstance(p["key"], str)
            or p["key"] in keys
            or not 1 <= len(p["key"]) <= 128
        ):
            raise ValueError("Invalid or duplicate mapped passage")
        keys.add(p["key"])
        if p["role"] not in ("context", "statement", "proof") or not isinstance(p["title"], str) or len(p["title"]) > 1024:
            raise ValueError("Invalid mapped passage role/title")
        qualified("source", p["itemId"])
        if p["anchor"] is not None and (not isinstance(p["anchor"], str) or len(p["anchor"]) > 512):
            raise ValueError("Invalid source heading anchor")
        span_text(source, p["span"])
        validate_tokens(p["tokens"])
        if p["warning"] is not None and (not isinstance(p["warning"], str) or len(p["warning"]) > 8192):
            raise ValueError("Invalid source display warning")
    if not isinstance(value["choices"], list) or not 1 <= len(value["choices"]) <= 129:
        raise ValueError("Invalid section choices")
    ids = set()
    for c in value["choices"]:
        if (
            not isinstance(c, dict)
            or set(c) != {"id", "title", "first", "last"}
            or not isinstance(c["id"], str)
            or c["id"] in ids
            or not isinstance(c["title"], str)
            or len(c["title"]) > 2048
        ):
            raise ValueError("Invalid source section choice")
        ids.add(c["id"])
        if type(c["first"]) is not int or type(c["last"]) is not int or not 0 <= c["first"] < c["last"] <= len(value["parts"]):
            raise ValueError("Invalid selected heading boundaries")
    if value["default"] not in ids:
        raise ValueError("Missing default section selection")
    if len(encoded(value)) > LIMIT:
        raise ValueError("Normalized display exceeds the 2 MiB limit")
    return value


def metadata_check(spec, item, plan):
    if not isinstance(item, dict) or set(item) != {"itemId", "revision", "fragment", "canonicalUrl"}:
        raise ValueError("Invalid normalized source input")
    qualified(spec["sourceId"], item["itemId"])
    for key in ("revision", "fragment"):
        if item[key] is not None and (not isinstance(item[key], str) or not 1 <= len(item[key]) <= 512):
            raise ValueError("Invalid source " + key)

    def url_check(value):
        if not isinstance(value, str) or len(value) > 4096:
            raise ValueError("Invalid source URL")
        u = urlsplit(value)
        if u.scheme != "https" or u.username or u.password or "https://" + u.netloc not in spec["origins"]:
            raise ValueError("Source URL outside declared origins")

    url_check(item["canonicalUrl"])
    if not isinstance(plan, dict) or not {"primary", "revision", "canonicalUrl"} <= set(plan) or set(plan) - {"primary", "revision", "canonicalUrl", "identityKey"}:
        raise ValueError("Invalid source acquisition plan")
    if not isinstance(plan["primary"], str) or len(plan["primary"]) > 128:
        raise ValueError("Invalid primary resource name")
    url_check(plan["canonicalUrl"])
    if "identityKey" in plan and (not isinstance(plan["identityKey"], str) or not 1 <= len(plan["identityKey"]) <= 4096):
        raise ValueError("Invalid acquisition identity key")
    rev = plan["revision"]
    if (
        not isinstance(rev, dict)
        or set(rev) != {"kind", "label", "verified"}
        or rev["kind"] not in ("git", "upstream-revision", "dated-snapshot")
        or type(rev["verified"]) is not bool
    ):
        raise ValueError("Invalid source revision evidence")
    if rev["label"] is not None and (not isinstance(rev["label"], str) or not 1 <= len(rev["label"]) <= 512):
        raise ValueError("Invalid source revision label")
    if rev["kind"] != "dated-snapshot" and not rev["label"]:
        raise ValueError("Missing source revision label")


def snapshot(store):
    artifact = next((a for a in store.state["artifacts"] if a["id"] == store.state.get("acquisition", {}).get("artifact")), None)
    if artifact is None:
        raise ValueError("Retained source snapshot metadata is missing")
    value = strict_json(store.artifact(artifact))
    if not isinstance(value, dict) or value.get("schema") != "mrw.source-snapshot" or value.get("version") != 1:
        raise ValueError("Unsupported retained source snapshot")
    spec = manifest(value["spec"])
    source = store.source()
    if value["sourceRevision"] != source.revision:
        raise ValueError("Retained source revision differs from its display model")
    if value["producer"] != dict(pluginId=spec["pluginId"], pluginVersion=spec["pluginVersion"], apiVersion=1):
        raise ValueError("Retained transformation attribution differs")
    metadata_check(spec, value["item"], value["plan"])
    model_check(value["model"], source)
    for name, r in value["resources"].items():
        if r["artifact"] is None:
            raw = source.text.encode("utf-8")
        else:
            attached = next((a for a in store.state["artifacts"] if a["id"] == r["artifact"]), None)
            if attached is None:
                raise ValueError("A retained acquisition dependency is missing")
            raw = store.artifact(attached)
        if digest(raw) != r["sha256"]:
            raise ValueError("Retained acquisition bytes changed: " + name)
    if len(value["regions"]) != len(value["model"]["parts"]):
        raise ValueError("Retained display/source mapping differs")
    return value


def enrich(store, value):
    kind = store.state.get("acquisition", {}).get("kind")
    if kind != "source-plugin":
        adapter = old_reader(kind)
        if adapter:
            adapter.enrich(store, value)
        return value
    try:
        saved = snapshot(store)
        spec = saved["spec"]
        source = store.source()
        parts = {}
        refs = set()
        links = set()

        def tokens(items):
            for t in items:
                if t["kind"] == "reference" and t.get("tag"):
                    t["source_id"] = spec["sourceId"]
                    t["qualified_tag"] = qualified(spec["sourceId"], t["tag"])
                    refs.add(t["tag"])
                if t["kind"] == "link":
                    links.add(t["url"])
                tokens(t.get("children", []))
                for group in t.get("items", []):
                    tokens(group)

        for part, rid in zip(saved["model"]["parts"], saved["regions"], strict=True):
            part = deepcopy(part)
            tokens(part["tokens"])
            parts[rid] = dict(
                **part,
                region=rid,
                tag=part["itemId"],
                qualified_tag=qualified(spec["sourceId"], part["itemId"]),
                source_id=spec["sourceId"],
                exact_text=span_text(source, part["span"]),
                format=saved["model"]["format"],
            )
        rev = saved["plan"]["revision"]
        value["published"] = dict(
            source_id=spec["sourceId"],
            source_name=spec["name"],
            tag=saved["itemId"],
            qualified_tag=qualified(spec["sourceId"], saved["itemId"]),
            title=saved["model"]["title"],
            chapter=spec["name"],
            section_number=None,
            previous=None,
            next=None,
            chapter_tag=None,
            parts=parts,
            citation=saved["plan"]["canonicalUrl"],
            authors=spec["attribution"]["authors"],
            license=spec["attribution"]["license"],
            commit=rev["label"] if rev["kind"] == "git" else None,
            revision_metadata=rev,
            retrieved_at=saved["retrievedAt"],
            source_file=saved["plan"]["primary"],
            source_revision=source.revision,
            reference_tags=sorted(refs),
            links=sorted(links),
            producer=saved["producer"],
            selected_scope=saved["selectedScope"],
            derived_from=saved["derivedFrom"],
            format=saved["model"]["format"],
            capabilities=spec["capabilities"],
            limitation=None,
            error=None,
            online=dict(
                sourceId=spec["sourceId"],
                name=spec["name"],
                url=saved["plan"]["canonicalUrl"],
                origins=["https://" + urlsplit(saved["plan"]["canonicalUrl"]).netloc],
                supported=spec["capabilities"]["onlineView"],
                revision=source.revision,
                reason="This source does not permit an embedded original page. Use Saved text or Open in browser.",
            ),
        )
        value["published"].update(saved["model"].get("navigation", {}))
        pub = value["published"]
        if spec["sourceId"] == "stacks-project" and spec["parser"] == "stacks-git-v1":
            pub["math_macros"] = retained_math_macros(store, saved["resources"])
        tags = {pub["tag"], pub["chapter_tag"], *(p["tag"] for p in (pub["previous"], pub["next"]) if p), *refs}
        pub["citations"] = {qualified(spec["sourceId"], tag): page_url(spec, tag) for tag in tags if tag}
        value["source_status"] = "retained upstream page snapshot"
    except (OSError, ValueError, KeyError, TypeError, StopIteration) as exc:
        value["published"] = dict(error="Retained source snapshot unavailable: " + str(exc))
    return value


def published_identity(store, region=None, span=None):
    kind = store.state.get("acquisition", {}).get("kind")
    if kind == "source-plugin":
        saved = snapshot(store)
        parts = saved["model"]["parts"]
        source = saved["sourceId"]
        item = saved["itemId"]
        for p, rid in zip(parts, saved["regions"], strict=True):
            bounds = p["span"]
            match = (
                (bounds["start_line"], bounds["start_col"]) <= (span["start_line"], span["start_col"])
                and (span["end_line"], span["end_col"]) <= (bounds["end_line"], bounds["end_col"])
                if span
                else region and rid == region
            )
            if match:
                item = p["itemId"]
                break
        return qualified(source, item)
    adapter = old_reader(kind)
    if adapter is None:
        return None
    saved, _ = adapter._manifest(store)
    source = saved.get("source_id", "stacks-project")
    part = next(
        (
            p
            for p in saved["parts"]
            if (
                (p["span"]["start_line"], p["span"]["start_col"]) <= (span["start_line"], span["start_col"])
                and (span["end_line"], span["end_col"]) <= (p["span"]["end_line"], p["span"]["end_col"])
                if span
                else region and p["region"] == region
            )
        ),
        None,
    )
    return qualified(source, part["tag"] if part else saved["tag"])
