"""Pinned Lean documentary-checker manifest, subprocess runner, and verification envelope."""

from __future__ import annotations

from hashlib import sha256
import json
import os
from pathlib import Path
import platform
import stat
import subprocess
import sys
import threading
from typing import Mapping

from ._process_runtime import (
    hash_regular_file,
    read_limited as _read_limited,
    terminate_process_group as _terminate_checker,
)
from .documentary_schema import (
    CHECKER,
    CHECKER_REVISION,
    DOCUMENTARY_PROFILE_ID,
    JUSTIFICATION_BUNDLE_SCHEMA,
    MAX_BUNDLE_BYTES,
    MAX_REQUEST_BYTES,
    MAX_VERIFICATION_BYTES,
    CheckerRun,
    DocumentaryProjection,
    DocumentaryWarrantError,
    _VERIFICATION_KEYS,
    _array,
    _digest,
    _encode,
    _exact_keys,
    _freeze,
    _integer,
    _object,
    _parse_json,
    _string,
    _thaw,
    _timestamp,
    encode_documentary_projection,
    parse_lean_request,
)
from .justification import (
    ExactBinding,
    JustificationBundleError,
    ValidatedBundle,
    bundle_expectation_from_verification,
    validate_bundle,
)

_PINNED_PLATFORM = {"system": "linux", "machine": "x86_64"}
_PINNED_CHECKER_FILES = (
    ("lean-toolchain", "toolchain_pin", "2bdc48adfa58d0017e538a0ad117c5d73d35deec879978f909406a80c8037273"),
    ("lakefile.toml", "build_configuration", "88335c65f9b47fc22a166cd660c22dd8a0aed0a8f350b6fff55b4cb13da9e0ee"),
    ("lake-manifest.json", "dependency_manifest", "791cfa5839cb7efbfd47e9844b6e65f0ad7108735602255f126ad62c9360bd29"),
    ("MRW/Justification/Syntax.lean", "checker_source", "80fd0c32339aa552086b351358be6115700075a79f9632f82fe2629a51237957"),
    ("MRW/Justification/Axioms.lean", "checker_source", "2d685cd4b31fb1d2677b3a5424de3ca5406086f121c4e4fbea59372929c58353"),
    ("MRW/Justification/ConstantSpecification.lean", "checker_source", "e7dc5d356c1e9520d2ed85373c46ee169d390cdad214b860549587ea62c0d7ac"),
    ("MRW/Justification/Derivation.lean", "checker_source", "d3bd8b5c3621bc4575fe51907f521543a67964c443285a88593972a4970e80d0"),
    ("MRW/Justification/Certificate.lean", "checker_source", "d35aa505d8f7ed51dec6cc66c3e3283aa278b32f9ecbcb7515391b10e23edc9b"),
    ("MRW/Justification/Semantics.lean", "checker_source", "a52b476ad67dbf2dbbe365b0f261722d63dafd51ae46712c9adb7e5e7effaadd"),
    ("MRW/Justification/AIInteraction.lean", "documentary_projection_source", "75850e15594152e3bb76dfece2b50efab1579dabb00bf17067d9a5abce2ed3b9"),
    ("MRW/Justification/AIInteractionBundle.lean", "bundle_serializer_source", "c1a6fe0bc959f25fe1c8e87dd1ee0d578776be5b4a0111c40084101bc05bdc7b"),
    ("Main.lean", "checker_entry_source", "001eacec1250c3564cc6d914c494470aff7526393456dfc620ec4a534b459cd8"),
    (".lake/build/lib/lean/MRW/Justification/Certificate.olean", "certificate_checker", "91cb1ada39495504a09acb1ea8c092c1e693b390133032f60b6af1112598820f"),
    (".lake/build/lib/lean/MRW/Justification/AIInteraction.olean", "documentary_projection_module", "c9f44959f39fc8ae4f613620d5e309bf9ac2387e24a2e66e671999540be92d10"),
    (".lake/build/lib/lean/MRW/Justification/AIInteractionBundle.olean", "bundle_serializer_module", "71b646be3c462547e947249397804330cf6390ec2653f36ce4a39a10feab0a34"),
    (".lake/build/bin/justification_bundle", "checker_executable", "f486cd3d2978e0fa51489c1292895a23b32b8730fa5ea14bf8236de024f1c1b7"),
)
_CHECKER_EXECUTABLE_RELATIVE = ".lake/build/bin/justification_bundle"

