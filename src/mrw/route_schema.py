"""Pure schemas, canonical encoding, and validators for MRW route search."""

from __future__ import annotations

from copy import deepcopy
from datetime import datetime, timezone
from pathlib import Path
import re
from urllib.parse import urlsplit
from uuid import UUID, uuid4

from ._json import encode_json_line, find_unsafe_terminal_char, sha256_hex
from .justification_schema import (
    validate_admissions,
    validate_claims,
    validate_context,
    validate_formula,
    validate_profile,
)
from .local_files import read_bounded
from .workspace import strict_json

MAX_INPUT = 1024 * 1024
MAX_RECORD = 8 * 1024 * 1024
MAX_BYTES = 64 * 1024 * 1024
LIMITS = dict(rounds=4, routes=16, pairs=4096, nodes=64)
HEX = re.compile(r"[a-f0-9]{64}")
TEMP = re.compile(r"\.[a-f0-9]{64}\.json\.[a-z0-9_]{8}\.tmp")
REQUEST_KEYS = {
    "schema",
    "version",
    "id",
    "profile",
    "context",
    "claims",
    "sources",
    "admissions",
    "goal",
    "limits",
    "withdrawal",
}


def encode(value):
    return encode_json_line(value)


def digest(raw):
    return sha256_hex(raw)


def text(value, limit=1024):
    if (
        not isinstance(value, str)
        or not value
        or len(value.encode("utf-8")) > limit
        or find_unsafe_terminal_char(value) is not None
    ):
        raise ValueError("Invalid route identifier or display label")
    return value


def identifier(value):
    if not isinstance(value, str) or str(UUID(value)) != value:
        raise ValueError("Invalid route request ID")
    return value


def exact_keys(value, keys, label):
    if not isinstance(value, dict) or set(value) != set(keys):
        raise ValueError("Invalid " + label + " fields")


def bounded_tree(value):
    pending = [(value, 0)]
    count = 0
    while pending:
        item, depth = pending.pop()
        count += 1
        if depth > 48 or count > 60000:
            raise ValueError("Route metadata nesting/size limit")
        if isinstance(item, dict):
            pending.extend((v, depth + 1) for v in item.values())
        elif isinstance(item, list):
            pending.extend((v, depth + 1) for v in item)


def validate_sources(sources):
    if not isinstance(sources, list) or not sources or len(sources) > 32:
        raise ValueError("Choose at most 32 retained sources")
    seen = {}
    total = 0
    for s in sources:
        exact_keys(s, {"id", "title", "reference", "source_revision", "sha256", "text"}, "source snapshot")
        for key in ("id", "title", "reference"):
            text(s[key])
        if s["id"] in seen:
            raise ValueError("Duplicate source ID")
        if not isinstance(s["text"], str) or not s["text"].strip():
            raise ValueError("Empty retained source")
        source_bytes = s["text"].encode("utf-8")
        total += len(source_bytes)
        if len(source_bytes) > 128 * 1024 or total > 256 * 1024:
            raise ValueError("Retained source text limit")
        if (
            not isinstance(s["source_revision"], str)
            or not HEX.fullmatch(s["source_revision"])
            or s["sha256"] != digest(source_bytes)
        ):
            raise ValueError("Retained source text or revision hash changed")
        seen[s["id"]] = s
    return seen


