"""Assembled read-only outline view and enriched OutlineStore subclass."""

from __future__ import annotations

from copy import deepcopy
from hashlib import sha256

from .outline_primitives import MAX_WORK, goal_entries
from .outline_store import OutlineStore as BaseOutlineStore
from .published_sources import reader_configuration
from .reader_diagrams_view import enrich as diagram_view
from .source_lifecycle_state import status as lifecycle_status
from .source_snapshot import enrich as snapshot_enrich
from .source_spans import MAX_SOURCE, logical_text, ordinary_source, span_text


def render_outline_view(store):
    value = deepcopy(store.state)
    try:
        source = store.source()
        store.check_spans(value)
        value["retained_error"] = None
    except (OSError, ValueError) as exc:
        source = None
        value["retained_error"] = str(exc)
    try:
        capture = value.get("capture")
        if capture and capture["kind"] == "transcription":
            value["source_status"] = "reader transcription"
        elif capture:
            current = ordinary_source(value["source"]["path"], capture["original"], limit=MAX_WORK)
            if str(current.path) != value["source"]["path"]:
                raise ValueError("Source path was redirected")
            excerpt = span_text(current, capture["span"], MAX_SOURCE)
            if sha256(excerpt.encode()).hexdigest() != value["source"]["revision"]:
                raise ValueError("Original chapter no longer matches")
            value["source_status"] = "unchanged"
        else:
            current = ordinary_source(value["source"]["path"], value["source"]["revision"])
            if str(current.path) != value["source"]["path"]:
                raise ValueError("Source path was redirected")
            value["source_status"] = "unchanged"
    except FileNotFoundError:
        value["source_status"] = "missing"
    except (OSError, ValueError):
        value["source_status"] = "changed or unavailable"
    if source is not None and source.path.suffix.lower() == ".tex":
        # The offline preview reads macro definitions from this retained revision.
        value["tex_preview_source"] = logical_text(source)[:65536]
    for r in value["regions"]:
        r["argument_text"] = span_text(source, r["span"]) if source and not r["collapsed"] else None
        r["statement_text"] = span_text(source, r["statement"]["span"], 65536) if source and r["statement"] else None
    for c in value["contexts"]:
        c["text"] = span_text(source, c["span"], 65536) if source else None
    for a in value["artifacts"]:
        a["goals"], a["error"], a["entries"] = None, None, []
        try:
            raw = store.artifact(a)
            entries = goal_entries(raw)
            a["entries"] = [{k: e[k] for k in ("index", "label")} for e in entries]
            if a["kind"] == "goal_context":
                entry = next((e for e in entries if e["index"] == a["selector"]), None)
                if entry is None:
                    raise ValueError("Selected recorded goal/context is unavailable")
                a["goals"] = entry["goals"]
        except (OSError, ValueError) as exc:
            a["error"] = str(exc)
    snapshot_enrich(store, value)
    reader_configuration(value)
    diagram_view(store, value)
    return {"outline": value, "revision": store.revision, "blocked": False, "lifecycle": lifecycle_status(store)[0]}


class EnrichedOutlineStore(BaseOutlineStore):
    def publish(self, value, *, save_fn=None):
        blocked = self.publish_state(value, save_fn=save_fn)
        if blocked is not None:
            return blocked
        return self.view()

    def view(self):
        return render_outline_view(self)