_PINNED_REPORTED_ENVIRONMENT = {
    "checked_artifacts": [
        {
            "digest": {
                "algorithm": "sha256",
                "value": "91cb1ada39495504a09acb1ea8c092c1e693b390133032f60b6af1112598820f",
            },
            "path": ".lake/build/lib/lean/MRW/Justification/Certificate.olean",
            "role": "certificate_checker",
        }
    ],
    "checker_source_closure": [
        {
            "digest": {"algorithm": "sha256", "value": digest},
            "path": path,
        }
        for path, digest in (
            ("MRW/Justification/Syntax.lean", "80fd0c32339aa552086b351358be6115700075a79f9632f82fe2629a51237957"),
            ("MRW/Justification/Axioms.lean", "2d685cd4b31fb1d2677b3a5424de3ca5406086f121c4e4fbea59372929c58353"),
            ("MRW/Justification/ConstantSpecification.lean", "e7dc5d356c1e9520d2ed85373c46ee169d390cdad214b860549587ea62c0d7ac"),
            ("MRW/Justification/Derivation.lean", "d3bd8b5c3621bc4575fe51907f521543a67964c443285a88593972a4970e80d0"),
            ("MRW/Justification/Certificate.lean", "d35aa505d8f7ed51dec6cc66c3e3283aa278b32f9ecbcb7515391b10e23edc9b"),
            ("MRW/Justification/Semantics.lean", "a52b476ad67dbf2dbbe365b0f261722d63dafd51ae46712c9adb7e5e7effaadd"),
        )
    ],
    "fixture_source": {
        "digest": {
            "algorithm": "sha256",
            "value": "75850e15594152e3bb76dfece2b50efab1579dabb00bf17067d9a5abce2ed3b9",
        },
        "path": "MRW/Justification/AIInteraction.lean",
    },
    "lake_manifest_digest": {
        "algorithm": "sha256",
        "value": "791cfa5839cb7efbfd47e9844b6e65f0ad7108735602255f126ad62c9360bd29",
    },
    "lakefile_digest": {
        "algorithm": "sha256",
        "value": "88335c65f9b47fc22a166cd660c22dd8a0aed0a8f350b6fff55b4cb13da9e0ee",
    },
    "lean_commit": "f3b06c705e6c85f5314019d5d3baab0fec5b580c",
    "lean_version": "4.32.2",
    "toolchain_digest": {
        "algorithm": "sha256",
        "value": "2bdc48adfa58d0017e538a0ad117c5d73d35deec879978f909406a80c8037273",
    },
}


def _hash_regular_file(path: Path, description: str) -> str:
    return hash_regular_file(path, description, error_type=DocumentaryWarrantError)


def _validate_checker_installation(lean_root: Path) -> tuple[Path, Mapping[str, object]]:
    """Anchor the executable handoff to the pinned Linux/WSL Lean build."""

    root = lean_root.resolve(strict=True)
    if not root.is_dir():
        raise DocumentaryWarrantError("Lean root is not a directory")
    machine = platform.machine().lower()
    if machine == "amd64":
        machine = "x86_64"
    actual_platform = {"system": sys.platform, "machine": machine}
    if actual_platform != _PINNED_PLATFORM:
        raise DocumentaryWarrantError(
            "the current documentary checker identity is pinned for Linux x86-64/WSL"
        )

    files: list[dict[str, object]] = []
    for relative, role, expected in _PINNED_CHECKER_FILES:
        path = root / relative
        actual = _hash_regular_file(path, f"pinned checker file {relative}")
        if actual != expected:
            raise DocumentaryWarrantError(
                f"pinned checker file has unexpected SHA-256: {relative}"
            )
        files.append(
            {
                "path": relative,
                "role": role,
                "digest": {"algorithm": "sha256", "value": actual},
            }
        )
    executable = root / _CHECKER_EXECUTABLE_RELATIVE
    if not os.access(executable, os.X_OK):
        raise DocumentaryWarrantError("pinned checker executable is not executable")
    identity = {
        "platform": actual_platform,
        "files": files,
    }
    return executable, _freeze(identity)


