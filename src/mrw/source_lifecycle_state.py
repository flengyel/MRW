"""Read-only saved-source Trash/active lifecycle status check."""

from __future__ import annotations

from hashlib import sha256

from .local_files import read_bounded
from .outline_primitives import fields, identity
from .workspace import strict_json

SCHEMA = "mrw.source-lifecycle"
NAME = "source-status.json"


def status(store):
    try:
        raw = read_bounded(store.directory / NAME, 4096, "saved source status")
    except FileNotFoundError:
        return dict(state="active", revision=None), None
    value = strict_json(raw)
    fields(value, {"schema", "version", "outline", "source", "state", "transition", "at"}, "saved source status")
    if (
        value["schema"] != SCHEMA
        or type(value["version"]) is not int
        or value["version"] != 1
        or value["outline"] != store.id
        or value["source"] != store.state["source"]["revision"]
        or value["state"] not in ("active", "trash")
    ):
        raise ValueError("Saved source status identity or version differs")
    identity(value["transition"])
    if not isinstance(value["at"], str) or len(value["at"]) > 64 or not value["at"]:
        raise ValueError("Invalid saved source transition date")
    return dict(state=value["state"], revision=sha256(raw).hexdigest()), raw


def require_active(store):
    if store.id and store.state and status(store)[0]["state"] == "trash":
        raise ValueError("Saved source is in Trash; restore it before editing or importing it again")
