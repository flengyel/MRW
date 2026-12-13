"""Immutable retained results and action router for the Lean route-search boundary.

Python validates bindings and publication; it never searches or checks an
inference. The existing artifact coordinator supplies relocation/generations.
"""

from __future__ import annotations

from pathlib import Path

from . import route_checker
from .local_files import read_bounded
from .mutable_files import file_lock, private_directory, sync_directory
from .private_persistence import persist_private_new
from .publication_guard import publication_guard
from .route_materials import action as material_action
from .route_pending import catalog, resume, stage, with_origin
from .route_schema import (
    HEX,
    LIMITS,
    MAX_INPUT,
    MAX_RECORD,
    REQUEST_KEYS,
    bounded_tree,
    digest,
    effective_request,
    encode,
    exact_keys,
    example,
    goal_label,
    identifier,
    parse_request,
    text,
    utc_now,
    validate_output,
    validate_sources,
)
from .route_store import _read_one, lineage_depth, list_records, read_record, successor, view
from .route_store_io import base, storage_size


def run(store, project_root, request, checker, *, engine=None):
    request = parse_request(encode(request))
    folder = base(store)
    active_engine = engine if engine is not None else route_checker.current_adapter()
    with publication_guard(folder / "result.json"):
        private_directory(folder)
        with file_lock(folder, folder.parent / "route-locks"):
            count = 0
            for revision, record in list_records(folder, project_root):
                count += 1
                if record["request"]["id"] == request["id"]:
                    if record["request"] != request:
                        raise ValueError("Request identity was reused for different work")
                    # Retry after an uncertain directory sync must establish durability.
                    sync_directory(folder)
                    return view(revision, record)
            if request["withdrawal"]:
                parent = read_record(folder, request["withdrawal"]["predecessor"])
                if parent["project_root"] != project_root:
                    raise ValueError("Wrong workspace project")
                prior = effective_request(parent)
                for key in ("profile", "context", "claims", "sources", "admissions", "goal", "limits"):
                    if request[key] != prior[key]:
                        raise ValueError("Successor request changed prior context or sources")
            if count >= 128:
                raise ValueError("Retained route store reached its 128-record limit; existing work is preserved")
            if request["withdrawal"]:
                lineage_depth(folder, request["withdrawal"]["predecessor"])
            response, verification = active_engine.execute(checker, request)
            validate_output(response, request)
            active_engine.verify_retained_record(verification, request, response)
            record = dict(
                schema="mrw.route-result",
                version=1,
                project_root=project_root,
                request=request,
                response=response,
                verification=verification,
            )
            raw = encode(record)
            if len(raw) > MAX_RECORD:
                raise ValueError("Retained route result exceeds 8 MiB")
            if storage_size(folder) + len(raw) > 64 * 1024 * 1024:
                raise ValueError("Retained route store reached its 64-MiB limit; existing work is preserved")
            revision = digest(raw)
            target = folder / (revision + ".json")
            persist_private_new(target, raw, error_type=ValueError)
            return view(revision, read_record(folder, revision))


def action(request):
    method = request["method"]
    if method == "route_example":
        return dict(request=example(Path(request["path"])))
    if method == "route_setup":
        return route_checker.setup(request["assets"], request["cache"])
    if method == "route_prepare":
        raw = read_bounded(Path(request["path"]), MAX_INPUT, "explicit route context")
        if "revision" in request and digest(raw) != request["revision"]:
            raise ValueError("The selected context changed; open it again")
        value = parse_request(raw)
        if value["withdrawal"] is not None:
            raise ValueError("Open a retained predecessor before withdrawing an admission")
        return dict(request=value)
    store = request["store"]
    project = Path(request["project_root"])
    if not project.is_absolute() or project.resolve() != project:
        raise ValueError("Use a canonical workspace project")
    project = str(project)
    if method.startswith("route_material_"):
        return material_action(store, project, request)
    if method == "route_stage":
        return stage(store, project, request["request"], request["origin"])
    if method == "route_pending":
        return dict(
            pending=[
                dict(intent=revision, goal=goal_label(item["request"]), request_id=item["request"]["id"])
                for revision, item, result in catalog(store, project)
                if result is None
            ]
        )
    if method == "route_resume":
        return resume(store, project, request["intent"])
    if method == "route_run":
        return with_origin(store, project, run(store, project, request["request"], request["cache"]))
    if method == "route_successor":
        return dict(request=successor(store, project, request["revision"], request["removed"], request["request_id"]))
    if method == "route_read":
        record = read_record(store, request["revision"])
        if record["project_root"] != project:
            raise ValueError("Retained result belongs to another workspace project")
        return with_origin(store, project, view(request["revision"], record))
    if method == "route_list":
        return dict(
            records=[
                dict(
                    revision=revision,
                    goal=goal_label(record["request"]),
                    checked=record["verification"]["checked_at"],
                    context=record["response"]["context"]["id"],
                    routes=len(record["response"]["routes"]),
                    predecessor=record["request"]["withdrawal"]["predecessor"] if record["request"]["withdrawal"] else None,
                )
                for revision, record in list_records(store, project)
            ]
        )
    raise ValueError("Unsupported justification action")