def run_lean_documentary_checker(
    lean_root: Path,
    request_path: Path,
    *,
    timeout_seconds: float = 30.0,
    output_limit: int = 2 * 1024 * 1024,
    popen=subprocess.Popen,
) -> CheckerRun:
    """Explicitly invoke the fixed documentary-checker command once."""

    if timeout_seconds <= 0:
        raise ValueError("timeout_seconds must be positive")
    if output_limit <= 0:
        raise ValueError("output_limit must be positive")
    working_directory = lean_root.resolve(strict=True)
    executable, checker_identity = _validate_checker_installation(working_directory)
    try:
        request_metadata = request_path.lstat()
    except OSError as exc:
        raise DocumentaryWarrantError(
            f"documentary request is unavailable: {exc}"
        ) from exc
    if stat.S_ISLNK(request_metadata.st_mode) or not stat.S_ISREG(request_metadata.st_mode):
        raise DocumentaryWarrantError(
            "request path must be a regular non-symlink file"
        )
    if request_metadata.st_size > MAX_REQUEST_BYTES:
        raise DocumentaryWarrantError(
            f"documentary request exceeds the {MAX_REQUEST_BYTES}-byte limit"
        )
    request = request_path.resolve(strict=True)
    argv = (
        str(executable),
        "--documentary-warrant",
        str(request),
        "--stdout",
    )
    safe_environment = {
        "PATH": "/usr/bin:/bin",
        "LANG": "C.UTF-8",
        "LC_ALL": "C.UTF-8",
        "NO_COLOR": "1",
    }
    try:
        process = popen(
            argv,
            shell=False,
            cwd=working_directory,
            env=safe_environment,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            close_fds=True,
            start_new_session=True,
        )
    except OSError as exc:
        raise DocumentaryWarrantError(f"could not start Lean checker: {exc}") from exc
    assert process.stdout is not None and process.stderr is not None
    stdout = bytearray()
    stderr = bytearray()
    overflow = threading.Event()
    readers = (
        threading.Thread(
            target=_read_limited,
            args=(process.stdout, output_limit, overflow, process, stdout),
            daemon=True,
        ),
        threading.Thread(
            target=_read_limited,
            args=(process.stderr, output_limit, overflow, process, stderr),
            daemon=True,
        ),
    )
    for reader in readers:
        reader.start()
    try:
        exit_code = process.wait(timeout=timeout_seconds)
    except subprocess.TimeoutExpired as exc:
        _terminate_checker(process)
        process.wait()
        for reader in readers:
            reader.join(timeout=2.0)
        raise DocumentaryWarrantError("Lean checker timed out") from exc
    except BaseException:
        _terminate_checker(process)
        process.wait()
        for reader in readers:
            reader.join(timeout=2.0)
        raise
    for reader in readers:
        reader.join(timeout=2.0)
    if any(reader.is_alive() for reader in readers):
        _terminate_checker(process)
        raise DocumentaryWarrantError("Lean checker output streams did not close")
    if overflow.is_set():
        raise DocumentaryWarrantError("Lean checker exceeded its output limit")
    if exit_code != 0:
        diagnostic = bytes(stderr[:4096]).decode("utf-8", errors="replace").strip()
        diagnostic = json.dumps(diagnostic, ensure_ascii=True)[1:-1]
        suffix = f": {diagnostic}" if diagnostic else ""
        raise DocumentaryWarrantError(
            f"Lean checker exited with status {exit_code}{suffix}"
        )
    if not stdout:
        raise DocumentaryWarrantError("Lean checker returned an empty bundle")
    return CheckerRun(
        bytes(stdout),
        bytes(stderr),
        argv,
        checker_identity,
    )


