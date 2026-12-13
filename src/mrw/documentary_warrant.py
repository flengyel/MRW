"""Executable handoff from an exact model-response span to Lean J0.

Facade for atomic package creation, reload verification, and rendering.
Schemas live in ``documentary_schema``; pinned checker execution and
verification envelopes live in ``documentary_checker``.
"""

from __future__ import annotations

from datetime import datetime
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import tempfile
from typing import Callable

from ._process_runtime import (
    read_limited as _read_limited,
    rename_no_replace as _rename_no_replace_base,
    terminate_process_group as _terminate_checker,
)
from .documentary_checker import (
    _CHECKER_EXECUTABLE_RELATIVE,
    _PINNED_CHECKER_FILES,
    _PINNED_PLATFORM,
    _PINNED_REPORTED_ENVIRONMENT,
    _bundle_components_from_request,
    _hash_regular_file,
    _parse_verification as _parse_verification_base,
    _pinned_checker_identity_document,
    _runtime_verification,
    _validate_checker_installation,
    _validate_pinned_verification_environment,
    _validate_runtime_artifacts,
    run_lean_documentary_checker as _run_lean_documentary_checker_base,
)
from .documentary_schema import (
    CHECKER,
    CHECKER_REVISION,
    DOCUMENTARY_PROFILE_ID,
    JUSTIFICATION_BUNDLE_SCHEMA,
    MAX_BUNDLE_BYTES,
    MAX_PROJECTION_BYTES,
    MAX_REQUEST_BYTES,
    MAX_VERIFICATION_BYTES,
    PROJECTION_SCHEMA,
    PROJECTION_SCHEMA_VERSION,
    REQUEST_SCHEMA,
    REQUEST_SCHEMA_VERSION,
    VERIFICATION_SCHEMA,
    VERIFICATION_SCHEMA_VERSION,
    CheckerRun,
    DocumentaryProjection,
    DocumentaryWarrantError,
    DocumentaryWarrantPackage,
    _ACTOR_KEYS,
    _CLAIM_KEYS,
    _PACKAGE_FILENAMES,
    _PROJECTION_KEYS,
    _REFERENCE_KEYS,
    _REQUEST_KEYS,
    _VERIFICATION_KEYS,
    _encode,
    _now_utc,
    _object,
    _thaw,
    _utc_timestamp,
    build_lean_request,
    encode_documentary_projection,
    make_documentary_projection,
    parse_documentary_projection,
    parse_lean_request,
)
from .mutable_files import sync_directory


def _rename_no_replace(source: Path, destination: Path) -> None:
    _rename_no_replace_base(
        source,
        destination,
        error_type=DocumentaryWarrantError,
        exists_message="documentary warrant destination already exists",
        error_prefix="could not atomically install documentary package",
    )


def run_lean_documentary_checker(
    lean_root: Path,
    request_path: Path,
    *,
    timeout_seconds: float = 30.0,
    output_limit: int = 2 * 1024 * 1024,
) -> CheckerRun:
    return _run_lean_documentary_checker_base(
        lean_root,
        request_path,
        timeout_seconds=timeout_seconds,
        output_limit=output_limit,
        popen=subprocess.Popen,
    )


def _parse_verification(raw: bytes):
    return _parse_verification_base(raw, max_verification_bytes=MAX_VERIFICATION_BYTES)


def _write_package_file(path: Path, data: bytes) -> None:
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
    descriptor = os.open(path, flags, 0o600)
    try:
        os.fchmod(descriptor, 0o600)
        view = memoryview(data)
        written = 0
        while written < len(view):
            written += os.write(descriptor, view[written:])
        os.fsync(descriptor)
    finally:
        os.close(descriptor)


def create_documentary_warrant_package(
    destination: Path,
    projection_raw: bytes,
    request_raw: bytes,
    *,
    lean_root: Path,
    timeout_seconds: float = 30.0,
    output_limit: int = 2 * 1024 * 1024,
    clock: Callable[[], datetime] = _now_utc,
) -> DocumentaryWarrantPackage:
    """Explicitly check and atomically persist one new documentary package."""

    if destination.is_symlink():
        raise DocumentaryWarrantError(
            "documentary warrant destination must not be a symlink"
        )
    if destination.name in ("", ".", ".."):
        raise DocumentaryWarrantError(
            "documentary warrant destination must name a package directory"
        )
    parent = destination.parent.resolve(strict=True)
    target = parent / destination.name
    if target.is_symlink():
        raise DocumentaryWarrantError(
            "documentary warrant destination must not be a symlink"
        )
    if target.exists():
        raise DocumentaryWarrantError("documentary warrant destination already exists")
    projection = parse_documentary_projection(projection_raw)
    if projection_raw != encode_documentary_projection(projection):
        raise DocumentaryWarrantError(
            "documentary projection must use canonical JSON bytes"
        )
    admission_request = parse_lean_request(request_raw, projection=projection)
    if request_raw != _encode(admission_request):
        raise DocumentaryWarrantError(
            "documentary admission request must use canonical JSON bytes"
        )
    if admission_request["checked_at"] is not None:
        raise DocumentaryWarrantError(
            "input admission request has already been stamped for checking"
        )
    request_document = _thaw(admission_request)
    assert isinstance(request_document, dict)
    request_document["checked_at"] = _utc_timestamp(clock())
    checked_request_raw = _encode(request_document)
    request = parse_lean_request(
        checked_request_raw,
        projection=projection,
        require_checked=True,
    )
    temporary = Path(tempfile.mkdtemp(prefix=f".{target.name}.", dir=parent))
    try:
        projection_path = temporary / "projection.json"
        request_path = temporary / "request.json"
        _write_package_file(projection_path, projection_raw)
        _write_package_file(request_path, checked_request_raw)
        run = run_lean_documentary_checker(
            lean_root,
            request_path,
            timeout_seconds=timeout_seconds,
            output_limit=output_limit,
        )
        verification = _runtime_verification(
            run.stdout,
            request,
            run.checker_identity,
            projection_raw,
            checked_request_raw,
        )
        verification_raw = _encode(verification)
        if len(verification_raw) > MAX_VERIFICATION_BYTES:
            raise DocumentaryWarrantError(
                f"runtime verification exceeds the {MAX_VERIFICATION_BYTES}-byte limit"
            )
        bundle = _validate_runtime_artifacts(
            projection,
            request,
            verification,
            run.stdout,
        )
        _write_package_file(temporary / "bundle.json", run.stdout)
        _write_package_file(temporary / "verification.json", verification_raw)
        sync_directory(temporary)
        _rename_no_replace(temporary, target)
        sync_directory(parent)
    except BaseException:
        if temporary.exists():
            shutil.rmtree(temporary)
        raise
    return DocumentaryWarrantPackage(target, projection, request, verification, bundle)


