"""Shared J0 justification syntax, schema keysets, and immutable domain models.

Pure data and validation with zero file/process I/O. Used by both
``justification`` (Appendix A / documentary bundles) and ``route_schema``
(interactive bounded route search).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Mapping, Sequence

from ._json import (
    DuplicateKeyError as _DuplicateKeyError,
    NonstandardJsonConstantError as _NonstandardJsonConstantError,
    find_unsafe_terminal_char,
    freeze_json as _freeze_json_base,
    reject_duplicate_keys as _reject_duplicate_keys,
    reject_nonstandard_json_constant as _reject_nonstandard_json_constant,
)

_TOP_LEVEL_KEYS = frozenset(
    {
        "schema",
        "schema_version",
        "fixture_id",
        "profile",
        "claims",
        "external_verifications",
        "admissions",
        "context",
        "derivation",
        "justification_verification",
        "related_source_bindings",
    }
)
_PROFILE_KEYS = frozenset(
    {
        "id",
        "system",
        "syntax_version",
        "rule_version",
        "checker",
        "checker_version",
        "constant_specification",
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
_ADMISSION_KEYS = frozenset(
    {
        "id",
        "formula",
        "basis_refs",
        "admitted_by",
        "rationale",
        "scope",
        "at",
        "supersedes",
    }
)
_CONTEXT_KEYS = frozenset(
    {
        "id",
        "profile",
        "admissions",
        "predecessor",
        "change_kind",
        "added",
        "removed",
        "created_by",
        "rationale",
        "created_at",
    }
)
_DERIVATION_KEYS = frozenset(
    {
        "id",
        "profile",
        "context",
        "nodes",
        "conclusion",
        "constant_specification_footprint",
        "certificate_version",
        "dependency_refs",
    }
)
_DERIVATION_NODE_KEYS = frozenset({"index", "formula", "rule"})
_JUSTIFICATION_VERIFICATION_KEYS = frozenset(
    {
        "id",
        "subject",
        "claim_checked",
        "method",
        "result",
        "checker",
        "checker_revision",
        "environment",
        "profile",
        "context",
        "at",
    }
)
_JUSTIFICATION_ENVIRONMENT_KEYS = frozenset(
    {
        "lean_version",
        "lean_commit",
        "toolchain_digest",
        "lakefile_digest",
        "lake_manifest_digest",
        "fixture_source",
        "checker_source_closure",
        "checked_artifacts",
    }
)
_CHECKER_SOURCE_BINDING_KEYS = frozenset({"path", "digest"})
_CHECKED_ARTIFACT_KEYS = frozenset({"path", "digest", "role"})
_EXTERNAL_VERIFICATION_KEYS = frozenset(
    {
        "id",
        "subject",
        "claim_checked",
        "method",
        "result",
        "checker_revision",
        "command",
        "command_argv",
        "working_directory_role",
        "exit_code",
        "stdout",
        "stdout_byte_length",
        "stdout_digest",
        "stderr",
        "stderr_byte_length",
        "stderr_digest",
        "axiom_report",
        "environment",
        "output_artifact",
        "output_digest",
        "profile",
        "context",
        "started_at",
        "completed_at",
        "at",
    }
)
_EXTERNAL_ENVIRONMENT_KEYS = frozenset(
    {
        "categorical_repository",
        "categorical_revision",
        "lean_version",
        "lean_commit",
        "mathlib_revision",
        "toolchain_digest",
        "lakefile_digest",
        "lake_manifest_digest",
        "attestation_source_digest",
        "imports",
        "import_closure",
        "command_environment",
        "options",
    }
)
_IMPORT_BINDING_KEYS = frozenset({"path", "git_blob"})
_DIGEST_KEYS = frozenset({"algorithm", "value"})
_REFERENCE_KEYS = frozenset({"kind", "id"})
_REVISED_REFERENCE_KEYS = frozenset({"kind", "id", "revision"})
_ACTOR_KEYS = frozenset({"kind", "id"})
_CS_MEMBER_KEYS = frozenset({"id", "formula"})
_RUNTIME_CHECKER_VERIFICATION_KEYS = frozenset(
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
_RUNTIME_ARTIFACT_IDENTITY_KEYS = frozenset({"schema", "schema_version", "fixture_id"})
_RUNTIME_ENVIRONMENT_WRAPPER_KEYS = frozenset(
    {
        "reported_checker_environment",
        "reported_verification",
        "runtime_checker",
        "input_artifacts",
    }
)
MAX_BUNDLE_BYTES = 2 * 1024 * 1024

_SOURCE_BINDING_KEYS = {
    "source_occurrence": frozenset(
        {
            "id",
            "kind",
            "checked_in_this_run",
            "repository",
            "repository_revision",
            "path",
            "git_blob",
            "label",
            "normalized_digest",
            "statement_digest",
            "statement_utf8_byte_length",
        }
    ),
    "formal_fact": frozenset(
        {
            "id",
            "kind",
            "checked_in_this_run",
            "repository",
            "repository_revision",
            "path",
            "git_blob",
            "declaration",
            "exact_type_digest",
            "exact_type_utf8_byte_length",
        }
    ),
    "correspondence_basis": frozenset(
        {
            "id",
            "kind",
            "checked_in_this_run",
            "repository",
            "repository_revision",
            "path",
            "git_blob",
            "direction",
            "source_claim",
            "target_claim",
            "reviewed_by",
        }
    ),
    "signature_guard_source": frozenset(
        {
            "id",
            "kind",
            "checked_in_this_run",
            "repository",
            "repository_revision",
            "path",
            "git_blob",
        }
    ),
}


class JustificationBundleError(ValueError):
    """Raised when a checked-bundle artifact cannot be trusted or rendered."""


def _freeze_json(value: Any) -> Any:
    """Return an immutable, detached copy of a JSON-compatible value."""
    try:
        return _freeze_json_base(value, strict_scalars=True)
    except TypeError as exc:
        raise TypeError("retained values must be JSON-compatible") from exc


@dataclass(frozen=True)
class ExactBinding:
    """One independently retained exact value at a JSON path."""

    path: tuple[str | int, ...]
    value: object

    def __post_init__(self) -> None:
        detached_path = tuple(self.path)
        if not detached_path or any(
            isinstance(component, bool)
            or not isinstance(component, (str, int))
            or (isinstance(component, str) and not component)
            or (isinstance(component, int) and component < 0)
            for component in detached_path
        ):
            raise ValueError(
                "exact-binding paths must contain strings or nonnegative integers"
            )
        object.__setattr__(self, "path", detached_path)
        object.__setattr__(self, "value", _freeze_json(self.value))


@dataclass(frozen=True)
class BundleExpectation:
    """Integrity and identity retained outside the emitted bundle.

    A package fixture supplies a code-pinned digest. A later runtime fixture can
    supply the same values from its immutable checker ``Verification``.
    """

    digest: str
    schema: str
    schema_version: int
    fixture_id: str
    exact_bindings: Sequence[ExactBinding] = ()

    def __post_init__(self) -> None:
        bindings = tuple(self.exact_bindings)
        if any(not isinstance(binding, ExactBinding) for binding in bindings):
            raise TypeError("exact_bindings must contain ExactBinding records")
        object.__setattr__(self, "exact_bindings", bindings)


@dataclass(frozen=True)
class ValidatedBundle:
    """A structurally validated bundle; no logical inference was rechecked."""

    digest: str
    document: Mapping[str, object]


def _path(parent: str, child: str | int) -> str:
    if isinstance(child, int):
        return f"{parent}[{child}]"
    return f"{parent}.{child}" if parent else child


def _require_object(value: object, path: str) -> dict[str, object]:
    if not isinstance(value, dict):
        raise JustificationBundleError(f"{path} must be a JSON object")
    return value


def _require_array(value: object, path: str) -> list[object]:
    if not isinstance(value, list):
        raise JustificationBundleError(f"{path} must be a JSON array")
    return value


def _require_exact_keys(
    value: Mapping[str, object],
    expected: frozenset[str],
    path: str,
) -> None:
    actual = frozenset(value)
    missing = sorted(expected - actual)
    additional = sorted(actual - expected)
    if missing or additional:
        details = []
        if missing:
            details.append(f"missing {', '.join(missing)}")
        if additional:
            details.append(f"unexpected {', '.join(additional)}")
        raise JustificationBundleError(f"{path} has wrong fields: {'; '.join(details)}")


def _require_string(
    value: object,
    path: str,
    *,
    allow_empty: bool = False,
    allow_multiline: bool = False,
) -> str:
    if not isinstance(value, str) or (not allow_empty and not value):
        qualifier = "a string" if allow_empty else "a non-empty string"
        raise JustificationBundleError(f"{path} must be {qualifier}")
    unsafe = find_unsafe_terminal_char(value, allow_multiline=allow_multiline)
    if unsafe is not None:
        raise JustificationBundleError(
            f"{path} contains unsafe terminal control U+{ord(unsafe):04X}"
        )
    return value


def _require_integer(value: object, path: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise JustificationBundleError(f"{path} must be an integer")
    return value


def _require_boolean(value: object, path: str) -> bool:
    if not isinstance(value, bool):
        raise JustificationBundleError(f"{path} must be a Boolean")
    return value


def _require_nullable_string(value: object, path: str) -> str | None:
    if value is None:
        return None
    return _require_string(value, path)


def _require_string_array(value: object, path: str) -> list[str]:
    items = _require_array(value, path)
    return [
        _require_string(item, _path(path, index))
        for index, item in enumerate(items)
    ]


def validate_digest(value: object, path: str) -> dict[str, object]:
    digest = _require_object(value, path)
    _require_exact_keys(digest, _DIGEST_KEYS, path)
    algorithm = _require_string(digest["algorithm"], _path(path, "algorithm"))
    encoded = _require_string(digest["value"], _path(path, "value"))
    lengths = {"sha256": 64, "git-sha1": 40}
    if algorithm not in lengths:
        raise JustificationBundleError(f"{path}.algorithm is not recognized")
    if len(encoded) != lengths[algorithm] or any(
        character not in "0123456789abcdef" for character in encoded
    ):
        raise JustificationBundleError(f"{path}.value is not a lowercase {algorithm}")
    return digest


def validate_reference(value: object, path: str) -> dict[str, object]:
    reference = _require_object(value, path)
    keys = frozenset(reference)
    if keys not in (_REFERENCE_KEYS, _REVISED_REFERENCE_KEYS):
        _require_exact_keys(reference, _REFERENCE_KEYS, path)
    for key in keys:
        _require_string(reference[key], _path(path, key))
    return reference


def validate_references(value: object, path: str) -> list[dict[str, object]]:
    return [
        validate_reference(item, _path(path, index))
        for index, item in enumerate(_require_array(value, path))
    ]


def validate_actor(value: object, path: str) -> dict[str, object]:
    actor = _require_object(value, path)
    _require_exact_keys(actor, _ACTOR_KEYS, path)
    _require_string(actor["kind"], _path(path, "kind"))
    _require_string(actor["id"], _path(path, "id"))
    return actor


def validate_term(value: object, path: str) -> list[object]:
    term = _require_array(value, path)
    if not term:
        raise JustificationBundleError(f"{path} must have a constructor tag")
    tag = _require_string(term[0], _path(path, 0))
    arity = {"variable": 2, "constant": 2, "application": 3, "sum": 3}
    if tag not in arity or len(term) != arity[tag]:
        raise JustificationBundleError(f"{path} has an invalid term shape")
    if tag in ("variable", "constant"):
        _require_string(term[1], _path(path, 1))
    else:
        validate_term(term[1], _path(path, 1))
        validate_term(term[2], _path(path, 2))
    return term


def validate_formula(value: object, path: str) -> list[object]:
    formula = _require_array(value, path)
    if not formula:
        raise JustificationBundleError(f"{path} must have a constructor tag")
    tag = _require_string(formula[0], _path(path, 0))
    arity = {"atom": 2, "bottom": 1, "implication": 3, "reason": 3}
    if tag not in arity or len(formula) != arity[tag]:
        raise JustificationBundleError(f"{path} has an invalid formula shape")
    if tag == "atom":
        atom_path = _path(path, 1)
        atom = _require_object(formula[1], atom_path)
        _require_exact_keys(atom, frozenset({"id", "content_hash"}), atom_path)
        _require_string(atom["id"], _path(atom_path, "id"))
        validate_digest(atom["content_hash"], _path(atom_path, "content_hash"))
    elif tag == "implication":
        validate_formula(formula[1], _path(path, 1))
        validate_formula(formula[2], _path(path, 2))
    elif tag == "reason":
        validate_term(formula[1], _path(path, 1))
        validate_formula(formula[2], _path(path, 2))
    return formula


def validate_profile(value: object, schema_version: int) -> dict[str, object]:
    profile = _require_object(value, "profile")
    _require_exact_keys(profile, _PROFILE_KEYS, "profile")
    for key in _PROFILE_KEYS - {"constant_specification"}:
        _require_string(profile[key], _path("profile", key))
    if schema_version != 1:
        raise JustificationBundleError(
            f"schema_version {schema_version} is not supported by this validator"
        )
    if profile["system"] != "J0":
        raise JustificationBundleError("profile.system must be J0 in schema version 1")
    if profile["constant_specification"] is not None:
        raise JustificationBundleError(
            "profile.constant_specification must be null in schema version 1"
        )
    return profile


def validate_claims(value: object) -> list[dict[str, object]]:
    claims = _require_array(value, "claims")
    result = []
    identifiers: set[str] = set()
    for index, item in enumerate(claims):
        path = _path("claims", index)
        claim = _require_object(item, path)
        _require_exact_keys(claim, _CLAIM_KEYS, path)
        for key in ("id", "display_name", "assertion", "description"):
            _require_string(claim[key], _path(path, key))
        validate_digest(claim["content_hash"], _path(path, "content_hash"))
        validate_references(
            claim["representation_refs"],
            _path(path, "representation_refs"),
        )
        identifier = claim["id"]
        assert isinstance(identifier, str)
        if identifier in identifiers:
            raise JustificationBundleError(f"duplicate claim id: {identifier}")
        identifiers.add(identifier)
        result.append(claim)
    return result


def validate_admissions(value: object) -> list[dict[str, object]]:
    admissions = _require_array(value, "admissions")
    result = []
    identifiers: set[str] = set()
    for index, item in enumerate(admissions):
        path = _path("admissions", index)
        admission = _require_object(item, path)
        _require_exact_keys(admission, _ADMISSION_KEYS, path)
        for key in ("id", "rationale", "scope", "at"):
            _require_string(admission[key], _path(path, key))
        validate_formula(admission["formula"], _path(path, "formula"))
        validate_references(admission["basis_refs"], _path(path, "basis_refs"))
        validate_actor(admission["admitted_by"], _path(path, "admitted_by"))
        _require_nullable_string(admission["supersedes"], _path(path, "supersedes"))
        identifier = admission["id"]
        assert isinstance(identifier, str)
        if identifier in identifiers:
            raise JustificationBundleError(f"duplicate admission id: {identifier}")
        identifiers.add(identifier)
        result.append(admission)
    return result


def validate_context(value: object) -> dict[str, object]:
    context = _require_object(value, "context")
    _require_exact_keys(context, _CONTEXT_KEYS, "context")
    for key in ("id", "profile", "change_kind", "rationale", "created_at"):
        _require_string(context[key], _path("context", key))
    _require_nullable_string(context["predecessor"], "context.predecessor")
    for key in ("admissions", "added", "removed"):
        _require_string_array(context[key], _path("context", key))
    validate_actor(context["created_by"], "context.created_by")
    return context


def validate_rule(value: object, path: str) -> dict[str, object]:
    rule = _require_object(value, path)
    kind = _require_string(rule.get("kind"), _path(path, "kind"))
    key_sets = {
        "premise": frozenset({"kind", "admission_id"}),
        "logical_axiom": frozenset({"kind", "axiom_kind"}),
        "constant_specification": frozenset({"kind", "member_id"}),
        "modus_ponens": frozenset({"kind", "major", "minor"}),
    }
    if kind not in key_sets:
        raise JustificationBundleError(f"{path}.kind is not recognized")
    _require_exact_keys(rule, key_sets[kind], path)
    if kind == "modus_ponens":
        _require_integer(rule["major"], _path(path, "major"))
        _require_integer(rule["minor"], _path(path, "minor"))
    else:
        detail = next(key for key in key_sets[kind] if key != "kind")
        _require_string(rule[detail], _path(path, detail))
    return rule


def validate_derivation(value: object) -> dict[str, object]:
    derivation = _require_object(value, "derivation")
    _require_exact_keys(derivation, _DERIVATION_KEYS, "derivation")
    for key in ("id", "profile", "context", "certificate_version"):
        _require_string(derivation[key], _path("derivation", key))
    validate_formula(derivation["conclusion"], "derivation.conclusion")
    validate_references(derivation["dependency_refs"], "derivation.dependency_refs")
    footprint = _require_array(
        derivation["constant_specification_footprint"],
        "derivation.constant_specification_footprint",
    )
    for index, item in enumerate(footprint):
        path = _path("derivation.constant_specification_footprint", index)
        member = _require_object(item, path)
        _require_exact_keys(member, _CS_MEMBER_KEYS, path)
        _require_string(member["id"], _path(path, "id"))
        validate_formula(member["formula"], _path(path, "formula"))
    nodes = _require_array(derivation["nodes"], "derivation.nodes")
    for index, item in enumerate(nodes):
        path = _path("derivation.nodes", index)
        node = _require_object(item, path)
        _require_exact_keys(node, _DERIVATION_NODE_KEYS, path)
        _require_integer(node["index"], _path(path, "index"))
        validate_formula(node["formula"], _path(path, "formula"))
        validate_rule(node["rule"], _path(path, "rule"))
    return derivation


# Backward-compatible private aliases for justification.py
_validate_digest = validate_digest
_validate_reference = validate_reference
_validate_references = validate_references
_validate_actor = validate_actor
_validate_term = validate_term
_validate_formula = validate_formula
_validate_profile = validate_profile
_validate_claims = validate_claims
_validate_admissions = validate_admissions
_validate_context = validate_context
_validate_rule = validate_rule
_validate_derivation = validate_derivation