def _bundle_components_from_request(request: Mapping[str, object]) -> dict[str, object]:
    claim = _thaw(request["claim"])
    assert isinstance(claim, dict)
    claim_hash = _digest(claim["content_hash"], "request.claim.content_hash")
    atom = [
        "atom",
        {
            "content_hash": {"algorithm": "sha256", "value": claim_hash},
            "id": claim["id"],
        },
    ]
    formula = ["reason", ["variable", request["reason_variable"]], atom]
    actor = _thaw(request["admitted_by"])
    basis = _thaw(request["basis_refs"])
    claim["content_hash"] = {"algorithm": "sha256", "value": claim_hash}
    admission = {
        "admitted_by": actor,
        "at": request["at"],
        "basis_refs": basis,
        "formula": formula,
        "id": request["admission_id"],
        "rationale": request["rationale"],
        "scope": request["scope"],
        "supersedes": None,
    }
    context = {
        "added": [request["admission_id"]],
        "admissions": [request["admission_id"]],
        "change_kind": "initial",
        "created_at": request["at"],
        "created_by": actor,
        "id": request["context_id"],
        "predecessor": None,
        "profile": request["profile_id"],
        "rationale": request["rationale"],
        "removed": [],
    }
    derivation = {
        "certificate_version": "ordered-dag-certificate-v1",
        "conclusion": formula,
        "constant_specification_footprint": [],
        "context": request["context_id"],
        "dependency_refs": [
            {
                "kind": "ClaimAtomVersion",
                "id": claim["id"],
                "revision": claim_hash,
            },
            *basis,
        ],
        "id": request["derivation_id"],
        "nodes": [
            {
                "formula": formula,
                "index": 0,
                "rule": {
                    "admission_id": request["admission_id"],
                    "kind": "premise",
                },
            }
        ],
        "profile": request["profile_id"],
    }
    return {
        "claims": [claim],
        "admissions": [admission],
        "context": context,
        "derivation": derivation,
        "external_verifications": [],
        "related_source_bindings": [],
    }


def _pinned_checker_identity_document() -> dict[str, object]:
    return {
        "platform": dict(_PINNED_PLATFORM),
        "files": [
            {
                "path": path,
                "role": role,
                "digest": {"algorithm": "sha256", "value": digest},
            }
            for path, role, digest in _PINNED_CHECKER_FILES
        ],
    }


def _validate_pinned_verification_environment(environment: object) -> dict[str, object]:
    record = _object(environment, "verification.environment")
    _exact_keys(
        record,
        frozenset(
            {
                "reported_checker_environment",
                "reported_verification",
                "runtime_checker",
                "input_artifacts",
            }
        ),
        "verification.environment",
    )
    reported = _object(
        record["reported_checker_environment"],
        "verification.environment.reported_checker_environment",
    )
    runtime = _object(
        record["runtime_checker"],
        "verification.environment.runtime_checker",
    )
    inputs = _array(
        record["input_artifacts"],
        "verification.environment.input_artifacts",
    )
    if len(inputs) != 2:
        raise DocumentaryWarrantError(
            "verification.environment.input_artifacts must contain projection and request"
        )
    for index, expected_path in enumerate(("projection.json", "request.json")):
        item = _object(
            inputs[index],
            f"verification.environment.input_artifacts[{index}]",
        )
        _exact_keys(
            item,
            frozenset({"path", "digest"}),
            f"verification.environment.input_artifacts[{index}]",
        )
        if item["path"] != expected_path:
            raise DocumentaryWarrantError(
                "verification input artifacts must be ordered projection then request"
            )
        digest = _object(
            item["digest"],
            f"verification.environment.input_artifacts[{index}].digest",
        )
        _exact_keys(
            digest,
            frozenset({"algorithm", "value"}),
            f"verification.environment.input_artifacts[{index}].digest",
        )
        if digest["algorithm"] != "sha256":
            raise DocumentaryWarrantError(
                "verification input artifacts must use SHA-256"
            )
        _digest(
            digest["value"],
            f"verification.environment.input_artifacts[{index}].digest.value",
        )
    if reported != _PINNED_REPORTED_ENVIRONMENT:
        raise DocumentaryWarrantError(
            "Verification does not name the pinned reported Lean environment"
        )
    if runtime != _pinned_checker_identity_document():
        raise DocumentaryWarrantError(
            "Verification does not name the pinned runtime checker identity"
        )
    return record


