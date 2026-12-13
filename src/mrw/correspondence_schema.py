"""Schemas, validators, verdict logic, and report view helpers for correspondence records."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
import re
from urllib.parse import unquote, urlsplit
from uuid import UUID

from ._json import encode_json_line as encode, sha256_hex as digest
from .local_files import read_bounded

ASPECTS = ("objects", "hypotheses", "quantifiers", "conclusion", "assumptions")
VERDICTS = {"matches", "lean_assumes_more", "lean_proves_less", "lean_stronger", "not_comparable"}
RESOLUTIONS = {"first_revised", "second_revised", "open"}
SORRY_REASON = "Unfinished Lean proof depends on sorryAx"
STAGES = ("blind", "saved", "facts", "revealed", "reconciled")
EVENTS = {"review": "reviews", "reading": "readings", "observation": "observations"}
LIMIT = 3 * 1024 * 1024
SOURCE_LIMIT = 1024 * 1024
REPORT_LIMIT = 512
TOTAL_LIMIT = 64 * 1024 * 1024
ENTRY_LIMIT = 2048
HEX = re.compile(r"[0-9a-f]{64}")
GIT = re.compile(r"[0-9a-f]{40}|[0-9a-f]{64}")
TEMPORARY = re.compile(r"\.[a-z0-9-]+\.json\.[a-z0-9_]+\.tmp")
COMMON = {"store", "project_root"}
FIELDS = {
    "correspondence_list": (set(), set()),
    "correspondence_review": ({"revision"}, set()),
    "correspondence_save": ({"source", "facts", "aspects", "reviewer"}, {"prior", "attribution", "verification"}),
    "correspondence_refresh": ({"revision", "facts"}, set()),
    "correspondence_reconstruction_begin": ({"review"}, set()),
    "correspondence_reconstruction_read": ({"id"}, {"revision"}),
    "correspondence_reconstruction_save": ({"id", "revision", "reconstruction", "reviewer"}, set()),
    "correspondence_reconstruction_reveal": ({"id", "revision"}, set()),
    "correspondence_reconstruction_reconcile": ({"id", "revision", "reconciliation"}, set()),
    "correspondence_report_build": ({"scope"}, set()),
    "correspondence_report_save": ({"scope"}, {"expected"}),
    "correspondence_report_read": ({"id"}, set()),
    "correspondence_report_export": ({"id", "destination"}, set()),
    "correspondence_report_trash": ({"id", "revision"}, set()),
    "correspondence_report_restore": ({"id", "revision"}, set()),
    "correspondence_report_delete": ({"id", "revision"}, set()),
}
FIELDS = {name: (required | COMMON, optional) for name, (required, optional) in FIELDS.items()}
WRITE_METHODS = frozenset(FIELDS) - {
    "correspondence_list",
    "correspondence_review",
    "correspondence_reconstruction_read",
    "correspondence_report_build",
    "correspondence_report_read",
    "correspondence_report_export",
}


def now():
    return datetime.now(timezone.utc).isoformat(timespec="microseconds").replace("+00:00", "Z")


def check_keys(value, required, optional=()):
    if not isinstance(value, dict) or not required <= value.keys() or value.keys() - required - set(optional):
        raise ValueError("Invalid correspondence record fields")


def string(value, name, limit=4096, *, multiline=False):
    if not isinstance(value, str) or not value.strip() or len(value.encode("utf-8")) > limit:
        raise ValueError(f"Invalid or oversized {name}")
    if any(ord(char) < 32 and (not multiline or char not in "\t\n\r") for char in value):
        raise ValueError(f"Invalid control character in {name}")
    return value


def revision(value, pattern=HEX):
    if not isinstance(value, str) or not pattern.fullmatch(value):
        raise ValueError("Invalid correspondence revision")
    return value


def uuid(value):
    if not isinstance(value, str) or str(UUID(value)) != value:
        raise ValueError("Invalid correspondence identity")
    return value


def absolute(value):
    path = Path(string(value, "local path"))
    if not path.is_absolute() or str(path) != value or ".." in path.parts:
        raise ValueError("Use a canonical absolute path")
    return path


def local_path(value):
    uri = urlsplit(value)
    if uri.scheme == "file" and not uri.netloc and not uri.query and not uri.fragment:
        return absolute(unquote(uri.path))
    return None


def utf16_span(text, start, end):
    if type(start) is not int or type(end) is not int or not 0 <= start < end:
        raise ValueError("Choose a nonempty forward manuscript passage")
    units = text.encode("utf-16-le")
    if 2 * end > len(units):
        raise ValueError("Manuscript passage is outside the captured revision")
    try:
        before = units[: 2 * start].decode("utf-16-le")
        passage = units[2 * start : 2 * end].decode("utf-16-le")
    except UnicodeDecodeError as exc:
        raise ValueError("Manuscript passage divides a Unicode character") from exc
    return before, passage


def source_snapshot(source):
    check_keys(source, {"title", "uri", "revision", "text", "language", "start", "end"}, {"label", "reference"})
    string(source["title"], "manuscript title", 512)
    if "label" in source:
        string(source["label"], "passage label", 512)
    uri = urlsplit(string(source["uri"], "manuscript URI"))
    if uri.scheme == "mrw-outline":
        from .outline_references import parse_reference

        target = parse_reference(source["uri"])
        if target["span"] is not None or target["source"] != source["revision"]:
            raise ValueError("Saved manuscript URI must pin this whole source revision")
    elif uri.scheme not in ("file", "https") or (uri.scheme == "file" and local_path(source["uri"]) is None):
        raise ValueError("Use a local document, retained source, or an HTTPS manuscript reference")
    if uri.scheme == "https" and (not uri.hostname or uri.username or uri.password):
        raise ValueError("Use an HTTPS manuscript reference without credentials")
    string(source["language"], "manuscript language", 64)
    raw = string(source["text"], "manuscript", SOURCE_LIMIT, multiline=True)
    if digest(raw.encode("utf-8")) != revision(source["revision"]):
        raise ValueError("Manuscript bytes differ from the captured revision")
    before, passage = utf16_span(raw, source["start"], source["end"])
    string(passage, "manuscript passage", 256 * 1024, multiline=True)
    if "reference" in source:
        from .outline_references import parse_reference

        reference = parse_reference(source["reference"])

        def point(prefix):
            lines = re.split(r"\r\n|[\r\n]", prefix.removeprefix("\ufeff"))
            return len(lines), len(lines[-1])

        start_line, start_col = point(before)
        end_line, end_col = point(before + passage)
        span = dict(
            source_revision=source["revision"],
            start_line=start_line,
            start_col=start_col,
            end_line=end_line,
            end_col=end_col,
        )
        if reference["source"] != source["revision"] or reference["span"] != span:
            raise ValueError("Retained reference differs from the manuscript revision or its exact passage")
    return passage


def receipt(value):
    check_keys(value, {"uri", "revision", "title", "text"})
    string(value["title"], "verification receipt title", 512)
    if local_path(string(value["uri"], "verification receipt URI")) is None:
        raise ValueError("Choose a retained local verification receipt")
    if digest(string(value["text"], "verification receipt", 256 * 1024, multiline=True).encode()) != revision(value["revision"]):
        raise ValueError("Verification receipt differs from its revision")


def validate_facts(value, *, allow_missing=False):
    from .lean_correspondence import validate

    validate(value)
    if value.get("missing") and not allow_missing:
        raise ValueError("Read an available Lean declaration before saving a review")
    return value


def judgments(value):
    check_keys(value, set(ASPECTS))
    for aspect in ASPECTS:
        item = value[aspect]
        check_keys(item, {"verdict", "reason"})
        if item["verdict"] not in VERDICTS:
            raise ValueError("Choose a verdict for each correspondence aspect")
        string(item["reason"], "reason for " + aspect, multiline=True)
    return value


def aspect_decision(aspects):
    verdicts = {item["verdict"] for item in aspects.values()}
    if "not_comparable" in verdicts:
        return None, [{"kind": "manuscript_vs_formalization", "reason": "Incomparable aspect"}]
    if verdicts & {"lean_assumes_more", "lean_proves_less"}:
        return "weakens", [{"kind": "manuscript_vs_formalization", "reason": "Lean assumes more or proves less"}]
    if "lean_stronger" in verdicts:
        return "strengthens", []
    return "formalizes", []


def decision(aspects, facts):
    kind, found = aspect_decision(aspects)
    if "sorryAx" in facts["axiom_dependencies"]:
        found.append({"kind": "manuscript_vs_formalization", "reason": SORRY_REASON})
        return None, found
    return kind, found


def subject(facts):
    return facts["project"], facts["module"], facts["declaration"]


def manuscript_status(source):
    path = local_path(source["uri"])
    if path is None:
        return "unavailable"
    try:
        if path.resolve() != path:
            return "unavailable"
        raw = read_bounded(path, SOURCE_LIMIT, "current manuscript")
    except (OSError, ValueError, RuntimeError):
        return "unavailable"
    # VS Code text documents remove a leading UTF-8 BOM.
    return "current" if source["revision"] in (digest(raw), digest(raw.removeprefix(b"\xef\xbb\xbf"))) else "changed"


def lean_status(facts):
    from .lean_correspondence import status

    return status(facts)["state"]


def comparison(prior, facts):
    if facts.get("missing"):
        return "declaration_missing"
    if prior["declaration_type"] != facts["declaration_type"] or set(prior["axiom_dependencies"]) != set(facts["axiom_dependencies"]):
        return "signature_changed"
    return "same_signature"


def validate_review(record, *, allow_legacy=False):
    passage = source_snapshot(record["source"])
    facts, aspects = validate_facts(record["facts"]), judgments(record["aspects"])
    string(record["reviewer"], "reviewer", 512)
    if record["kind"] != decision(aspects, facts)[0]:
        # 0.23.63 applied these two aspect verdicts before the sorryAx check.
        legacy_kind = aspect_decision(aspects)[0]
        if not (
            allow_legacy
            and "sorryAx" in facts["axiom_dependencies"]
            and legacy_kind in ("weakens", "strengthens")
            and record["kind"] == legacy_kind
        ):
            raise ValueError("Saved correspondence verdict differs from the exact aspect judgments")
    if record["prior"] is not None:
        revision(record["prior"])
    if record["attribution"] is not None:
        string(record["attribution"], "attribution", 512)
    if record["verification"] is not None:
        receipt(record["verification"])
    return passage


def reconstruction_text(value):
    check_keys(value, set(ASPECTS))
    for aspect in ASPECTS:
        string(value[aspect], "reconstruction of " + aspect, multiline=True)


def reconciliation_text(value):
    check_keys(value, set(), ASPECTS)
    for aspect, item in value.items():
        check_keys(item, {"resolution", "reason"})
        if item["resolution"] not in RESOLUTIONS:
            raise ValueError("Choose a reconciliation for " + aspect)
        string(item["reason"], "reconciliation of " + aspect, multiline=True)


def scope_fields(scope):
    check_keys(scope, {"source_uri", "source_revision", "lean_project", "lean_commit"}, {"results"})
    string(scope["source_uri"], "report manuscript URI")
    revision(scope["source_revision"])
    absolute(scope["lean_project"])
    revision(scope["lean_commit"], GIT)
    results = scope.get("results", [])
    if not isinstance(results, list) or len(results) > REPORT_LIMIT:
        raise ValueError("Report result inventory exceeds its limit")
    seen = set()
    for result in results:
        check_keys(result, {"title", "start", "end"})
        string(result["title"], "result title", 512)
        start, end = result["start"], result["end"]
        if type(start) is not int or type(end) is not int or not 0 <= start < end:
            raise ValueError("Report result must name an exact manuscript passage")
        if (start, end) in seen:
            raise ValueError("Duplicate result range in report inventory")
        seen.add((start, end))


def report_rows(rows):
    # Render the proof status from retained axioms. Keep the snapshot and its
    # digest intact, including when a report changes lifecycle state.
    def effective_review(review):
        if review is None or "sorryAx" not in review["axioms"]:
            return review
        unfinished = {"kind": "manuscript_vs_formalization", "reason": SORRY_REASON}
        found = review["discrepancies"]
        return dict(review, kind=None, discrepancies=found if unfinished in found else [*found, unfinished])

    return [
        dict(
            row,
            review=effective_review(row["review"]),
            alternatives=[effective_review(review) for review in row.get("alternatives", [])],
        )
        for row in rows
    ]


def report_view(record, raw, *, include_rows=True):
    base = dict(id=record["id"], revision=digest(raw), state=record["state"], at=record["at"])
    snapshot = record["snapshot"]
    if snapshot is None:
        return base
    return dict(base, scope=snapshot["scope"], rows=report_rows(snapshot["rows"]) if include_rows else [])
