"""Read-only comparison of a withdrawal successor against its immediate parent.

This module never modifies retained records, never invokes Lean, and never
alters verification digests. Invalid lineage or changed bindings raise
ValueError; structural route-list or bounded-search anomalies return an
explicit discrepancy report preserving both records' metadata.
"""

from __future__ import annotations

from copy import deepcopy

from .route_schema import HEX, effective_request, encode, exact_keys, parse_request, validate_output
from .route_store import read_record

_TOTAL_LIMIT_FLAGS = frozenset({"routes", "pairs"})


def _canonical_certificate(certificate):
    """Return canonical UTF-8 JSON bytes for structural certificate equality."""
    exact_keys(certificate, {"conclusion", "nodes"}, "route certificate")
    nodes = certificate["nodes"]
    if not isinstance(nodes, list) or not nodes:
        raise ValueError("Route certificate must contain at least one node")
    for idx, node in enumerate(nodes):
        exact_keys(node, {"index", "formula", "rule"}, "certificate node")
        if type(node["index"]) is not int or node["index"] != idx:
            raise ValueError("Certificate index mismatch")
        if not isinstance(node["rule"], dict) or not isinstance(node["rule"].get("kind"), str):
            raise ValueError("Invalid certificate rule")
    return encode(certificate)


def predict_withdrawal(routes, removed):
    """Predict affected and surviving earlier routes from validated admission_ids.

    Preserves the exact 1-based order of ``routes`` and keeps distinct proofs
    even when they share the same admission support.
    """
    if not isinstance(removed, list) or not removed or len(removed) != len(set(removed)):
        raise ValueError("Withdraw distinct active admission IDs")
    removed_set = set(removed)
    using_withdrawn = []
    predicted_survivors = []
    for index, route in enumerate(routes):
        admission_ids = route.get("admission_ids")
        if not isinstance(admission_ids, list):
            raise ValueError("Route is missing validated admission_ids")
        entry = dict(
            earlier_route=index + 1,
            term=deepcopy(route["term"]),
            admission_ids=list(admission_ids),
        )
        if any(aid in removed_set for aid in admission_ids):
            using_withdrawn.append(entry)
        else:
            predicted_survivors.append(entry)
    return dict(
        removed=list(removed),
        using_withdrawn=using_withdrawn,
        predicted_survivors=predicted_survivors,
    )


def _validate_record_shape(record, label):
    if not isinstance(record, dict):
        raise ValueError("Invalid " + label)
    exact_keys(record, {"schema", "version", "project_root", "request", "response", "verification"}, label)
    if record["schema"] != "mrw.route-result" or type(record["version"]) is not int or record["version"] != 1:
        raise ValueError("Unsupported " + label)
    request = parse_request(encode(record["request"]))
    validate_output(record["response"], request)
    return request


