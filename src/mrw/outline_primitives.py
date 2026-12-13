"""Core validation, canonical encoding, and state-schema primitives for saved sources.

Pure leaf module above _json, mutable_files/file_locks, and workspace.
"""

from __future__ import annotations

from datetime import datetime, timezone
import os
from pathlib import Path
import re

from ._json import encode_compact_json
from .file_locks import private_directory, sync_directory
from .workspace import strict_json

SCHEMA = "mrw.source-outline"
MAX_STATE = 512 * 1024
MAX_WORK = 16 * 1024 * 1024
LEVELS = ("orientation", "concepts_results", "governing_idea", "argument", "technical_detail")
NOTE_KINDS = (
    "note",
    "explanation",
    "orientation",
    "governing_idea",
    "intermediate_claim",
    "reconstruction",
    "intended_inference",
    "cited_dependency",
    "reusable_lemma",
    "question",
    "suspected_gap",
    "proposed_repair",
)
CONTEXT_KINDS = ("hypothesis", "definition", "local_assumption", "cited_result", "source_reference")
ORIGINS = ("human_work", "ai_proposal", "source_quotation", "unknown")
BIBLIOGRAPHY = ("title", "authors", "edition", "revision", "locator", "reference")
SPAN_FIELDS = {"source_revision", "start_line", "start_col", "end_line", "end_col"}


def encoded(value):
    return encode_compact_json(value)


def fields(value, names, label):
    if not isinstance(value, dict) or set(value) != set(names):
        raise ValueError(f"Invalid {label} fields")


def text(value, label, limit=16384, *, optional=False):
    if value is None and optional:
        return value
    if not isinstance(value, str) or "\0" in value:
        raise ValueError(f"Invalid {label}")
    if len(value.encode("utf-8", errors="strict")) > limit:
        raise ValueError(f"{label} exceeds its {limit}-byte limit")
    return value


def identity(value):
    if not isinstance(value, str) or re.fullmatch(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}", value) is None:
        raise ValueError("Invalid saved source item identity")
    return value


def revision(value):
    if not isinstance(value, str) or re.fullmatch(r"[a-f0-9]{64}", value) is None:
        raise ValueError("Invalid exact-byte revision")
    return value


def local_path(value):
    text(value, "local path", 4096)
    if not value or not Path(value).is_absolute():
        raise ValueError("An absolute local path is required")
    return Path(value)


def now():
    return datetime.now(timezone.utc).isoformat()


def directory(path):
    """Create private storage with durable new directory entries, outside sources."""
    if os.name != "posix":
        raise ValueError("Crash-durable saved source writes require Linux/WSL")
    absent = []
    current = path
    while not current.exists():
        absent.append(current)
        current = current.parent
    for item in reversed(absent):
        private_directory(item)
        sync_directory(item.parent)
    private_directory(path)


def item_by_id(items, key):
    return next((item for item in items if item["id"] == key), None)


def note(value):
    fields(value, {"id", "kind", "text", "provenance"}, "reader annotation")
    identity(value["id"])
    if value["kind"] not in NOTE_KINDS:
        raise ValueError("Unknown annotation purpose")
    text(value["text"], "annotation")
    p = value["provenance"]
    fields(p, {"origin", "author", "at"}, "annotation attribution")
    if p["origin"] not in ORIGINS:
        raise ValueError("Unknown annotation origin")
    text(p["author"], "annotation author", 1024, optional=True)
    text(p["at"], "annotation recording time", 128)


