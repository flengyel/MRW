"""Schemas, canonical serialization, and parsers for AI documentary warrants.

Pure data validation and projection/request serialization; never invokes Lean
or touches the filesystem.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
from typing import Mapping

from ._json import (
    DuplicateKeyError as _DuplicateKeyError,
    NonstandardJsonConstantError as _NonstandardJsonConstantError,
    encode_json_line,
    find_unsafe_terminal_char,
    freeze_json as _freeze,
    reject_duplicate_keys as _reject_duplicate_keys,
    reject_nonstandard_json_constant as _reject_nonstandard_json_constant,
    strict_json_loads,
    thaw_json as _thaw,
)
from .justification_schema import ValidatedBundle
from .model_projection import (
    DocumentaryClaimAtom,
    FinalizedModelCall,
    LosslessRepresentation,
    ModelProjectionError,
    extract_lossless_representation,
    make_model_produced_claim,
    parse_finalized_model_call,
)

PROJECTION_SCHEMA = "mrw.documentary-projection"
PROJECTION_SCHEMA_VERSION = 1
REQUEST_SCHEMA = "mrw.documentary-warrant-request"
REQUEST_SCHEMA_VERSION = 1
VERIFICATION_SCHEMA = "mrw.checker-verification"
VERIFICATION_SCHEMA_VERSION = 1
DOCUMENTARY_PROFILE_ID = "mrw-j0-ai-documentary-v1"
CHECKER = "MRW.Justification.checkCertificate"
CHECKER_REVISION = "justification-checker-v1"

_PROJECTION_KEYS = frozenset(
    {"schema", "schema_version", "model_call", "representation", "claim_atom_version"}
)
_REQUEST_KEYS = frozenset(
    {
        "schema",
        "schema_version",
        "fixture_id",
        "profile_id",
        "context_id",
        "admission_id",
        "admitted_by",
        "at",
        "checked_at",
        "basis_refs",
        "claim",
        "reason_variable",
        "rationale",
        "scope",
        "derivation_id",
    }
)
_CLAIM_KEYS = frozenset(
    {
        "id",
        "display_name",
        "assertion",
        "description",
        "representation_refs",
        "content_hash",
    }
)
_REFERENCE_KEYS = frozenset({"kind", "id", "revision"})
_ACTOR_KEYS = frozenset({"kind", "id"})
_VERIFICATION_KEYS = frozenset(
    {
        "id",
        "subject",
        "claim",
        "method",
        "status",
        "checker_revision",
        "environment",
        "profile",
        "context",
        "artifact_identity",
        "artifact_digest",
        "at",
    }
)
_PACKAGE_FILENAMES = (
    "projection.json",
    "request.json",
    "bundle.json",
    "verification.json",
)

JUSTIFICATION_BUNDLE_SCHEMA = "mrw.justification-bundle"
MAX_PROJECTION_BYTES = 4 * 1024 * 1024
MAX_REQUEST_BYTES = 1024 * 1024
MAX_BUNDLE_BYTES = 2 * 1024 * 1024
MAX_VERIFICATION_BYTES = 2 * 1024 * 1024


class DocumentaryWarrantError(ValueError):
    """Raised when the operational handoff cannot be trusted."""


def _encode(value: object) -> bytes:
    return encode_json_line(value)


def _parse_json(
    raw: bytes,
    description: str,
    *,
    max_bytes: int,
) -> dict[str, object]:
    return strict_json_loads(
        raw,
        description,
        max_bytes=max_bytes,
        error_type=DocumentaryWarrantError,
        require_object=True,
        max_depth=100,
    )


def _exact_keys(value: Mapping[str, object], expected: frozenset[str], path: str) -> None:
    actual = frozenset(value)
    if actual != expected:
        missing = ", ".join(sorted(expected - actual))
        extra = ", ".join(sorted(actual - expected))
        detail = "; ".join(
            part
            for part in (
                f"missing {missing}" if missing else "",
                f"unexpected {extra}" if extra else "",
            )
            if part
        )
        raise DocumentaryWarrantError(f"{path} has wrong fields: {detail}")


def _string(value: object, path: str) -> str:
    if not isinstance(value, str) or not value:
        raise DocumentaryWarrantError(f"{path} must be a non-empty string")
    unsafe = find_unsafe_terminal_char(value)
    if unsafe is not None:
        raise DocumentaryWarrantError(
            f"{path} contains unsafe terminal control U+{ord(unsafe):04X}"
        )
    return value


def _integer(value: object, path: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise DocumentaryWarrantError(f"{path} must be an integer")
    return value


def _timestamp(value: object, path: str) -> datetime:
    encoded = _string(value, path)
    try:
        parsed = datetime.strptime(encoded, "%Y-%m-%dT%H:%M:%SZ").replace(
            tzinfo=timezone.utc
        )
    except ValueError as exc:
        raise DocumentaryWarrantError(
            f"{path} must be canonical UTC YYYY-MM-DDTHH:MM:SSZ"
        ) from exc
    if parsed.strftime("%Y-%m-%dT%H:%M:%SZ") != encoded:
        raise DocumentaryWarrantError(
            f"{path} must be canonical UTC YYYY-MM-DDTHH:MM:SSZ"
        )
    return parsed


def _utc_timestamp(value: datetime) -> str:
    if value.tzinfo is None or value.utcoffset() is None:
        raise DocumentaryWarrantError("checker clock must return an aware datetime")
    normalized = value.astimezone(timezone.utc).replace(microsecond=0)
    return normalized.strftime("%Y-%m-%dT%H:%M:%SZ")


def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _digest(value: object, path: str) -> str:
    encoded = _string(value, path)
    if len(encoded) != 64 or any(character not in "0123456789abcdef" for character in encoded):
        raise DocumentaryWarrantError(f"{path} must be a lowercase SHA-256 digest")
    return encoded


def _object(value: object, path: str) -> dict[str, object]:
    if not isinstance(value, dict):
        raise DocumentaryWarrantError(f"{path} must be a JSON object")
    return value


def _array(value: object, path: str) -> list[object]:
    if not isinstance(value, list):
        raise DocumentaryWarrantError(f"{path} must be a JSON array")
    return value


def _reference(value: object, path: str) -> dict[str, object]:
    reference = _object(value, path)
    _exact_keys(reference, _REFERENCE_KEYS, path)
    _string(reference["kind"], f"{path}.kind")
    _string(reference["id"], f"{path}.id")
    _string(reference["revision"], f"{path}.revision")
    return reference


def _actor(value: object, path: str) -> dict[str, object]:
    actor = _object(value, path)
    _exact_keys(actor, _ACTOR_KEYS, path)
    kind = _string(actor["kind"], f"{path}.kind")
    if kind not in ("person", "named_policy"):
        raise DocumentaryWarrantError(
            f"{path}.kind must be person or named_policy"
        )
    _string(actor["id"], f"{path}.id")
    return actor


@dataclass(frozen=True)
class DocumentaryProjection:
    """The three existing records used by the operational checker handoff."""

    call: FinalizedModelCall
    representation: LosslessRepresentation
    claim: DocumentaryClaimAtom


@dataclass(frozen=True)
class CheckerRun:
    """One explicit checker process result with each stream captured once."""

    stdout: bytes
    stderr: bytes
    argv: tuple[str, ...]
    checker_identity: Mapping[str, object]


@dataclass(frozen=True)
class DocumentaryWarrantPackage:
    """A reloaded and validated runtime package."""

    path: Path
    projection: DocumentaryProjection
    request: Mapping[str, object]
    verification: Mapping[str, object]
    bundle: ValidatedBundle


def make_documentary_projection(
    call: FinalizedModelCall,
    representation: LosslessRepresentation,
    claim: DocumentaryClaimAtom,
) -> DocumentaryProjection:
    """Cross-check the three records without admitting or running anything."""

    expected = make_model_produced_claim(
        call,
        representation,
        claim_id=_string(claim.document.get("id"), "claim_atom_version.id"),
        display_name=_string(
            claim.document.get("display_name"),
            "claim_atom_version.display_name",
        ),
        description=_string(
            claim.document.get("description"),
            "claim_atom_version.description",
        ),
    )
    if _thaw(expected.document) != _thaw(claim.document):
        raise DocumentaryWarrantError(
            "claim_atom_version is not the canonical documentary claim for the response span"
        )
    return DocumentaryProjection(call, representation, claim)


def encode_documentary_projection(projection: DocumentaryProjection) -> bytes:
    """Serialize the operational projection; this performs no checker action."""

    checked = make_documentary_projection(
        projection.call,
        projection.representation,
        projection.claim,
    )
    encoded = _encode(
        {
            "schema": PROJECTION_SCHEMA,
            "schema_version": PROJECTION_SCHEMA_VERSION,
            "model_call": checked.call.document,
            "representation": checked.representation.document,
            "claim_atom_version": checked.claim.document,
        }
    )
    if len(encoded) > MAX_PROJECTION_BYTES:
        raise DocumentaryWarrantError(
            f"documentary projection exceeds the {MAX_PROJECTION_BYTES}-byte limit"
        )
    return encoded


def parse_documentary_projection(raw: bytes) -> DocumentaryProjection:
    """Parse and independently reconstruct the three projected records."""

    record = _parse_json(
        raw,
        "documentary projection",
        max_bytes=MAX_PROJECTION_BYTES,
    )
    _exact_keys(record, _PROJECTION_KEYS, "projection")
    if record["schema"] != PROJECTION_SCHEMA:
        raise DocumentaryWarrantError("projection.schema is not supported")
    if _integer(record["schema_version"], "projection.schema_version") != 1:
        raise DocumentaryWarrantError("projection.schema_version is not supported")

    try:
        call = parse_finalized_model_call(_encode(record["model_call"]))
        representation_record = _object(record["representation"], "projection.representation")
        provenance = _object(
            representation_record.get("provenance"),
            "projection.representation.provenance",
        )
        span = _object(
            provenance.get("response_span"),
            "projection.representation.provenance.response_span",
        )
        representation = extract_lossless_representation(
            call,
            representation_id=_string(
                representation_record.get("id"), "projection.representation.id"
            ),
            version=_string(
                representation_record.get("version"),
                "projection.representation.version",
            ),
            subject=_object(
                representation_record.get("subject"),
                "projection.representation.subject",
            ),
            kind=_string(
                representation_record.get("kind"),
                "projection.representation.kind",
            ),
            start_byte=_integer(
                span.get("start_byte"),
                "projection.representation.provenance.response_span.start_byte",
            ),
            end_byte=_integer(
                span.get("end_byte"),
                "projection.representation.provenance.response_span.end_byte",
            ),
        )
        if _thaw(representation.document) != representation_record:
            raise DocumentaryWarrantError(
                "projection.representation is not the canonical exact-span record"
            )
        claim_record = _object(record["claim_atom_version"], "projection.claim_atom_version")
        claim = make_model_produced_claim(
            call,
            representation,
            claim_id=_string(claim_record.get("id"), "projection.claim_atom_version.id"),
            display_name=_string(
                claim_record.get("display_name"),
                "projection.claim_atom_version.display_name",
            ),
            description=_string(
                claim_record.get("description"),
                "projection.claim_atom_version.description",
            ),
        )
    except ModelProjectionError as exc:
        raise DocumentaryWarrantError(str(exc)) from exc
    if _thaw(claim.document) != claim_record:
        raise DocumentaryWarrantError(
            "projection.claim_atom_version is not the canonical documentary claim"
        )
    return DocumentaryProjection(call, representation, claim)


def build_lean_request(
    projection: DocumentaryProjection,
    *,
    fixture_id: str,
    context_id: str,
    admission_id: str,
    admitted_by: Mapping[str, object],
    at: str,
    reason_variable: str,
    rationale: str,
    scope: str,
    derivation_id: str,
) -> bytes:
    """Create the explicit admission request consumed by the Lean executable."""

    checked = make_documentary_projection(
        projection.call,
        projection.representation,
        projection.claim,
    )
    actor = _actor(dict(admitted_by), "request.admitted_by")
    claim = _thaw(checked.claim.document)
    assert isinstance(claim, dict)
    claim_digest = _object(claim["content_hash"], "claim.content_hash")
    request = {
        "schema": REQUEST_SCHEMA,
        "schema_version": REQUEST_SCHEMA_VERSION,
        "fixture_id": _string(fixture_id, "request.fixture_id"),
        "profile_id": DOCUMENTARY_PROFILE_ID,
        "context_id": _string(context_id, "request.context_id"),
        "admission_id": _string(admission_id, "request.admission_id"),
        "admitted_by": actor,
        "at": _string(at, "request.at"),
        "checked_at": None,
        "basis_refs": [
            {
                "kind": "ModelCall",
                "id": checked.call.id,
                "revision": checked.call.raw_response_digest,
            },
            {
                "kind": "Representation",
                "id": checked.representation.id,
                "revision": checked.representation.content_hash,
            },
        ],
        "claim": {
            "id": claim["id"],
            "display_name": claim["display_name"],
            "assertion": claim["assertion"],
            "description": claim["description"],
            "representation_refs": claim["representation_refs"],
            "content_hash": _digest(
                claim_digest.get("value"), "claim.content_hash.value"
            ),
        },
        "reason_variable": _string(reason_variable, "request.reason_variable"),
        "rationale": _string(rationale, "request.rationale"),
        "scope": _string(scope, "request.scope"),
        "derivation_id": _string(derivation_id, "request.derivation_id"),
    }
    raw = _encode(request)
    parse_lean_request(raw, projection=checked)
    return raw


def parse_lean_request(
    raw: bytes,
    *,
    projection: DocumentaryProjection | None = None,
    require_checked: bool = False,
) -> Mapping[str, object]:
    """Parse the exact narrow transfer object accepted by Lean."""

    request = _parse_json(
        raw,
        "documentary warrant request",
        max_bytes=MAX_REQUEST_BYTES,
    )
    _exact_keys(request, _REQUEST_KEYS, "request")
    if request["schema"] != REQUEST_SCHEMA:
        raise DocumentaryWarrantError("request.schema is not supported")
    if _integer(request["schema_version"], "request.schema_version") != 1:
        raise DocumentaryWarrantError("request.schema_version is not supported")
    if request["profile_id"] != DOCUMENTARY_PROFILE_ID:
        raise DocumentaryWarrantError(
            f"request.profile_id must be {DOCUMENTARY_PROFILE_ID}"
        )
    for key in (
        "fixture_id",
        "context_id",
        "admission_id",
        "reason_variable",
        "rationale",
        "scope",
        "derivation_id",
    ):
        _string(request[key], f"request.{key}")
    admitted_at = _timestamp(request["at"], "request.at")
    checked_value = request["checked_at"]
    if checked_value is None:
        if require_checked:
            raise DocumentaryWarrantError(
                "request.checked_at must be set by check-documentary"
            )
    else:
        checked_at = _timestamp(checked_value, "request.checked_at")
        if checked_at < admitted_at:
            raise DocumentaryWarrantError(
                "request.checked_at must not precede request.at"
            )
    _actor(request["admitted_by"], "request.admitted_by")
    basis = _array(request["basis_refs"], "request.basis_refs")
    if len(basis) != 2:
        raise DocumentaryWarrantError(
            "request.basis_refs must contain exactly ModelCall and Representation"
        )
    call_reference = _reference(basis[0], "request.basis_refs[0]")
    representation_reference = _reference(basis[1], "request.basis_refs[1]")
    if call_reference["kind"] != "ModelCall" or representation_reference["kind"] != "Representation":
        raise DocumentaryWarrantError(
            "request.basis_refs must be ordered ModelCall then Representation"
        )
    _digest(call_reference["revision"], "request.basis_refs[0].revision")
    _digest(
        representation_reference["revision"],
        "request.basis_refs[1].revision",
    )

    claim = _object(request["claim"], "request.claim")
    _exact_keys(claim, _CLAIM_KEYS, "request.claim")
    for key in ("id", "display_name", "assertion", "description"):
        _string(claim[key], f"request.claim.{key}")
    _digest(claim["content_hash"], "request.claim.content_hash")
    claim_refs = _array(claim["representation_refs"], "request.claim.representation_refs")
    if len(claim_refs) != 1:
        raise DocumentaryWarrantError(
            "request.claim.representation_refs must contain exactly one Representation"
        )
    if _reference(claim_refs[0], "request.claim.representation_refs[0]") != representation_reference:
        raise DocumentaryWarrantError(
            "request.claim.representation_refs does not match request.basis_refs"
        )
    try:
        payload = json.loads(
            str(claim["assertion"]),
            object_pairs_hook=_reject_duplicate_keys,
            parse_constant=_reject_nonstandard_json_constant,
        )
    except (_DuplicateKeyError, _NonstandardJsonConstantError, json.JSONDecodeError, RecursionError) as exc:
        raise DocumentaryWarrantError("request.claim.assertion is not JSON") from exc
    if not isinstance(payload, list) or len(payload) != 7 or payload[0] != "model-produced-v1":
        raise DocumentaryWarrantError(
            "request.claim.assertion is not the canonical model-produced payload"
        )
    _string(payload[1], "request.claim.assertion.call_id")
    _digest(payload[2], "request.claim.assertion.response_digest")
    start = _integer(payload[3], "request.claim.assertion.start_byte")
    end = _integer(payload[4], "request.claim.assertion.end_byte")
    if start < 0 or end <= start:
        raise DocumentaryWarrantError(
            "request.claim.assertion span must be non-empty and half-open"
        )
    _string(payload[5], "request.claim.assertion.representation_id")
    _digest(payload[6], "request.claim.assertion.representation_content_hash")
    if _encode(payload)[:-1].decode("utf-8") != claim["assertion"]:
        raise DocumentaryWarrantError(
            "request.claim.assertion is not the canonical model-produced payload"
        )
    if sha256(str(claim["assertion"]).encode("utf-8")).hexdigest() != claim["content_hash"]:
        raise DocumentaryWarrantError(
            "request.claim.content_hash does not match the canonical assertion bytes"
        )
    if (
        payload[1] != call_reference["id"]
        or payload[2] != call_reference["revision"]
        or payload[5] != representation_reference["id"]
        or payload[6] != representation_reference["revision"]
    ):
        raise DocumentaryWarrantError(
            "request claim payload does not match its basis references"
        )
    if projection is not None:
        checked = make_documentary_projection(
            projection.call,
            projection.representation,
            projection.claim,
        )
        expected_claim = _thaw(checked.claim.document)
        assert isinstance(expected_claim, dict)
        expected_digest = _object(
            expected_claim["content_hash"],
            "projection.claim_atom_version.content_hash",
        )["value"]
        expected_claim["content_hash"] = expected_digest
        expected_basis = [
            {
                "kind": "ModelCall",
                "id": checked.call.id,
                "revision": checked.call.raw_response_digest,
            },
            {
                "kind": "Representation",
                "id": checked.representation.id,
                "revision": checked.representation.content_hash,
            },
        ]
        if claim != expected_claim or basis != expected_basis:
            raise DocumentaryWarrantError(
                "request does not match its ModelCall, Representation, and documentary claim"
            )
        finalized_at = _timestamp(
            checked.call.finalized_at,
            "projection.model_call.finalized_at",
        )
        if admitted_at < finalized_at:
            raise DocumentaryWarrantError(
                "request.at must not precede the finalized ModelCall"
            )
    return _freeze(request)
