"""Bounded HTTPS transport and strict Responses API payload classifier."""

from __future__ import annotations

import json
import socket
from typing import Callable, Mapping
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

from .openai_request import (
    OpenAIResponseError,
    ResponseClassification,
    TransportResult,
    _object,
    _standard_number,
    _string,
    _unique_object,
)

Transport = Callable[[str, str, bytes, Mapping[str, str], int, int], TransportResult]


class _RejectRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):  # noqa: ANN001
        return None


def http_transport(
    method: str,
    endpoint: str,
    body: bytes,
    headers: Mapping[str, str],
    timeout: int,
    max_response_bytes: int,
    *,
    opener_builder=build_opener,
) -> TransportResult:
    """Make one bounded request; redirects are terminal HTTP failures."""

    request = Request(endpoint, data=body, headers=dict(headers), method=method)
    opener = opener_builder(_RejectRedirect())
    try:
        with opener.open(request, timeout=timeout) as response:
            raw = response.read(max_response_bytes + 1)
            status = response.status
            response_headers = getattr(response, "headers", {})
            declared = response_headers.get("Content-Length")
    except HTTPError as exc:
        raise OpenAIResponseError(f"OpenAI Responses API returned HTTP {exc.code}") from None
    except (URLError, socket.timeout, TimeoutError) as exc:
        raise OpenAIResponseError(f"OpenAI Responses API transport failed: {type(exc).__name__}") from None
    if len(raw) > max_response_bytes:
        raise OpenAIResponseError("OpenAI provider response exceeds its byte limit")
    if declared is not None:
        try:
            declared_length = int(declared)
        except ValueError:
            raise OpenAIResponseError("OpenAI provider returned invalid Content-Length") from None
        if declared_length > max_response_bytes:
            raise OpenAIResponseError("OpenAI provider response exceeds its byte limit")
        if declared_length != len(raw):
            raise OpenAIResponseError("OpenAI provider response body was truncated")
    return TransportResult(status, raw)


def _validate_provider_unicode(value: object, path: str) -> None:
    if isinstance(value, str):
        try:
            value.encode("utf-8", errors="strict")
        except UnicodeEncodeError as exc:
            raise OpenAIResponseError(f"{path} contains non-strict Unicode") from exc
    elif isinstance(value, dict):
        for key, item in value.items():
            _validate_provider_unicode(key, f"{path}.<key>")
            _validate_provider_unicode(item, f"{path}.{key}")
    elif isinstance(value, list):
        for index, item in enumerate(value):
            _validate_provider_unicode(item, f"{path}[{index}]")


def _decode_provider_json(raw: bytes) -> object:
    try:
        text = raw.decode("utf-8", errors="strict")
    except UnicodeDecodeError as exc:
        raise OpenAIResponseError("OpenAI provider response is not valid UTF-8") from exc
    try:
        value = json.loads(
            text,
            object_pairs_hook=_unique_object,
            parse_constant=_standard_number,
        )
    except (json.JSONDecodeError, RecursionError) as exc:
        raise OpenAIResponseError("OpenAI provider response is not valid JSON") from exc
    _validate_provider_unicode(value, "response")
    return value


def classify_response(raw: bytes) -> ResponseClassification:
    response = _object(_decode_provider_json(raw), "response")

    def provider_string(value: object, path: str) -> str | None:
        if not isinstance(value, str) or value == "":
            return None
        return _string(value, path)

    response_id = provider_string(response.get("id"), "response.id")
    model = provider_string(response.get("model"), "response.model")
    if response.get("status") in ("failed", "cancelled"):
        return ResponseClassification("failed", response_id, model, None)
    if response.get("status") != "completed":
        return ResponseClassification("incomplete", response_id, model, None)
    output = response.get("output")
    if not isinstance(output, list):
        return ResponseClassification("incomplete", response_id, model, None)
    messages: list[dict[str, object]] = []
    unexpected = False
    for item in output:
        if not isinstance(item, dict):
            unexpected = True
        elif item.get("type") == "reasoning":
            continue
        elif item.get("type") == "message" and item.get("role") == "assistant":
            messages.append(item)
        else:
            unexpected = True
    texts: list[str] = []
    refusals: list[str] = []
    unsupported = False
    for message in messages:
        contents = message.get("content")
        if not isinstance(contents, list):
            unsupported = True
            continue
        for part in contents:
            if not isinstance(part, dict):
                unsupported = True
            elif part.get("type") == "output_text" and isinstance(part.get("text"), str):
                text = part["text"]
                try:
                    text.encode("utf-8", errors="strict")
                except UnicodeEncodeError as exc:
                    raise OpenAIResponseError(
                        "response.output[].content[].text is not strict Unicode"
                    ) from exc
                texts.append(text)
            elif (
                part.get("type") == "refusal"
                and isinstance(part.get("refusal"), str)
                and part["refusal"]
            ):
                refusals.append(_string(part["refusal"], "response.output[].content[].refusal"))
            else:
                unsupported = True
    unambiguous = (texts + refusals)[0] if len(texts) + len(refusals) == 1 else None
    if refusals:
        return ResponseClassification("refused", response_id, model, unambiguous)
    if (
        response.get("object") != "response"
        or response_id is None
        or model is None
        or unexpected
        or unsupported
        or len(messages) != 1
        or messages[0].get("status") != "completed"
        or len(texts) != 1
        or texts[0] == ""
    ):
        return ResponseClassification("incomplete", response_id, model, unambiguous)
    return ResponseClassification("completed", response_id, model, texts[0])