def origin(value, initial=True):
    if value is None:
        return None
    required = {"uri", "revision", "start", "end"}
    if not isinstance(value, dict) or not required <= set(value) or set(value) - required - {"invalid", "initial"}:
        raise ValueError("Invalid originating document location")
    if not isinstance(value["revision"], str) or not HEX.fullmatch(value["revision"]):
        raise ValueError("Invalid origin revision")
    if any(type(value[k]) is not int for k in ("start", "end")) or not 0 <= value["start"] <= value["end"] <= 2**53 - 1:
        raise ValueError("Invalid origin range")
    if "invalid" in value and type(value["invalid"]) is not bool:
        raise ValueError("Invalid origin status")
    if "initial" in value:
        if not initial or value["initial"] is None:
            raise ValueError("Invalid initial origin")
        exact_keys(value["initial"], {"revision", "start", "end"}, "initial origin range")
        origin(dict(uri=value["uri"], **value["initial"]), False)
    uri = value["uri"]
    if isinstance(uri, str):
        if any(c in uri for c in ("\x00", "\r", "\n")):
            raise ValueError("Invalid origin URI")
        parsed = urlsplit(uri)
        if parsed.scheme != "file" or parsed.netloc not in ("", "localhost") or not parsed.path.startswith("/") or parsed.query or parsed.fragment:
            raise ValueError("Use a local originating document")
    elif isinstance(uri, dict):
        kind = uri.get("$mrwPath")
        keys = {"$mrwPath", "relative", "uri"} | ({"root"} if kind == "notes" else set())
        exact_keys(uri, keys, "relative origin")
        if kind not in ("workspace", "notes"):
            raise ValueError("Invalid origin root")
        rel = uri["relative"]
        if not isinstance(rel, str) or not rel or Path(rel).is_absolute() or any(p in ("", "..", ".") for p in rel.split("/")) or "\\" in rel:
            raise ValueError("Origin leaves its recorded root")
        if kind == "notes" and (
            not isinstance(uri["root"], str)
            or not Path(uri["root"]).is_absolute()
            or str(Path(uri["root"])) != uri["root"]
        ):
            raise ValueError("Invalid recorded notes root")
        exact_keys(uri["uri"], {"protocol", "host", "search", "hash"}, "origin URI")
        if uri["uri"] != {"protocol": "file:", "host": "", "search": "", "hash": ""}:
            raise ValueError("Invalid local origin URI")
    else:
        raise ValueError("Invalid origin URI")
    if len(encode(value)) > 16384:
        raise ValueError("Origin metadata exceeds its limit")
    return value


def parse_request(raw):
    if len(raw) > MAX_INPUT:
        raise ValueError("Route request exceeds 1 MiB")
    value = strict_json(raw)
    bounded_tree(value)
    exact_keys(value, REQUEST_KEYS, "route request")
    if value["schema"] != "mrw.route-request" or type(value["version"]) is not int or value["version"] != 1:
        raise ValueError("Unsupported route request")
    identifier(value["id"])
    profile = validate_profile(value["profile"], 1)
    expected = dict(
        system="J0",
        syntax_version="justification-syntax-v1",
        rule_version="j0-hilbert-v1",
        checker="MRW.Justification.checkCertificate",
        checker_version="justification-checker-v1",
        constant_specification=None,
    )
    if any(profile[k] != v for k, v in expected.items()):
        raise ValueError("Unsupported route profile")
    context = validate_context(value["context"])
    claims = validate_claims(value["claims"])
    admissions = validate_admissions(value["admissions"])
    validate_formula(value["goal"], "goal")
    if context["profile"] != profile["id"] or len(admissions) > 32 or not claims or len(claims) > 32:
        raise ValueError("Route profile/context or claim/admission count mismatch")
    active = context["admissions"]
    if len(active) != len(set(active)) or not set(active) <= {a["id"] for a in admissions}:
        raise ValueError("Context selects invalid or duplicate admission IDs")
    claim_by_id = {c["id"]: c for c in claims}
    for c in claims:
        if c["content_hash"] != {"algorithm": "sha256", "value": digest(c["assertion"].encode("utf-8"))}:
            raise ValueError("Claim assertion differs from its content hash")
    sources = value["sources"]
    seen = validate_sources(sources)
    for item in [*claims, *admissions]:
        refs = item.get("basis_refs", item.get("representation_refs"))
        # Explicit reader grounds may carry a rationale with no cited passage.
        for ref in refs:
            source = seen.get(ref["id"])
            if ref.get("kind") != "SourcePassage" or not source or ref.get("revision") != source["sha256"]:
                raise ValueError("Source reference differs from its retained passage")
    pending = [value["goal"], *(a["formula"] for a in admissions)]
    while pending:
        formula = pending.pop()
        if formula[0] == "atom":
            c = claim_by_id.get(formula[1]["id"])
            if c is None or c["content_hash"] != formula[1]["content_hash"]:
                raise ValueError("Formula atom differs from exact claim version")
        elif formula[0] == "implication":
            pending.extend(formula[1:])
        elif formula[0] == "reason":
            pending.append(formula[2])
    limits = value["limits"]
    exact_keys(limits, LIMITS, "route limits")
    if any(type(limits[k]) is not int or limits[k] < (0 if k == "rounds" else 1) or limits[k] > v for k, v in LIMITS.items()):
        raise ValueError("Unsupported retained-reader route limits")
    w = value["withdrawal"]
    if w is not None:
        exact_keys(w, {"predecessor", "predecessor_digest", "successor_id", "removed", "at", "actor", "rationale"}, "withdrawal")
        text(w["successor_id"])
        text(w["at"])
        text(w["rationale"])
        text(w["predecessor"])
        if w["predecessor"] != w["predecessor_digest"] or not HEX.fullmatch(w["predecessor_digest"]):
            raise ValueError("Invalid predecessor digest")
        removed = w["removed"]
        if not isinstance(removed, list) or not removed or len(removed) != len(set(removed)) or not set(removed) <= set(active):
            raise ValueError("Withdraw distinct active admission IDs")
        if w["successor_id"] == context["id"]:
            raise ValueError("Use a new successor context")
        if w["actor"] != {"kind": "person", "id": "local-reader"}:
            raise ValueError("Unsupported withdrawal actor")
    return value


