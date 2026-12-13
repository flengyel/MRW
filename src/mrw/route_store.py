"""Read-only content-addressed route result store and lineage validation."""

from __future__ import annotations

import re
import stat
from uuid import uuid4

from .local_files import read_bounded
from .route_checker import adapter_for_verification, verify_record_identity
from .route_schema import (
    HEX,
    MAX_RECORD,
    bounded_tree,
    digest,
    effective_request,
    encode,
    exact_keys,
    identifier,
    parse_request,
    utc_now,
    validate_output,
)
from .route_store_io import base
from .workspace import strict_json


def _read_one(store, revision):
    if not isinstance(revision, str) or not HEX.fullmatch(revision):
        raise ValueError("Invalid retained route revision")
    raw = read_bounded(base(store) / (revision + ".json"), MAX_RECORD, "retained route result")
    if digest(raw) != revision:
        raise ValueError("Retained route result changed")
    record = strict_json(raw)
    bounded_tree(record)
    exact_keys(record, {"schema", "version", "project_root", "request", "response", "verification"}, "retained result")
    if record["schema"] != "mrw.route-result" or record["version"] != 1:
        raise ValueError("Unsupported retained route result")
    request = parse_request(encode(record["request"]))
    validate_output(record["response"], request)
    adapter_for_verification(record["verification"]).verify_retained_record(
        record["verification"], request, record["response"]
    )
    return record


def read_record(store, revision):
    original = _read_one(store, revision)
    child = original
    seen = {revision}
    # Iterative validation retains at most the selected and current parent records.
    while child["request"]["withdrawal"]:
        w = child["request"]["withdrawal"]
        prior = w["predecessor"]
        if prior in seen or len(seen) >= 16:
            raise ValueError("Invalid/cyclic or overlong justification lineage")
        seen.add(prior)
        parent = _read_one(store, prior)
        if parent["project_root"] != original["project_root"]:
            raise ValueError("Predecessor belongs to another workspace")
        effective = effective_request(parent)
        for key in ("profile", "context", "claims", "sources", "admissions", "goal", "limits"):
            if child["request"][key] != effective[key]:
                raise ValueError("Successor does not preserve its exact predecessor context")
        child = parent
    return original


def lineage_depth(store, revision):
    depth = 0
    while revision:
        depth += 1
        if depth >= 16:
            raise ValueError("Justification lineage reached its 16-context limit; prior work is preserved")
        item = _read_one(store, revision)
        w = item["request"]["withdrawal"]
        revision = w["predecessor"] if w else None
    return depth


def list_records(store, project_root):
    folder = base(store)
    if not folder.exists():
        return
    if folder.is_symlink() or not folder.is_dir():
        raise ValueError("Invalid route store")
    files = list(folder.iterdir())
    if len(files) > 256:
        raise ValueError("Retained route listing exceeds its entry limit")
    total = 0
    count = 0
    for p in sorted(files):
        if p.name in ("pending", "preparations"):
            if p.is_symlink() or not p.is_dir():
                raise ValueError("Invalid unfinished context directory")
            continue
        # A stopped private publisher may leave an unpublished staging file.
        # Preserve it, but never present partial bytes as a checked result.
        metadata = p.lstat()
        if re.fullmatch(r"\.[a-f0-9]{64}\.json\.[a-z0-9_]{8}\.tmp", p.name):
            if not stat.S_ISREG(metadata.st_mode) or metadata.st_size > MAX_RECORD:
                raise ValueError("Invalid interrupted route staging entry")
            total += metadata.st_size
            if total > 64 * 1024 * 1024:
                raise ValueError("Route listing exceeds 64 MiB")
            continue
        count += 1
        if count > 128:
            raise ValueError("Retained route listing exceeds 128 records")
        if not p.is_file() or p.is_symlink() or not HEX.fullmatch(p.stem) or p.suffix != ".json":
            raise ValueError("Unrecognized retained route entry")
        total += p.stat().st_size
        if total > 64 * 1024 * 1024:
            raise ValueError("Route listing exceeds 64 MiB")
        record = read_record(folder, p.stem)
        if record["project_root"] != project_root:
            raise ValueError("Retained result belongs to another project")
        yield p.stem, record


def view(revision, record):
    return dict(
        revision=revision,
        record=record,
        effective=effective_request(record),
        checked=record["verification"]["checked_at"],
    )


def successor(store, project_root, revision, removed, request_id):
    identifier(request_id)
    parent = read_record(store, revision)
    if parent["project_root"] != project_root:
        raise ValueError("Wrong workspace project")
    lineage_depth(store, revision)
    value = effective_request(parent)
    value["id"] = request_id
    value["withdrawal"] = dict(
        predecessor=revision,
        predecessor_digest=revision,
        successor_id=str(uuid4()),
        removed=removed,
        at=utc_now(),
        actor={"kind": "person", "id": "local-reader"},
        rationale="Explicit withdrawal from this context; prior work is preserved.",
    )
    return parse_request(encode(value))