def validate_state(value, root, identifier):
    names = {
        "schema",
        "version",
        "id",
        "project_root",
        "created_at",
        "source",
        "regions",
        "contexts",
        "annotations",
        "artifacts",
    }
    imported = isinstance(value, dict) and value.get("version") == 2
    has_capture = isinstance(value, dict) and "capture" in value
    fields(
        value,
        names | ({"acquisition"} if imported else set()) | ({"capture"} if has_capture else set()),
        "source outline",
    )
    if (
        value["schema"] != SCHEMA
        or type(value["version"]) is not int
        or value["version"] not in (1, 2)
        or value["id"] != identifier
        or value["project_root"] != str(root)
    ):
        raise ValueError("Saved source schema, project or identity differs")
    identity(identifier)
    text(value["created_at"], "recording time", 128)
    s = value["source"]
    fields(s, {"path", "revision", "bibliography", "authorship"}, "retained source identity")
    local_path(s["path"])
    revision(s["revision"])
    fields(s["bibliography"], BIBLIOGRAPHY, "bibliographic description")
    if has_capture:
        capture = value["capture"]
        fields(capture, {"kind", "original", "span"}, "reading capture")
        revision(capture["original"])
        if imported or capture["kind"] not in ("excerpt", "transcription"):
            raise ValueError("Invalid reading capture")
        if capture["kind"] == "transcription":
            if capture["span"] is not None or Path(s["path"]).suffix.lower() != ".pdf":
                raise ValueError("A PDF transcription requires a page locator")
            if not s["bibliography"].get("locator"):
                raise ValueError("A PDF transcription requires a page locator")
        else:
            window = capture["span"]
            fields(window, SPAN_FIELDS, "original chapter range")
            if window["source_revision"] != capture["original"] or any(
                type(window[key]) is not int or window[key] < (1 if key.endswith("line") else 0)
                for key in SPAN_FIELDS - {"source_revision"}
            ):
                raise ValueError("Invalid original chapter range")
            if (window["start_line"], window["start_col"]) >= (window["end_line"], window["end_col"]):
                raise ValueError("Invalid original chapter range")

    if s["authorship"] not in ("unknown", "human", "ai_generated", "ai_assisted"):
        raise ValueError("Unknown source authorship description")
    for key, val in s["bibliography"].items():
        text(val, key, 4096, optional=True)
    ids = set()

    def unique(item):
        key = identity(item["id"])
        if key in ids:
            raise ValueError("Duplicate saved source item identity")
        ids.add(key)

    def notes(items):
        if not isinstance(items, list) or len(items) > 32:
            raise ValueError("At most 32 annotations per passage or whole source")
        for item in items:
            unique(item)
            note(item)

    def span(item):
        fields(item, SPAN_FIELDS, "source span")
        if item["source_revision"] != s["revision"]:
            raise ValueError("Selection revision differs from retained source")
        for key in ("start_line", "start_col", "end_line", "end_col"):
            if type(item[key]) is not int or item[key] < (1 if key.endswith("line") else 0):
                raise ValueError("Invalid source range")
        if (item["start_line"], item["start_col"]) >= (item["end_line"], item["end_col"]):
            raise ValueError("Invalid source range order")

    for key, limit in [
        ("regions", 128 if value.get("acquisition", {}).get("kind") == "source-plugin" else 64),
        ("contexts", 32),
        ("artifacts", 16),
    ]:
        if not isinstance(value[key], list) or len(value[key]) > limit:
            raise ValueError(f"At most {limit} {key} per saved source")
    for region in value["regions"]:
        fields(region, {"id", "title", "level", "span", "statement", "collapsed", "annotations"}, "passage")
        unique(region)
        text(region["title"], "passage title", 1024)
        span(region["span"])
        if region["level"] not in LEVELS or type(region["collapsed"]) is not bool:
            raise ValueError("Invalid passage reading level or visibility")
        if region["statement"] is not None:
            fields(region["statement"], {"kind", "span"}, "selected statement")
            if region["statement"]["kind"] not in ("source_statement", "declaration_statement"):
                raise ValueError("Invalid statement kind")
            span(region["statement"]["span"])
        notes(region["annotations"])
    notes(value["annotations"])
    for item in value["contexts"]:
        fields(item, {"id", "kind", "label", "span"}, "context selection")
        unique(item)
        span(item["span"])
        text(item["label"], "context label", 1024)
        if item["kind"] not in CONTEXT_KINDS:
            raise ValueError("Invalid context selection kind")
    region_ids = {r["id"] for r in value["regions"]}
    for item in value["artifacts"]:
        fields(item, {"id", "path", "revision", "kind", "label", "region", "selector", "captured_at"}, "artifact reference")
        unique(item)
        local_path(item["path"])
        revision(item["revision"])
        text(item["label"], "artifact label", 1024)
        text(item["captured_at"], "recording time", 128)
        if item["kind"] not in ("goal_context", "supporting_artifact", "declaration_statement"):
            raise ValueError("Invalid supplied artifact kind")
        if item["region"] is not None and item["region"] not in region_ids:
            raise ValueError("Artifact refers to an unknown passage")
        if item["selector"] is not None and (type(item["selector"]) is not int or not 0 <= item["selector"] < 256):
            raise ValueError("Invalid recorded snapshot selector")
    if imported:
        acquisition = value["acquisition"]
        fields(acquisition, {"kind", "artifact"}, "source acquisition")
        if acquisition["kind"] not in ("stacks-section", "kerodon-section", "source-plugin"):
            raise ValueError("Unsupported source acquisition")
        identity(acquisition["artifact"])
        if not any(
            a["id"] == acquisition["artifact"] and a["kind"] == "supporting_artifact" and a["region"] is None
            for a in value["artifacts"]
        ):
            raise ValueError("Retained source acquisition metadata is missing")
    return value


def goal_entries(raw):
    """Read supplied goal strings, not Lean syntax or inference dependencies."""
    try:
        data = strict_json(raw)
    except ValueError:
        return []
    if not isinstance(data, list) or len(data) > 256:
        return []
    result = []
    for index, item in enumerate(data):
        if not isinstance(item, dict) or not isinstance(item.get("result"), dict):
            continue
        goals = item["result"].get("goals")
        if not isinstance(goals, list) or not goals or len(goals) > 64 or any(not isinstance(g, str) for g in goals):
            continue
        if sum(len(g.encode("utf-8")) for g in goals) > 65536:
            continue
        result.append({"index": index, "label": text(item.get("label", str(index + 1)), "snapshot label", 1024), "goals": goals})
    return result