def effective_request(record):
    value = deepcopy(record["request"])
    w = value["withdrawal"]
    if w:
        value["context"].update(
            id=w["successor_id"],
            predecessor=value["context"]["id"],
            admissions=[x for x in value["context"]["admissions"] if x not in w["removed"]],
            added=[],
            removed=w["removed"],
            change_kind="withdrawal",
            created_at=w["at"],
            created_by=w["actor"],
            rationale=w["rationale"],
        )
    value["withdrawal"] = None
    return value


def validate_output(value, request):
    exact_keys(value, {"schema", "version", "request_id", "request", "context", "goal", "routes", "statistics"}, "Lean route response")
    if (
        value["schema"] != "mrw.route-response"
        or value["version"] != 1
        or value["request_id"] != request["id"]
        or value["request"] != request
        or value["goal"] != request["goal"]
    ):
        raise ValueError("Lean output does not bind the exact request")
    effective = effective_request({"request": request})
    by_id = {a["id"]: a for a in request["admissions"]}
    c = effective["context"]
    expected = {"id": c["id"], "profile_id": c["profile"], "admissions": [{"id": i, "formula": by_id[i]["formula"]} for i in c["admissions"]]}
    if value["context"] != expected:
        raise ValueError("Lean context differs from selected admissions")
    if not isinstance(value["routes"], list) or len(value["routes"]) > request["limits"]["routes"]:
        raise ValueError("Route count limit")
    for route in value["routes"]:
        exact_keys(route, {"term", "claim", "admission_ids", "certificate"}, "route")
        if route["claim"] != request["goal"]:
            raise ValueError("Route has another goal")
        cert = route["certificate"]
        exact_keys(cert, {"conclusion", "nodes"}, "route certificate")
        if cert["conclusion"] != ["reason", route["term"], request["goal"]]:
            raise ValueError("Route conclusion binding mismatch")
        if not isinstance(cert["nodes"], list) or not 0 < len(cert["nodes"]) <= request["limits"]["nodes"]:
            raise ValueError("Certificate node limit")
        # This binds retained dependency metadata. Inference checking belongs to Lean.
        ids = []
        for index, node in enumerate(cert["nodes"]):
            exact_keys(node, {"index", "formula", "rule"}, "certificate node")
            if node["index"] != index:
                raise ValueError("Certificate index changed")
            if node["rule"].get("kind") == "premise":
                name = node["rule"].get("admission_id")
                if name not in c["admissions"] or node["formula"] != by_id[name]["formula"]:
                    raise ValueError("Certificate uses an unselected admission")
                if name not in ids:
                    ids.append(name)
        if ids != route["admission_ids"]:
            raise ValueError("Admission footprint differs from retained leaves")
    stats = value["statistics"]
    exact_keys(stats, {"known_routes", "attempted_pairs", "completed_rounds", "limits_hit"}, "statistics")
    for k, cap in [
        ("known_routes", request["limits"]["routes"]),
        ("attempted_pairs", request["limits"]["pairs"]),
        ("completed_rounds", request["limits"]["rounds"]),
    ]:
        if type(stats[k]) is not int or not 0 <= stats[k] <= cap:
            raise ValueError("Invalid search statistics")
    if not isinstance(stats["limits_hit"], list) or not set(stats["limits_hit"]) <= {"rounds", "routes", "pairs", "nodes"}:
        raise ValueError("Invalid search limit status")
    return value


