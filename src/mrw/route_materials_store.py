"""Pure retained source preparations store (pre-admission material captures).

Depends only on route_schema and route_store_io; never imports route_pending.
"""

from __future__ import annotations

from copy import deepcopy

from .local_files import read_bounded
from .mutable_files import file_lock, private_directory, sync_directory
from .private_persistence import persist_private_new
from .publication_guard import publication_guard
from .route_schema import (
    HEX,
    LIMITS,
    MAX_BYTES,
    bounded_tree,
    digest,
    encode,
    exact_keys,
    identifier,
    origin,
    parse_request,
    text,
    validate_sources,
)
from .route_store_io import base, entries, storage_size
from .workspace import strict_json

KEYS = {"schema", "version", "id", "parent", "project_root", "sources", "origin", "proposal", "review"}
REVIEW_KEYS = {"claims", "grounds", "goal"}
PROPOSAL_KEYS = REVIEW_KEYS | {"schema", "version", "source_set", "attribution"}


def proposal(value, material, *, reader_written=False):
    exact_keys(value, PROPOSAL_KEYS, "grounds proposal")
    if value["schema"] != "mrw.grounds-proposal" or type(value["version"]) is not int or value["version"] != 1:
        raise ValueError("Unsupported grounds proposal")
    if value["source_set"] != material["id"]:
        raise ValueError("Proposal belongs to another source selection")
    text(value["attribution"], 240)
    sources = {s["id"] for s in material["sources"]}

    def refs(ids):
        if (
            not isinstance(ids, list)
            or (not ids and not reader_written)
            or any(not isinstance(i, str) for i in ids)
            or len(set(ids)) != len(ids)
            or not set(ids) <= sources
        ):
            raise ValueError("Use distinct selected source IDs for each citation")

    claims = value["claims"]
    grounds = value["grounds"]
    if not isinstance(claims, list) or not 1 <= len(claims) <= 32 or not isinstance(grounds, list) or not 1 <= len(grounds) <= 32:
        raise ValueError("Use one to 32 claims and grounds")
    ids = set()
    for c in claims:
        exact_keys(c, {"id", "title", "text", "sources"}, "proposed claim")
        text(c["id"], 80)
        text(c["title"], 240)
        if not isinstance(c["text"], str) or not c["text"].strip() or len(c["text"].encode()) > 8192 or "\x00" in c["text"]:
            raise ValueError("Claim text must be nonempty and at most 8 KiB")
        refs(c["sources"])
        if c["id"] in ids:
            raise ValueError("Duplicate proposed claim")
        ids.add(c["id"])
    if not isinstance(value["goal"], str) or value["goal"] not in ids:
        raise ValueError("Choose a proposed claim as goal")
    seen = set()
    for g in grounds:
        exact_keys(g, {"id", "reason", "premises", "conclusion", "sources", "scope", "rationale"}, "proposed ground")
        for key in ("id", "reason"):
            text(g[key], 80)
        for key in ("scope", "rationale"):
            text(g[key], 2048)
        refs(g["sources"])
        if g["id"] in seen:
            raise ValueError("Duplicate proposed ground")
        seen.add(g["id"])
        if (
            not isinstance(g["premises"], list)
            or len(g["premises"]) > 8
            or any(not isinstance(i, str) or i not in ids for i in g["premises"])
            or not isinstance(g["conclusion"], str)
            or g["conclusion"] not in ids
        ):
            raise ValueError("Ground refers to an unknown claim or too many premises")
    return value