def _runtime_verification(
    bundle_raw: bytes,
    request: Mapping[str, object],
    checker_identity: Mapping[str, object],
    projection_raw: bytes,
    request_raw: bytes,
) -> Mapping[str, object]:
    """Create the external verification at the captured-byte trust boundary."""

    document = _parse_json(
        bundle_raw,
        "captured Lean bundle",
        max_bytes=MAX_BUNDLE_BYTES,
    )
    identity = {
        "schema": _string(document.get("schema"), "bundle.schema"),
        "schema_version": _integer(document.get("schema_version"), "bundle.schema_version"),
        "fixture_id": _string(document.get("fixture_id"), "bundle.fixture_id"),
    }
    profile = _object(document.get("profile"), "bundle.profile")
    context = _object(document.get("context"), "bundle.context")
    embedded = _object(
        document.get("justification_verification"),
        "bundle.justification_verification",
    )
    environment = _object(
        embedded.get("environment"),
        "bundle.justification_verification.environment",
    )
    if identity["schema"] != JUSTIFICATION_BUNDLE_SCHEMA:
        raise DocumentaryWarrantError("captured bundle has the wrong schema")
    if identity["schema_version"] != 1:
        raise DocumentaryWarrantError("captured bundle has the wrong schema version")
    if identity["fixture_id"] != request["fixture_id"]:
        raise DocumentaryWarrantError("captured bundle names a different fixture")
    if profile.get("id") != DOCUMENTARY_PROFILE_ID:
        raise DocumentaryWarrantError("captured bundle names an unexpected profile")
    if profile.get("checker") != CHECKER or profile.get("checker_version") != CHECKER_REVISION:
        raise DocumentaryWarrantError("captured bundle names an unexpected checker")
    expected_embedded = {
        "id": f"verification-{request['fixture_id']}",
        "subject": request["derivation_id"],
        "claim_checked": (
            "The certificate denotes the documentary conclusion under the exact profile and context."
        ),
        "method": "justification_checker",
        "result": "passed",
        "checker": CHECKER,
        "checker_revision": CHECKER_REVISION,
        "environment": environment,
        "profile": DOCUMENTARY_PROFILE_ID,
        "context": request["context_id"],
        "at": request["checked_at"],
    }
    if embedded != expected_embedded:
        raise DocumentaryWarrantError(
            "captured bundle checker metadata does not match the request and trusted checker"
        )
    if context.get("id") != request["context_id"]:
        raise DocumentaryWarrantError("captured bundle names a different context")
    if not environment:
        raise DocumentaryWarrantError("captured bundle has no checker environment")
    if environment != _PINNED_REPORTED_ENVIRONMENT:
        raise DocumentaryWarrantError(
            "captured bundle does not report the pinned checker environment"
        )
    if _thaw(checker_identity) != _pinned_checker_identity_document():
        raise DocumentaryWarrantError(
            "checker process does not match the pinned runtime identity"
        )
    handoff_at = _string(request["checked_at"], "verification.at")
    verification = {
        "id": f"runtime-verification-{request['fixture_id']}",
        "subject": embedded["subject"],
        "claim": embedded["claim_checked"],
        "method": "justification_checker",
        "status": "verified",
        "checker_revision": embedded["checker_revision"],
        "environment": {
            "input_artifacts": [
                {
                    "path": "projection.json",
                    "digest": {
                        "algorithm": "sha256",
                        "value": sha256(projection_raw).hexdigest(),
                    },
                },
                {
                    "path": "request.json",
                    "digest": {
                        "algorithm": "sha256",
                        "value": sha256(request_raw).hexdigest(),
                    },
                },
            ],
            "reported_checker_environment": environment,
            "reported_verification": embedded,
            "runtime_checker": checker_identity,
        },
        "profile": profile,
        "context": context,
        "artifact_identity": identity,
        "artifact_digest": {
            "algorithm": "sha256",
            "value": sha256(bundle_raw).hexdigest(),
        },
        "at": handoff_at,
    }
    return _freeze(verification)