def compare_withdrawal(parent_revision, parent_record, child_revision, child_record):
    """Compare a validated withdrawal successor against its immediate validated parent.

    Raises ValueError if lineage, bindings, profile, goal, claims, sources,
    admissions, surviving admission order/formulas, or limits do not match.
    Returns a read-only comparison dictionary with ``status`` equal to
    ``"ok"`` or ``"discrepancy"``.
    """
    if not isinstance(parent_revision, str) or not HEX.fullmatch(parent_revision):
        raise ValueError("Invalid predecessor revision digest")
    if not isinstance(child_revision, str) or not HEX.fullmatch(child_revision):
        raise ValueError("Invalid successor revision digest")

    parent_req = _validate_record_shape(parent_record, "predecessor route result")
    child_req = _validate_record_shape(child_record, "successor route result")

    if parent_record["project_root"] != child_record["project_root"]:
        raise ValueError("Predecessor and successor belong to different workspace projects")

    withdrawal = child_req["withdrawal"]
    if withdrawal is None:
        raise ValueError("Child record is not a withdrawal successor")
    if withdrawal["predecessor"] != parent_revision or withdrawal["predecessor_digest"] != parent_revision:
        raise ValueError("Successor predecessor digest does not match supplied parent revision")

    parent_effective = effective_request(parent_record)
    child_effective = effective_request(child_record)

    if withdrawal["successor_id"] == parent_effective["context"]["id"]:
        raise ValueError("Successor must use a fresh context ID")

    for key in ("profile", "context", "claims", "sources", "admissions", "goal", "limits"):
        if encode(child_req[key]) != encode(parent_effective[key]):
            raise ValueError("Successor changed prior " + key)

    removed = list(withdrawal["removed"])
    removed_set = set(removed)

    parent_ctx_admissions = parent_record["response"]["context"]["admissions"]
    expected_surviving_ctx = [a for a in parent_ctx_admissions if a["id"] not in removed_set]
    child_ctx = child_record["response"]["context"]
    if (
        child_ctx["id"] != withdrawal["successor_id"]
        or child_ctx["profile_id"] != parent_effective["context"]["profile"]
        or encode(child_ctx["admissions"]) != encode(expected_surviving_ctx)
    ):
        raise ValueError("Successor context does not preserve surviving admissions in relative order")

    parent_routes = parent_record["response"]["routes"]
    child_routes = child_record["response"]["routes"]

    parent_stats = deepcopy(parent_record["response"]["statistics"])
    child_stats = deepcopy(child_record["response"]["statistics"])
    parent_limits_hit = list(parent_stats["limits_hit"])
    child_limits_hit = list(child_stats["limits_hit"])
    equality_required = not any(flag in _TOTAL_LIMIT_FLAGS for flag in parent_limits_hit)

    using_withdrawn = []
    predicted_survivors = []
    survivor_certs = []

    for idx, route in enumerate(parent_routes):
        cert_bytes = _canonical_certificate(route["certificate"])
        entry = dict(
            earlier_route=idx + 1,
            term=deepcopy(route["term"]),
            admission_ids=list(route["admission_ids"]),
        )
        if any(aid in removed_set for aid in route["admission_ids"]):
            using_withdrawn.append(entry)
        else:
            predicted_survivors.append(entry)
            survivor_certs.append(cert_bytes)

    child_certs = [_canonical_certificate(route["certificate"]) for route in child_routes]

    found_again = []
    discrepancy = None

    for i, expected_cert in enumerate(survivor_certs):
        expected_entry = predicted_survivors[i]
        if i >= len(child_certs):
            discrepancy = dict(
                kind="missing_survivor",
                first_differing_position=i,
                first_differing_route=i + 1,
                expected_earlier_route=expected_entry["earlier_route"],
                parent_route_count=len(parent_routes),
                child_route_count=len(child_routes),
                message=(
                    f"Discrepancy at position {i + 1}: expected surviving earlier Route "
                    f"{expected_entry['earlier_route']} is missing from the successor result."
                ),
            )
            break
        if child_certs[i] != expected_cert:
            reordered = (expected_cert in child_certs[i + 1 :]) or (child_certs[i] in survivor_certs[i + 1 :])
            kind = "reordered_survivor" if reordered else "altered_survivor"
            detail = "reordered survivor" if reordered else "altered survivor certificate"
            discrepancy = dict(
                kind=kind,
                first_differing_position=i,
                first_differing_route=i + 1,
                expected_earlier_route=expected_entry["earlier_route"],
                parent_route_count=len(parent_routes),
                child_route_count=len(child_routes),
                message=(
                    f"Discrepancy at position {i + 1}: successor Route {i + 1} does not "
                    f"structurally match surviving earlier Route {expected_entry['earlier_route']} ({detail})."
                ),
            )
            break
        found_again.append(
            dict(
                earlier_route=expected_entry["earlier_route"],
                current_route=i + 1,
                term=deepcopy(child_routes[i]["term"]),
                admission_ids=list(child_routes[i]["admission_ids"]),
            )
        )

    newly_found = []
    if discrepancy is None:
        extra = child_routes[len(survivor_certs) :]
        if extra and equality_required:
            pos = len(survivor_certs)
            discrepancy = dict(
                kind="unexpected_extension",
                first_differing_position=pos,
                first_differing_route=pos + 1,
                expected_earlier_route=None,
                parent_route_count=len(parent_routes),
                child_route_count=len(child_routes),
                message=(
                    f"Discrepancy at position {pos + 1}: successor returned {len(child_routes)} route(s) "
                    f"vs. {len(survivor_certs)} predicted survivor(s), although the earlier search hit "
                    f"neither routes nor pairs limits."
                ),
            )
        else:
            for offset, route in enumerate(extra):
                newly_found.append(
                    dict(
                        current_route=len(survivor_certs) + offset + 1,
                        term=deepcopy(route["term"]),
                        admission_ids=list(route["admission_ids"]),
                    )
                )

    return dict(
        status="discrepancy" if discrepancy is not None else "ok",
        predecessor_revision=parent_revision,
        successor_revision=child_revision,
        predecessor_context_id=parent_effective["context"]["id"],
        successor_context_id=child_effective["context"]["id"],
        removed=removed,
        limits=deepcopy(parent_effective["limits"]),
        parent_statistics=parent_stats,
        child_statistics=child_stats,
        parent_limits_hit=parent_limits_hit,
        child_limits_hit=child_limits_hit,
        equality_required=equality_required,
        using_withdrawn=using_withdrawn,
        predicted_survivors=predicted_survivors,
        found_again=found_again,
        newly_found=newly_found,
        discrepancy=discrepancy,
    )


def compare_stored(store, project_root, child_revision):
    """Read-only comparison of a stored successor against its immediate validated parent."""
    child_record = read_record(store, child_revision)
    if child_record["project_root"] != project_root:
        raise ValueError("Retained result belongs to another workspace project")
    withdrawal = child_record["request"]["withdrawal"]
    if withdrawal is None:
        return None
    parent_revision = withdrawal["predecessor"]
    parent_record = read_record(store, parent_revision)
    return compare_withdrawal(parent_revision, parent_record, child_revision, child_record)