def validate(item, project):
    version = item.get("version") if isinstance(item, dict) else None
    if type(version) is not int or version not in (1, 2):
        raise ValueError("Unsupported source preparation")
    exact_keys(item, KEYS | ({"reader"} if version == 2 else set()), "source preparation")
    if item["schema"] != "mrw.route-material":
        raise ValueError("Unsupported source preparation")
    identifier(item["id"])
    if item["project_root"] != project:
        raise ValueError("Source preparation belongs to another workspace")
    validate_sources(item["sources"])
    origin(item["origin"])
    if item["parent"] is not None and (not isinstance(item["parent"], str) or not HEX.fullmatch(item["parent"])):
        raise ValueError("Invalid earlier preparation revision")
    supplied = None
    if item["proposal"] is not None:
        if not isinstance(item["proposal"], str) or len(item["proposal"].encode()) > 256 * 1024:
            raise ValueError("Proposal exceeds 256 KiB")
        supplied = strict_json(item["proposal"].encode())
        bounded_tree(supplied)
        proposal(supplied, item)
    if version == 2:
        if item["parent"] is None:
            raise ValueError("A written inference needs its captured source preparation")
        reader = item["reader"]
        exact_keys(reader, {"name", "at"}, "reader attribution")
        name = text(reader["name"], 240)
        if not name.strip():
            raise ValueError("Enter reader attribution")
        text(reader["at"], 32)
        reviewed = proposal(item["review"], item, reader_written=True)
        if reviewed["attribution"] != name:
            raise ValueError("Review attribution differs from its reader")
    elif supplied is None:
        if item["review"] is not None:
            raise ValueError("Review lacks a supplied proposal")
    else:
        proposal(item["review"], item)
        # Older reviews may change summaries and titles only.
        restored = deepcopy(item["review"])
        for c, original in zip(restored["claims"], supplied["claims"]):
            c.update(title=original["title"], text=original["text"])
        if restored != supplied:
            raise ValueError("Only claim titles and summaries may be corrected in this review")
    return item


def records(store, project):
    for p in entries(base(store) / "preparations"):
        raw = read_bounded(p, 1024 * 1024, "source preparation")
        if digest(raw) != p.stem:
            raise ValueError("Source preparation bytes changed")
        item = strict_json(raw)
        bounded_tree(item)
        validate(item, project)
        yield p.stem, item


def _one(store, project, revision):
    if not isinstance(revision, str) or not HEX.fullmatch(revision):
        raise ValueError("Invalid preparation revision")
    folder = base(store) / "preparations"
    if folder.is_symlink() or not folder.is_dir():
        raise ValueError("Invalid source preparation directory")
    path = folder / (revision + ".json")
    raw = read_bounded(path, 1024 * 1024, "source preparation")
    if digest(raw) != revision:
        raise ValueError("Source preparation bytes changed")
    item = strict_json(raw)
    bounded_tree(item)
    return validate(item, project)


def _binding(item):
    return digest(encode({k: item[k] for k in ("id", "sources", "origin")}))


def read(store, project, revision):
    # Only the selected lineage is read; unrelated source bodies are not pooled.
    item = _one(store, project, revision)
    binding = _binding(item)
    seen = {revision}
    current = item
    while current["parent"]:
        key = current["parent"]
        if key in seen or len(seen) >= 32:
            raise ValueError("Invalid or overlong source preparation lineage")
        seen.add(key)
        parent = _one(store, project, key)
        if _binding(parent) != binding:
            raise ValueError("A preparation changed its selected sources or Return location")
        check_proposal_lineage(current, parent)
        current = parent
    return dict(material=item, material_revision=revision)


def proposal_digest(item):
    return digest(item["proposal"].encode()) if item["proposal"] is not None else None


def check_proposal_lineage(child, parent):
    if child["version"] == 2 and child["proposal"] != parent["proposal"]:
        raise ValueError("A reader correction changed the supplied proposal")
    if parent["version"] == 2 and child["version"] != 2:
        raise ValueError("A preparation discarded the written inference")


def save(store, project, item, *, persist=persist_private_new):
    validate(item, project)
    raw = encode(item)
    if len(raw) > 1024 * 1024:
        raise ValueError("Source preparation exceeds 1 MiB")
    folder = base(store)
    with publication_guard(folder / "preparations/material.json"):
        private_directory(folder)
        with file_lock(folder, folder.parent / "route-locks"):
            if item["parent"]:
                lineage = item["parent"]
                depth = 0
                known = {key: value["parent"] for key, value in records(folder, project)}
                while lineage:
                    depth += 1
                    if depth >= 32 or lineage not in known:
                        raise ValueError("Preparation lineage limit; existing work is preserved")
                    lineage = known[lineage]
                parent = read(folder, project, item["parent"])["material"]
                if any(parent[k] != item[k] for k in ("id", "sources", "origin")):
                    raise ValueError("Selected sources or Return location changed")
                check_proposal_lineage(item, parent)
            revision = digest(raw)
            count = 0
            for key, previous in records(folder, project):
                count += 1
                # A retry after uncertain publication must keep the first
                # attributed revision even when the new timestamp differs.
                same_writing = (
                    item["version"] == 2
                    and previous["version"] == 2
                    and item == dict(previous, reader=dict(previous["reader"], at=item["reader"]["at"]))
                )
                if key == revision or same_writing:
                    sync_directory(folder / "preparations")
                    return dict(material=previous, material_revision=key)
            if count >= 128:
                raise ValueError("Preparation record limit; existing work is preserved")
            if storage_size(folder) + len(raw) > MAX_BYTES:
                raise ValueError("Justification storage limit; existing work is preserved")
            private_directory(folder / "preparations")
            persist(folder / "preparations" / (revision + ".json"), raw, error_type=ValueError)
            return dict(material=item, material_revision=revision)