def utc_now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def goal_label(request):
    goal = request["goal"]
    if goal[0] == "atom":
        return next(c["display_name"] for c in request["claims"] if c["id"] == goal[1]["id"])
    return "Selected claim"


def example(source_path):
    raw = read_bounded(Path(source_path), 256 * 1024, "Euclid walkthrough")
    body = raw.decode("utf-8")
    revision = digest(raw)
    titles = ["Euclid lemma", "Bézout argument", "Unique factorization argument"]
    chunks = [
        body.split("## Proof using", 1)[0],
        "## Proof using" + body.split("## Proof using", 1)[1].split("## Proof using", 1)[0],
        "## Proof using" + body.split("## Proof using", 2)[2].split("## What the engine", 1)[0],
    ]
    sources = [
        dict(
            id="euclid:" + str(i),
            title=title,
            reference="mrw-example:euclid-lemma#" + str(i),
            source_revision=revision,
            sha256=digest(chunk.encode()),
            text=chunk,
        )
        for i, (title, chunk) in enumerate(zip(titles, chunks))
    ]
    refs = lambda i: [dict(kind="SourcePassage", id=sources[i]["id"], revision=sources[i]["sha256"])]
    assertions = [
        ("euclid-lemma", "Euclid lemma", "For natural numbers p, a, b, if p is prime and p divides a*b, then p divides a or p divides b.", 0),
        ("bezout", "Bézout identity", "For coprime integers x,y there exist integers u,v with u*x+v*y=1.", 1),
        ("factorization", "Unique prime factorization", "Every positive integer has a prime factorization, unique up to permutation (the factorization of 1 is empty).", 2),
    ]
    claims = [
        dict(
            id=id,
            display_name=title,
            assertion=assertion,
            description="Supplied Euclid walkthrough assertion; arithmetic not checked in this run.",
            content_hash={"algorithm": "sha256", "value": digest(assertion.encode())},
            representation_refs=refs(i),
        )
        for id, title, assertion, i in assertions
    ]
    atoms = [["atom", {"id": c["id"], "content_hash": c["content_hash"]}] for c in claims]
    now = utc_now()
    actor = {"kind": "named_policy", "id": "MRW-Euclid-walkthrough-assumptions"}
    grounds = [
        ("bezout-theorem", "b", atoms[1], 1),
        ("bezout-proof-bridge", "c", ["implication", atoms[1], atoms[0]], 1),
        ("factorization-theorem", "u", atoms[2], 2),
        ("factorization-proof-bridge", "d", ["implication", atoms[2], atoms[0]], 2),
    ]
    admissions = [
        dict(
            id=id,
            formula=["reason", ["variable", t], f],
            admitted_by=actor,
            at=now,
            basis_refs=refs(i),
            rationale="Supplied assumption for the Euclid walkthrough, not a new arithmetic verification.",
            scope="Only conditional composition in this example context.",
            supersedes=None,
        )
        for id, t, f, i in grounds
    ]
    profile = dict(
        id="mrw-j0-routes-v1",
        system="J0",
        syntax_version="justification-syntax-v1",
        rule_version="j0-hilbert-v1",
        checker="MRW.Justification.checkCertificate",
        checker_version="justification-checker-v1",
        constant_specification=None,
    )
    request = dict(
        schema="mrw.route-request",
        version=1,
        id=str(uuid4()),
        profile=profile,
        context=dict(
            id=str(uuid4()),
            profile=profile["id"],
            admissions=[a["id"] for a in admissions],
            predecessor=None,
            added=[a["id"] for a in admissions],
            removed=[],
            change_kind="initial",
            created_at=now,
            created_by=actor,
            rationale="Explicit Euclid walkthrough assumptions; arithmetic proof checking is separate.",
        ),
        claims=claims,
        sources=sources,
        admissions=admissions,
        goal=atoms[0],
        limits=LIMITS.copy(),
        withdrawal=None,
    )
    return parse_request(encode(request))
