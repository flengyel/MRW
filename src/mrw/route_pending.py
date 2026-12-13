"""Durable, unchecked route requests; completion is derived from exact results."""

from __future__ import annotations

from .local_files import read_bounded
from .mutable_files import file_lock, private_directory, sync_directory
from .private_persistence import persist_private_new
from .publication_guard import publication_guard
from .route_materials_store import bind_intent
from .route_schema import (
    HEX,
    MAX_BYTES,
    MAX_RECORD,
    TEMP,
    digest,
    effective_request,
    encode,
    exact_keys,
    origin,
    parse_request,
)
from .route_store import lineage_depth, list_records, read_record, view
from .route_store_io import base, entries, storage_size
from .workspace import strict_json


def intents(store, project):
    for p in entries(base(store) / "pending"):
        raw = read_bounded(p, 2 * 1024 * 1024, "unfinished context")
        if digest(raw) != p.stem:
            raise ValueError("Unfinished context bytes changed")
        item = strict_json(raw)
        keys = {"schema", "version", "project_root", "request", "origin"}
        exact_keys(item, keys | ({"material"} if "material" in item else set()), "unfinished context")
        if item["schema"] != "mrw.route-intent" or type(item["version"]) is not int or item["version"] != 1:
            raise ValueError("Unsupported unfinished context")
        if item["project_root"] != project:
            raise ValueError("Unfinished context belongs to another workspace")
        parse_request(encode(item["request"]))
        origin(item["origin"])
        if "material" in item:
            bind_intent(store, project, item["material"], item["request"], item["origin"])
        yield p.stem, item


def validate_parent(store, project, request):
    if not request["withdrawal"]:
        return
    revision = request["withdrawal"]["predecessor"]
    parent = read_record(store, revision)
    if parent["project_root"] != project:
        raise ValueError("Wrong predecessor workspace")
    prior = effective_request(parent)
    for k in ("profile", "context", "claims", "sources", "admissions", "goal", "limits"):
        if request[k] != prior[k]:
            raise ValueError("Unfinished successor changed its exact predecessor")
    lineage_depth(store, revision)


def catalog(store, project):
    completed = {}
    for revision, record in list_records(store, project):
        key = record["request"]["id"]
        if key in completed:
            raise ValueError("Conflicting completed request identities")
        completed[key] = (revision, digest(encode(record["request"])))
    seen = set()
    for revision, item in intents(store, project):
        key = item["request"]["id"]
        if key in seen:
            raise ValueError("Conflicting unfinished request identities")
        seen.add(key)
        validate_parent(store, project, item["request"])
        result = completed.get(key)
        if result and result[1] != digest(encode(item["request"])):
            raise ValueError("Completed result differs from its unfinished context")
        yield revision, item, result[0] if result else None


def stage(store, project, request, location, material=None):
    request = parse_request(encode(request))
    location = origin(location)
    folder = base(store)
    if material is not None:
        bind_intent(store, project, material, request, location)
    with publication_guard(folder / "pending/context.json"):
        private_directory(folder)
        with file_lock(folder, folder.parent / "route-locks"):
            # Reuse the first captured origin, even when retry starts elsewhere.
            count = 0
            for revision, item, result in catalog(folder, project):
                count += 1
                if item["request"]["id"] == request["id"]:
                    if item["request"] != request:
                        raise ValueError("Request identity was reused for different unfinished work")
                    sync_directory(folder / "pending")
                    return dict(intent=revision, origin=item["origin"], **({"material": item["material"]} if "material" in item else {}))
            validate_parent(folder, project, request)
            for _revision, record in list_records(folder, project):
                if record["request"]["id"] == request["id"] and record["request"] != request:
                    raise ValueError("Request identity was reused for different completed work")
            if count >= 128:
                raise ValueError("Unfinished context store reached its 128-record limit; existing work is preserved")
            item = dict(schema="mrw.route-intent", version=1, project_root=project, request=request, origin=location)
            if material is not None:
                item["material"] = material
            raw = encode(item)
            size = storage_size(folder)
            if len(raw) > 2 * 1024 * 1024:
                raise ValueError("Unfinished context exceeds its size limit")
            if size + len(raw) > MAX_BYTES:
                raise ValueError("Justification storage reached its 64-MiB limit; existing work is preserved")
            private_directory(folder / "pending")
            revision = digest(raw)
            persist_private_new(folder / "pending" / (revision + ".json"), raw, error_type=ValueError)
            return dict(intent=revision, origin=location, **({"material": material} if material else {}))


def resume(store, project, revision):
    if not isinstance(revision, str) or not HEX.fullmatch(revision):
        raise ValueError("Invalid unfinished context revision")
    for key, item, result in catalog(store, project):
        if key != revision:
            continue
        if result:
            return dict(
                result=with_origin(store, project, view(result, read_record(store, result))),
                origin=item["origin"],
                **({"material": item["material"]} if "material" in item else {}),
            )
        material = source_material(store, project, item["request"])
        return dict(
            request=item["request"],
            origin=item["origin"],
            intent=revision,
            **({"material": material} if material else {}),
        )
    raise ValueError("The saved unfinished context is unavailable; no replacement was guessed")


def with_origin(store, project, result):
    found = False
    for _revision, item in intents(store, project):
        if item["request"]["id"] != result["record"]["request"]["id"]:
            continue
        if found or item["request"] != result["record"]["request"]:
            raise ValueError("Result differs from its unfinished context")
        result["origin"] = item["origin"]
        found = True
        if "material" in item:
            result["material"] = item["material"]
    material = source_material(store, project, result["record"]["request"])
    if material:
        result["material"] = material
    return result


def source_material(store, project, request):
    indexed = {item["request"]["id"]: item.get("material") for _, item in intents(store, project)}
    for _ in range(16):
        if indexed.get(request["id"]):
            return indexed[request["id"]]
        w = request["withdrawal"]
        if not w:
            return None
        request = read_record(store, w["predecessor"])["request"]
    raise ValueError("Source proposal lineage limit")