def compile_request(item, selected, request_id, at):
    """Bind the reviewed text to atoms; construct only explicitly proposed arrows."""
    review = item["review"]
    if review is None:
        raise ValueError("Write an inference or import a proposal before admitting grounds")
    written = item["version"] == 2
    proposal(review, item, reader_written=written)
    if (
        not isinstance(selected, list)
        or not selected
        or any(not isinstance(i, str) for i in selected)
        or len(set(selected)) != len(selected)
        or not set(selected) <= {g["id"] for g in review["grounds"]}
    ):
        raise ValueError("Explicitly select distinct grounds to admit")
    refs = lambda ids: [
        dict(kind="SourcePassage", id=i, revision=next(s["sha256"] for s in item["sources"] if s["id"] == i))
        for i in ids
    ]
    description = "Claim in a reader-written inference." if written else "Reviewed summary of selected source text."
    claims = [
        dict(
            id=c["id"],
            display_name=c["title"],
            assertion=c["text"],
            description=description,
            content_hash=dict(algorithm="sha256", value=digest(c["text"].encode())),
            representation_refs=refs(c["sources"]),
        )
        for c in review["claims"]
    ]
    atoms = {c["id"]: ["atom", dict(id=c["id"], content_hash=c["content_hash"])] for c in claims}
    actor = dict(kind="person", id="local-reader")
    admissions = []
    for g in review["grounds"]:
        if g["id"] not in selected:
            continue
        formula = atoms[g["conclusion"]]
        for premise in reversed(g["premises"]):
            formula = ["implication", atoms[premise], formula]
        admissions.append(
            dict(
                id=g["id"],
                formula=["reason", ["variable", g["reason"]], formula],
                admitted_by=actor,
                at=at,
                basis_refs=refs(g["sources"]),
                rationale=g["rationale"],
                scope=g["scope"],
                supersedes=None,
            )
        )
    profile = dict(
        id="mrw-j0-routes-v1",
        system="J0",
        syntax_version="justification-syntax-v1",
        rule_version="j0-hilbert-v1",
        checker="MRW.Justification.checkCertificate",
        checker_version="justification-checker-v1",
        constant_specification=None,
    )
    active = [a["id"] for a in admissions]
    rationale = (
        "Reader admitted selected grounds from a written inference for conditional composition."
        if written
        else "Reader admitted selected proposed grounds for conditional composition."
    )
    return parse_request(
        encode(
            dict(
                schema="mrw.route-request",
                version=1,
                id=request_id,
                profile=profile,
                context=dict(
                    id=request_id,
                    profile=profile["id"],
                    admissions=active,
                    predecessor=None,
                    added=active,
                    removed=[],
                    change_kind="initial",
                    created_at=at,
                    created_by=actor,
                    rationale=rationale,
                ),
                claims=claims,
                sources=item["sources"],
                admissions=admissions,
                goal=atoms[review["goal"]],
                limits=LIMITS.copy(),
                withdrawal=None,
            )
        )
    )


def bind_intent(store, project, revision, request, location):
    item = read(store, project, revision)["material"]
    if location != item["origin"]:
        raise ValueError("Admission changed the captured Return location")
    expected = compile_request(item, request["context"]["admissions"], request["id"], request["context"]["created_at"])
    if request != expected:
        raise ValueError("Admission differs from its reviewed source proposal")
