"""Reversible saved-copy removal; retained bytes and exact links stay owned in place."""

from __future__ import annotations

from uuid import uuid4

from .mutable_files import save_mutable
from .outline_primitives import encoded, now, revision
from .outline_view import EnrichedOutlineStore as OutlineStore
from .source_lifecycle_state import NAME, SCHEMA, require_active, status


def lifecycle_action(request):
    store = OutlineStore(request["store"], request["project_root"], request["id"])
    store.expect(request["revision"])
    current, previous = status(store)
    expected = request["status_revision"]
    if expected is not None:
        revision(expected)
    if current["revision"] != expected:
        raise ValueError("Saved source status changed; reopen the list before deleting or restoring")
    target = "trash" if request["method"] == "outline_trash" else "active"
    if current["state"] == target:
        raise ValueError("Saved source is already " + ("in Trash" if target == "trash" else "active"))
    value = dict(
        schema=SCHEMA,
        version=1,
        outline=store.id,
        source=store.state["source"]["revision"],
        state=target,
        transition=str(uuid4()),
        at=now(),
    )
    try:
        save_mutable(store.directory / NAME, encoded(value), previous=previous, lock_root=store.base / "locks")
    except (OSError, ValueError) as exc:
        return dict(blocked=True, write_error=str(exc))
    return dict(id=store.id, lifecycle=status(store)[0])
