"""One explicit, bounded OpenAI Responses API operation.

The adapter creates only a finalized ``ModelCall``.  It does not project model
output, admit a premise, invoke Lean, or submit a follow-up request.
"""

from __future__ import annotations

from contextlib import contextmanager
from hashlib import sha256
import os
from pathlib import Path
from typing import Callable, Mapping
from urllib.request import build_opener
from uuid import uuid4

from .artifact_context import CURRENT, stable_paths
from .model_projection import MAX_MODEL_CALL_BYTES
from .openai_request import (
    ADAPTER_VERSION,
    HARD_MAX_OUTPUT_TOKENS,
    HARD_MAX_PROVIDER_RESPONSE_BYTES,
    HARD_MAX_REQUEST_BODY_BYTES,
    HARD_MAX_TIMEOUT_SECONDS,
    MAX_PREPARED_REQUEST_BYTES,
    PROVIDER,
    RESPONSES_URL,
    OpenAIResponseError,
    PreparedOperation,
    ResponseClassification,
    TransportResult,
    _CONTEXT_KINDS,
    _LIMIT_KEYS,
    _PURPOSES,
    _SPEC_KEYS,
    _TARGET_KINDS,
    _freeze_json,
    _next_timestamp,
    _object,
    _plain_json,
    _positive_int,
    _reference,
    _serialize_terminal,
    _standard_number,
    _string,
    _terminal_record,
    _unique_object,
    _utc_now,
    _validate_input,
    encode_canonical,
    parse_prepared_request,
    prepare_operation,
    render_preview,
)
from .openai_transport import (
    Transport,
    _RejectRedirect,
    _decode_provider_json,
    _validate_provider_unicode,
    classify_response,
    http_transport as _http_transport_base,
)
from .outline_primitives import directory
from .private_persistence import persist_private_new


def http_transport(
    method: str,
    endpoint: str,
    body: bytes,
    headers: Mapping[str, str],
    timeout: int,
    max_response_bytes: int,
) -> TransportResult:
    return _http_transport_base(
        method,
        endpoint,
        body,
        headers,
        timeout,
        max_response_bytes,
        opener_builder=build_opener,
    )


def install_atomic_no_overwrite(destination: Path, raw: bytes) -> None:
    """Publish complete bytes with fsync and an atomic no-replace hard link."""
    persist_private_new(destination, raw, error_type=OpenAIResponseError)


@contextmanager
def reserve_output(destination: Path):
    """Exclusively reserve one output name without exposing a ModelCall."""

    context = CURRENT.get()
    if context:
        reservation_root = context.runtime / "reservations"
        directory(reservation_root)
        reservation = reservation_root / (sha256(str(stable_paths(str(destination))).encode()).hexdigest() + ".reserve")
    else:
        reservation = destination.parent / f".{destination.name}.request-assistance.reserve"
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
    if hasattr(os, "O_NOFOLLOW"):
        flags |= os.O_NOFOLLOW
    descriptor = -1
    identity = None
    primary = None
    try:
        descriptor = os.open(reservation, flags, 0o600)
    except FileExistsError as exc:
        raise OpenAIResponseError(f"output is reserved: {destination}") from exc
    try:
        metadata = os.fstat(descriptor)
        identity = (metadata.st_dev, metadata.st_ino)
        try:
            os.lstat(destination)
        except FileNotFoundError:
            pass
        else:
            raise OpenAIResponseError(f"output already exists: {destination}")
        yield
    except BaseException as exc:
        primary = exc
        raise
    finally:
        cleanup_failures = []
        for attempt in range(2):
            try:
                current = reservation.lstat()
                if identity is None or (current.st_dev, current.st_ino) == identity:
                    reservation.unlink()
                break
            except FileNotFoundError:
                break
            except OSError as exc:
                if attempt:
                    cleanup_failures.append(f"reservation cleanup failed: {exc}")
        if descriptor >= 0:
            try:
                os.close(descriptor)
            except OSError as exc:
                cleanup_failures.append(f"reservation descriptor close failed: {exc}")
        if cleanup_failures:
            detail = "; ".join(cleanup_failures)
            if primary is not None and hasattr(primary, "add_note"):
                primary.add_note(detail)
            elif primary is None:
                raise OpenAIResponseError(detail)