def _validate_runtime_artifacts(
    projection: DocumentaryProjection,
    request: Mapping[str, object],
    verification: Mapping[str, object],
    bundle_raw: bytes,
) -> ValidatedBundle:
    parse_lean_request(
        _encode(request),
        projection=projection,
        require_checked=True,
    )
    environment = _validate_pinned_verification_environment(
        _thaw(verification.get("environment"))
    )
    expected_verification_id = f"runtime-verification-{request['fixture_id']}"
    if verification.get("id") != expected_verification_id:
        raise DocumentaryWarrantError(
            "runtime Verification id does not match the documentary fixture"
        )
    if verification.get("at") != request["checked_at"]:
        raise DocumentaryWarrantError(
            "runtime Verification time does not match the checker request"
        )
    inputs = _array(
        environment["input_artifacts"],
        "verification.environment.input_artifacts",
    )
    expected_input_digests = (
        sha256(encode_documentary_projection(projection)).hexdigest(),
        sha256(_encode(request)).hexdigest(),
    )
    for index, expected in enumerate(expected_input_digests):
        item = _object(
            inputs[index],
            f"verification.environment.input_artifacts[{index}]",
        )
        digest = _object(
            item["digest"],
            f"verification.environment.input_artifacts[{index}].digest",
        )
        if digest.get("value") != expected:
            raise DocumentaryWarrantError(
                "Verification input-artifact digest does not match retained bytes"
            )
    components = _bundle_components_from_request(request)
    exact = tuple(ExactBinding((key,), value) for key, value in components.items())
    try:
        expectation = bundle_expectation_from_verification(
            verification,
            exact_bindings=exact,
        )
        return validate_bundle(bundle_raw, expectation)
    except JustificationBundleError as exc:
        raise DocumentaryWarrantError(str(exc)) from exc


def _parse_verification(
    raw: bytes,
    *,
    max_verification_bytes: int = MAX_VERIFICATION_BYTES,
) -> Mapping[str, object]:
    verification = _parse_json(
        raw,
        "runtime verification",
        max_bytes=max_verification_bytes,
    )
    _exact_keys(verification, _VERIFICATION_KEYS, "verification")
    if verification.get("method") != "justification_checker":
        raise DocumentaryWarrantError(
            "verification.method must be justification_checker"
        )
    if verification.get("status") != "verified":
        raise DocumentaryWarrantError("verification.status must be verified")
    _string(verification.get("id"), "verification.id")
    _timestamp(verification.get("at"), "verification.at")
    identity = _object(
        verification.get("artifact_identity"),
        "verification.artifact_identity",
    )
    if identity.get("schema") != JUSTIFICATION_BUNDLE_SCHEMA:
        raise DocumentaryWarrantError(
            "verification artifact has the wrong schema"
        )
    if identity.get("schema_version") != 1:
        raise DocumentaryWarrantError(
            "verification artifact has the wrong schema version"
        )
    _validate_pinned_verification_environment(verification.get("environment"))
    try:
        bundle_expectation_from_verification(verification)
    except JustificationBundleError as exc:
        raise DocumentaryWarrantError(str(exc)) from exc
    return _freeze(verification)