def load_documentary_warrant_package(path: Path) -> DocumentaryWarrantPackage:
    """Reload all retained bytes and reject a partial or tampered package."""

    try:
        package_metadata = path.lstat()
    except OSError as exc:
        raise DocumentaryWarrantError(
            f"documentary warrant package is unavailable: {exc}"
        ) from exc
    if stat.S_ISLNK(package_metadata.st_mode) or not stat.S_ISDIR(package_metadata.st_mode):
        raise DocumentaryWarrantError(
            "documentary warrant package must be a non-symlink directory"
        )
    package_path = path.resolve(strict=True)
    actual = frozenset(item.name for item in package_path.iterdir())
    expected = frozenset(_PACKAGE_FILENAMES)
    if actual != expected:
        raise DocumentaryWarrantError(
            "documentary warrant package has missing or unexpected files"
        )
    limits = {
        "projection.json": MAX_PROJECTION_BYTES,
        "request.json": MAX_REQUEST_BYTES,
        "bundle.json": MAX_BUNDLE_BYTES,
        "verification.json": MAX_VERIFICATION_BYTES,
    }

    def read_retained(filename: str) -> bytes:
        retained = package_path / filename
        try:
            metadata = retained.lstat()
        except OSError as exc:
            raise DocumentaryWarrantError(
                f"retained file is unavailable: {filename}: {exc}"
            ) from exc
        if stat.S_ISLNK(metadata.st_mode) or not stat.S_ISREG(metadata.st_mode):
            raise DocumentaryWarrantError(
                f"retained file must be a regular non-symlink file: {filename}"
            )
        if metadata.st_size > limits[filename]:
            raise DocumentaryWarrantError(
                f"retained file exceeds its byte limit: {filename}"
            )
        try:
            return retained.read_bytes()
        except OSError as exc:
            raise DocumentaryWarrantError(
                f"could not read retained file {filename}: {exc}"
            ) from exc

    projection_raw = read_retained("projection.json")
    projection = parse_documentary_projection(projection_raw)
    if projection_raw != encode_documentary_projection(projection):
        raise DocumentaryWarrantError(
            "retained documentary projection is not canonical"
        )
    request_raw = read_retained("request.json")
    request = parse_lean_request(
        request_raw,
        projection=projection,
        require_checked=True,
    )
    if request_raw != _encode(request):
        raise DocumentaryWarrantError(
            "retained documentary request is not canonical"
        )
    verification = _parse_verification(read_retained("verification.json"))
    bundle_raw = read_retained("bundle.json")
    bundle = _validate_runtime_artifacts(
        projection,
        request,
        verification,
        bundle_raw,
    )
    return DocumentaryWarrantPackage(
        package_path,
        projection,
        request,
        verification,
        bundle,
    )


def render_documentary_warrant(package: DocumentaryWarrantPackage) -> str:
    """Render the checked documentary boundary without displaying AI prose."""

    request = package.request
    verification = package.verification
    claim = _object(_thaw(request["claim"]), "request.claim")
    payload = json.loads(str(claim["assertion"]))
    digest = _object(
        _thaw(verification["artifact_digest"]),
        "verification.artifact_digest",
    )

    def display(value: object) -> str:
        return json.dumps(str(value), ensure_ascii=True)[1:-1]

    return "\n".join(
        [
            "AI-response documentary warrant",
            f"D: {display(claim['id'])}",
            f"ModelCall: {display(payload[1])} at response SHA-256 {display(payload[2])}",
            f"Exact UTF-8 response span: [{payload[3]}, {payload[4]})",
            f"Representation: {display(payload[5])} at content SHA-256 {display(payload[6])}",
            f"Documentary premise: {display(request['reason_variable'])}:D",
            f"Context: {display(request['context_id'])}",
            f"Check: {display(verification['method'])} — {display(verification['status'])}",
            f"Checker revision: {display(verification['checker_revision'])}",
            f"Retained bundle SHA-256: {display(digest['value'])}",
            "Boundary: this records only that the model produced the exact span.",
            "No substantive claim F or bridge D → F is present or admitted.",
        ]
    )