def execute_confirmed(
    operation: PreparedOperation,
    api_key: str,
    *,
    transport: Transport | None = None,
    clock: Callable[[], str] = _utc_now,
    id_generator: Callable[[], str] = lambda: f"model-call-{uuid4()}",
    installer: Callable[[Path, bytes], None] = install_atomic_no_overwrite,
) -> bytes:
    """Make at most one POST and retain its terminal ModelCall."""

    active_transport = http_transport if transport is None else transport
    call_id = _string(id_generator(), "generated ModelCall id")
    requested_at = _next_timestamp(clock)
    completed_at = requested_at
    finalized_at = requested_at
    try:
        result = active_transport(
            "POST",
            RESPONSES_URL,
            operation.body,
            {
                "Content-Type": "application/json",
                "Authorization": f"Bearer {api_key}",
            },
            operation.timeout_seconds,
            operation.max_provider_response_bytes,
        )
        if len(result.body) > operation.max_provider_response_bytes:
            raise OpenAIResponseError("OpenAI provider response exceeds its byte limit")
        if result.status != 200:
            raise OpenAIResponseError(f"OpenAI Responses API returned HTTP {result.status}")
        classification = classify_response(result.body)
        completed_at = _next_timestamp(clock, requested_at)
        finalized_at = completed_at
        finalized_at = _next_timestamp(clock, completed_at)
        raw = _serialize_terminal(
            _terminal_record(
                operation,
                call_id,
                requested_at,
                completed_at,
                finalized_at,
                classification,
            )
        )
        if len(raw) > MAX_MODEL_CALL_BYTES:
            raise OpenAIResponseError("terminal ModelCall exceeds its byte limit")
    except (Exception, KeyboardInterrupt) as exc:
        classification = ResponseClassification("failed", None, None, None)
        raw = _serialize_terminal(
            _terminal_record(
                operation,
                call_id,
                requested_at,
                completed_at,
                finalized_at,
                classification,
            )
        )
        installer(operation.output, raw)
        if isinstance(exc, KeyboardInterrupt):
            raise
        raise OpenAIResponseError(
            "provider request failed; finalized failed ModelCall retained"
        ) from None
    installer(operation.output, raw)
    return raw


def request_assistance(
    request: Mapping[str, object],
    model: str,
    output: Path,
    api_key: str,
    *,
    confirmation: Callable[[str], str],
    preview: Callable[[str], None],
    transport: Transport | None = None,
    clock: Callable[[], str] = _utc_now,
    id_generator: Callable[[], str] = lambda: f"model-call-{uuid4()}",
    installer: Callable[[Path, bytes], None] = install_atomic_no_overwrite,
) -> bytes | None:
    """Complete every preflight before preview, confirmation, and transport."""

    try:
        snapshot = parse_prepared_request(encode_canonical(_plain_json(request)))
    except (TypeError, ValueError, UnicodeEncodeError) as exc:
        if isinstance(exc, OpenAIResponseError):
            raise
        raise OpenAIResponseError("prepared request is not valid JSON data") from exc
    _string(model, "requested model")
    if not api_key:
        raise OpenAIResponseError("OPENAI_API_KEY is not configured")
    destination = Path(output)
    try:
        os.lstat(destination)
    except FileNotFoundError:
        pass
    else:
        raise OpenAIResponseError(f"output already exists: {destination}")
    if not destination.parent.is_dir():
        raise OpenAIResponseError("output parent directory does not exist")
    operation = prepare_operation(snapshot, model, destination)
    rendered = render_preview(operation)
    preview(rendered)
    try:
        answer = confirmation(rendered)
    except (EOFError, KeyboardInterrupt):
        return None
    if answer != "SEND":
        return None
    with reserve_output(destination):
        return execute_confirmed(
            operation,
            api_key,
            transport=http_transport if transport is None else transport,
            clock=clock,
            id_generator=id_generator,
            installer=installer,
        )
