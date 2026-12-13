"""Retained source selections and attributed inferences, before premise admission.

Facade combining pure preparation storage (route_materials_store) with
intent-acceptance coordination (route_pending).
"""

from __future__ import annotations

from copy import deepcopy
from uuid import uuid4

from .mutable_files import sync_directory
from .private_persistence import persist_private_new
from .route_materials_store import (
    KEYS,
    PROPOSAL_KEYS,
    REVIEW_KEYS,
    _binding,
    _one,
    bind_intent,
    check_proposal_lineage,
    compile_request,
    proposal,
    proposal_digest,
    read,
    records,
    save as _store_save,
    validate,
)
from .route_pending import intents, stage
from .route_schema import bounded_tree, exact_keys, text, utc_now
from .route_store_io import base
from .workspace import strict_json


def save(store, project, item):
    return _store_save(store, project, item, persist=persist_private_new)


def listing(store, project):
    # Keep bounded metadata only, not every selected document body.
    index = {}
    for revision, item in records(store, project):
        title = (
            next(c["title"] for c in item["review"]["claims"] if c["id"] == item["review"]["goal"])
            if item["review"]
            else item["sources"][0]["title"]
        )
        index[revision] = dict(
            parent=item["parent"],
            binding=_binding(item),
            title=title,
            version=item["version"],
            proposal=proposal_digest(item),
            origin=item["origin"],
        )
    parents = {item["parent"] for item in index.values()}
    accepted = {item.get("material") for _, item in intents(store, project)}
    for revision, item in index.items():
        key = revision
        seen = set()
        while key:
            if key in seen or len(seen) >= 32 or key not in index:
                raise ValueError("Invalid or overlong source preparation lineage")
            seen.add(key)
            current = index[key]
            if current["binding"] != item["binding"]:
                raise ValueError("A preparation changed its selected sources or Return location")
            key = current["parent"]
            if key in index:
                check_proposal_lineage(current, index[key])
        written = item["version"] == 2
        if revision not in parents and (written or revision not in accepted):
            yield dict(
                material_revision=revision,
                title=item["title"],
                proposed=item["proposal"] is not None,
                written=written,
                accepted=revision in accepted,
                origin=item["origin"],
            )


def action(store, project, request):
    method = request["method"]
    if method == "route_material_list":
        return dict(materials=list(listing(store, project)))
    if method == "route_material_read":
        return read(store, project, request["revision"])
    if method == "route_material_create":
        return save(
            store,
            project,
            dict(
                schema="mrw.route-material",
                version=1,
                id=str(uuid4()),
                parent=None,
                project_root=project,
                sources=request["sources"],
                origin=request["origin"],
                proposal=None,
                review=None,
            ),
        )
    prior = read(store, project, request["revision"])
    item = deepcopy(prior["material"])
    item["parent"] = request["revision"]
    if method == "route_material_write":
        review = request["review"]
        exact_keys(review, REVIEW_KEYS, "written inference")
        bounded_tree(review)
        reader = text(request["reader"], 240)
        written = dict(schema="mrw.grounds-proposal", version=1, source_set=item["id"], attribution=reader, **review)
        item.update(version=2, reader=dict(name=reader, at=utc_now()), review=written)
        return save(store, project, item)
    if method == "route_material_import":
        if item["version"] == 2:
            raise ValueError("Use a new source capture to import another proposal")
        supplied = request["proposal"]
        if not isinstance(supplied, str) or len(supplied.encode()) > 256 * 1024:
            raise ValueError("Proposal exceeds 256 KiB")
        value = strict_json(supplied.encode())
        bounded_tree(value)
        proposal(value, item)
        item.update(proposal=supplied, review=value)
        return save(store, project, item)
    if method == "route_material_edit":
        if item["version"] == 2:
            raise ValueError("Use the inference editor to save a new reader correction")
        review = item["review"]
        if review is None:
            raise ValueError("No claim summary to edit")
        claim = next((c for c in review["claims"] if c["id"] == request["claim"]), None)
        if claim is None or request["field"] not in ("title", "text"):
            raise ValueError("Choose an existing claim summary")
        claim[request["field"]] = request["value"]
        proposal(review, item)
        return save(store, project, item)
    if method == "route_material_accept":
        accepted = compile_request(prior["material"], request["selected"], str(uuid4()), utc_now())
        for revision, intent in intents(store, project):
            if intent.get("material") == request["revision"] and intent["request"]["context"]["admissions"] == accepted["context"]["admissions"]:
                sync_directory(base(store) / "pending")
                return dict(request=intent["request"], intent=revision, origin=intent["origin"], material=request["revision"])
        staged = stage(store, project, accepted, item["origin"], material=request["revision"])
        return dict(request=accepted, **staged)
    raise ValueError("Unsupported source preparation action")
