"""Prepared request validation, preview rendering, and terminal ModelCall encoding."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
from typing import Callable, Mapping

from ._json import (
    encode_json_line,
    freeze_json as _freeze_json,
    thaw_json as _plain_json,
)
from .artifact_context import stable_paths
from .model_projection import parse_terminal_model_call

ADAPTER_VERSION = "openai-responses-v1"
PROVIDER = "openai"
RESPONSES_URL = "https://api.openai.com/v1/responses"
MAX_PREPARED_REQUEST_BYTES = 1024 * 1024
HARD_MAX_REQUEST_BODY_BYTES = 256 * 1024
HARD_MAX_PROVIDER_RESPONSE_BYTES = 1024 * 1024
HARD_MAX_OUTPUT_TOKENS = 16384
HARD_MAX_TIMEOUT_SECONDS = 300
_PURPOSES = {
    "general_question", "definition_explanation", "result_explanation", "source_suggestion",
    "strategic_hint", "intermediate_lemma", "proof_outline", "critique",
    "worked_solution", "computation",
}
_SPEC_KEYS = {
    "initiated_by", "target", "purpose", "request_text", "context_refs",
    "effective_input", "limits", "in_reply_to",
}
_LIMIT_KEYS = {
    "max_request_body_bytes", "max_provider_response_bytes",
    "max_output_tokens", "timeout_seconds",
}
_TARGET_KINDS = {"Problem", "ReviewItem", "MathematicalObject", "WorkArtifact", "VersionedSpan"}
_CONTEXT_KINDS = {
    "VersionedSpan", "SourceOccurrence", "Representation", "WorkArtifact",
}


class OpenAIResponseError(ValueError):
    """Raised before a finalized ModelCall can be created."""


@dataclass(frozen=True)
class PreparedOperation:
    request: Mapping[str, object]
    requested_model: str
    body: bytes
    output: Path
    timeout_seconds: int
    max_request_body_bytes: int
    max_provider_response_bytes: int
    max_output_tokens: int


@dataclass(frozen=True)
class TransportResult:
    status: int
    body: bytes


@dataclass(frozen=True)
class ResponseClassification:
    status: str
    response_id: str | None
    resolved_model: str | None
    raw_response: str | None


def _unique_object(pairs: list[tuple[str, object]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for key, value in pairs:
        if key in result:
            raise OpenAIResponseError(f"duplicate JSON key: {key}")
        result[key] = value
    return result


def _standard_number(value: str) -> None:
    raise OpenAIResponseError(f"non-standard JSON number: {value}")


def _utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _next_timestamp(clock: Callable[[], str], lower_bound: str | None = None) -> str:
    value = clock()
    try:
        parsed = datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ")
    except (TypeError, ValueError) as exc:
        raise OpenAIResponseError("application clock returned a noncanonical UTC time") from exc
    if parsed.strftime("%Y-%m-%dT%H:%M:%SZ") != value:
        raise OpenAIResponseError("application clock returned a noncanonical UTC time")
    return max(value, lower_bound) if lower_bound is not None else value


def _object(value: object, path: str) -> dict[str, object]:
    if not isinstance(value, dict):
        raise OpenAIResponseError(f"{path} must be a JSON object")
    return value


def _string(value: object, path: str) -> str:
    if not isinstance(value, str) or not value:
        raise OpenAIResponseError(f"{path} must be a non-empty string")
    try:
        value.encode("utf-8", errors="strict")
    except UnicodeEncodeError as exc:
        raise OpenAIResponseError(f"{path} is not strict Unicode") from exc
    return value


def _reference(
    value: object, path: str, *, allowed_kinds: set[str] | None = None
) -> dict[str, str]:
    result = _object(value, path)
    if set(result) not in ({"kind", "id"}, {"kind", "id", "revision"}):
        raise OpenAIResponseError(f"{path} has wrong fields")
    reference = {key: _string(item, f"{path}.{key}") for key, item in result.items()}
    if allowed_kinds is not None and reference["kind"] not in allowed_kinds:
        raise OpenAIResponseError(f"{path}.kind is not recognized")
    return reference


def _positive_int(value: object, path: str, maximum: int) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not 0 < value <= maximum:
        raise OpenAIResponseError(f"{path} must be an integer from 1 through {maximum}")
    return value


def _validate_input(value: object) -> None:
    if isinstance(value, str):
        _string(value, "prepared_request.effective_input.input")
        return
    if not isinstance(value, list) or not value:
        raise OpenAIResponseError(
            "prepared_request.effective_input.input must be nonempty text or messages"
        )
    for message_index, message_value in enumerate(value):
        path = f"prepared_request.effective_input.input[{message_index}]"
        message = _object(message_value, path)
        if set(message) != {"role", "content"} or message["role"] != "user":
            raise OpenAIResponseError(f"{path} must contain only role=user and content")
        content = message["content"]
        if not isinstance(content, list) or not content:
            raise OpenAIResponseError(f"{path}.content must be a nonempty array")
        for content_index, part_value in enumerate(content):
            part_path = f"{path}.content[{content_index}]"
            part = _object(part_value, part_path)
            if set(part) != {"type", "text"} or part["type"] != "input_text":
                raise OpenAIResponseError(
                    f"{part_path} must contain only type=input_text and text"
                )
            _string(part["text"], f"{part_path}.text")


def encode_canonical(value: object) -> bytes:
    return encode_json_line(value)


def parse_prepared_request(raw: bytes) -> dict[str, object]:
    """Validate transient input made only from ModelCall request-side fields."""

    if len(raw) > MAX_PREPARED_REQUEST_BYTES:
        raise OpenAIResponseError("prepared request exceeds its byte limit")
    try:
        spec = json.loads(
            raw.decode("utf-8", errors="strict"),
            object_pairs_hook=_unique_object,
            parse_constant=_standard_number,
        )
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise OpenAIResponseError("prepared request is not strict JSON") from exc
    spec = _object(spec, "prepared_request")
    if set(spec) != _SPEC_KEYS:
        raise OpenAIResponseError("prepared_request has wrong fields")
    for key in ("initiated_by", "request_text"):
        _string(spec[key], f"prepared_request.{key}")
    if spec["purpose"] not in _PURPOSES:
        raise OpenAIResponseError("prepared_request.purpose is not recognized")
    target = _reference(
        spec["target"], "prepared_request.target", allowed_kinds=_TARGET_KINDS
    )
    if target["kind"] == "VersionedSpan" and "revision" not in target:
        raise OpenAIResponseError("prepared_request.target.revision is required for a passage")
    if spec["in_reply_to"] is not None:
        _string(spec["in_reply_to"], "prepared_request.in_reply_to")
    context_refs = spec["context_refs"]
    if not isinstance(context_refs, list):
        raise OpenAIResponseError("prepared_request.context_refs must be an array")
    for index, reference in enumerate(context_refs):
        _reference(
            reference,
            f"prepared_request.context_refs[{index}]",
            allowed_kinds=_CONTEXT_KINDS,
        )
    effective = _object(spec["effective_input"], "prepared_request.effective_input")
    if not set(effective).issubset({"instructions", "input"}) or "input" not in effective:
        raise OpenAIResponseError("prepared_request.effective_input has wrong fields")
    if "instructions" in effective:
        _string(effective["instructions"], "prepared_request.effective_input.instructions")
    _validate_input(effective["input"])
    limits = _object(spec["limits"], "prepared_request.limits")
    if set(limits) != _LIMIT_KEYS:
        raise OpenAIResponseError("prepared_request.limits has wrong fields")
    _positive_int(limits["max_request_body_bytes"], "prepared_request.limits.max_request_body_bytes", HARD_MAX_REQUEST_BODY_BYTES)
    _positive_int(limits["max_provider_response_bytes"], "prepared_request.limits.max_provider_response_bytes", HARD_MAX_PROVIDER_RESPONSE_BYTES)
    _positive_int(limits["max_output_tokens"], "prepared_request.limits.max_output_tokens", HARD_MAX_OUTPUT_TOKENS)
    _positive_int(limits["timeout_seconds"], "prepared_request.limits.timeout_seconds", HARD_MAX_TIMEOUT_SECONDS)
    return spec


def prepare_operation(
    spec: Mapping[str, object], model: str, output: Path
) -> PreparedOperation:
    requested_model = _string(model, "requested model")
    snapshot = parse_prepared_request(encode_canonical(spec))
    effective = snapshot["effective_input"]
    limits = snapshot["limits"]
    assert isinstance(effective, dict) and isinstance(limits, dict)
    body = {
        "model": requested_model,
        "input": effective["input"],
        "max_output_tokens": limits["max_output_tokens"],
        "store": False,
    }
    if "instructions" in effective:
        body["instructions"] = effective["instructions"]
    body_bytes = encode_canonical(body)
    if len(body_bytes) > limits["max_request_body_bytes"]:
        raise OpenAIResponseError("request body exceeds its configured byte limit")
    snapshot_limits = snapshot["limits"]
    assert isinstance(snapshot_limits, dict)
    return PreparedOperation(
        _freeze_json(snapshot),
        requested_model,
        body_bytes,
        Path(output),
        int(snapshot_limits["timeout_seconds"]),
        int(snapshot_limits["max_request_body_bytes"]),
        int(snapshot_limits["max_provider_response_bytes"]),
        int(snapshot_limits["max_output_tokens"]),
    )


def render_preview(
    operation: PreparedOperation,
    *,
    confirmation_prompt: str = (
        "Type SEND to transmit exactly the displayed request-body bytes: "
    ),
) -> str:
    request = operation.request
    return "\n".join(
        (
            "OpenAI Responses API request preview",
            "Method: POST",
            f"Endpoint: {RESPONSES_URL}",
            f"Requested model: {operation.requested_model}",
            "Non-secret headers:",
            "  Content-Type: application/json",
            "Complete UTF-8 JSON request body:",
            operation.body.decode("utf-8").removesuffix("\n"),
            "Selected context references:",
            json.dumps(_plain_json(request["context_refs"]), ensure_ascii=False, sort_keys=True),
            "Transmitted instructions and input:",
            json.dumps(_plain_json(request["effective_input"]), ensure_ascii=False, sort_keys=True),
            "Enforced limits:",
            json.dumps(_plain_json(request["limits"]), ensure_ascii=False, sort_keys=True),
            f"Output destination: {stable_paths(str(operation.output))}",
            "OpenAI data handling remains governed by its policies; store:false does not claim to disable every form of processing or retention.",
            confirmation_prompt,
        )
    )


def _terminal_record(
    operation: PreparedOperation,
    call_id: str,
    requested_at: str,
    completed_at: str,
    finalized_at: str,
    classification: ResponseClassification,
) -> dict[str, object]:
    request = operation.request
    text = classification.raw_response
    limits = request["limits"]
    assert isinstance(limits, Mapping)
    return {
        "schema": "mrw.model-call",
        "schema_version": 1,
        "id": call_id,
        "initiated_by": request["initiated_by"],
        "target": _plain_json(request["target"]),
        "purpose": request["purpose"],
        "request_text": request["request_text"],
        "context_refs": _plain_json(request["context_refs"]),
        "effective_input": _plain_json(request["effective_input"]),
        "provider": PROVIDER,
        "requested_model": operation.requested_model,
        "resolved_model": classification.resolved_model,
        "adapter_version": ADAPTER_VERSION,
        "limits": {
            **_plain_json(limits),
            "request_body_utf8_bytes": len(operation.body),
        },
        "settings": {"store": False},
        "in_reply_to": request["in_reply_to"],
        "requested_at": requested_at,
        "completed_at": completed_at,
        "finalized_at": finalized_at,
        "status": classification.status,
        "response_id": classification.response_id,
        "raw_response": text,
        "raw_response_digest": (
            sha256(text.encode("utf-8")).hexdigest() if text is not None else None
        ),
    }


def _serialize_terminal(record: Mapping[str, object]) -> bytes:
    raw = encode_canonical(record)
    parse_terminal_model_call(raw)
    return raw
