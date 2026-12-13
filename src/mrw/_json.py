"""Strict UTF-8 JSON parsing, canonical serialization, and freeze/thaw leaves.

Zero internal MRW domain dependencies. Callers pass their own exception type
so domain error contracts remain unchanged.

IMPORTANT: MRW hashes two distinct canonical JSON encodings into immutable
digests — compact JSON without a trailing newline (``encode_compact_json``) and
JSON terminated by a single LF byte (``encode_json_line``). Never swap them.
"""

from __future__ import annotations

from collections.abc import Mapping
from hashlib import sha256
import json
from types import MappingProxyType
from typing import Any, Type


class DuplicateKeyError(ValueError):
    """Raised when a JSON object contains duplicate keys."""


class NonstandardJsonConstantError(ValueError):
    """Raised when JSON contains NaN, Infinity, or -Infinity."""


def reject_duplicate_keys(pairs: list[tuple[str, object]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for key, value in pairs:
        if key in result:
            raise DuplicateKeyError(key)
        result[key] = value
    return result


def reject_nonstandard_json_constant(value: str) -> None:
    raise NonstandardJsonConstantError(value)


def thaw_json(value: object) -> object:
    """Recursively convert frozen mappings/tuples back into plain dicts/lists."""
    if isinstance(value, Mapping):
        return {str(key): thaw_json(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [thaw_json(item) for item in value]
    return value


def freeze_json(value: Any, *, strict_scalars: bool = False) -> Any:
    """Recursively freeze dicts/lists into MappingProxyType/tuple."""
    if isinstance(value, Mapping):
        return MappingProxyType({str(key): freeze_json(item, strict_scalars=strict_scalars) for key, item in value.items()})
    if isinstance(value, (list, tuple)):
        return tuple(freeze_json(item, strict_scalars=strict_scalars) for item in value)
    if strict_scalars and value is not None and not isinstance(value, (bool, int, float, str)):
        raise TypeError(f"unsupported JSON value: {type(value).__name__}")
    return value


def encode_compact_json(value: object) -> bytes:
    """Canonical sorted-key UTF-8 JSON with NO trailing newline."""
    return json.dumps(
        thaw_json(value),
        ensure_ascii=False,
        allow_nan=False,
        separators=(",", ":"),
        sort_keys=True,
    ).encode("utf-8", errors="strict")


def encode_json_line(value: object) -> bytes:
    """Canonical sorted-key UTF-8 JSON WITH a single trailing LF byte."""
    return (
        json.dumps(
            thaw_json(value),
            ensure_ascii=False,
            allow_nan=False,
            separators=(",", ":"),
            sort_keys=True,
        )
        + "\n"
    ).encode("utf-8", errors="strict")


def sha256_hex(raw: bytes) -> str:
    return sha256(raw).hexdigest()


def find_unsafe_terminal_char(value: str, *, allow_multiline: bool = False) -> str | None:
    """Return the first unsafe control or Unicode bidi-override character, if any."""
    for ch in value:
        code = ord(ch)
        if allow_multiline and ch in ("\n", "\t"):
            continue
        if (
            code < 0x20
            or 0x7F <= code <= 0x9F
            or code in (0x061C, 0x200E, 0x200F)
            or 0x202A <= code <= 0x202E
            or 0x2066 <= code <= 0x2069
        ):
            return ch
    return None


def validate_json_tree(
    value: object,
    description: str,
    *,
    error_type: Type[ValueError] = ValueError,
    max_depth: int = 100,
    depth: int = 0,
) -> None:
    if depth > max_depth:
        raise error_type(f"{description} JSON nesting exceeds {max_depth} levels")
    if isinstance(value, str):
        try:
            value.encode("utf-8", errors="strict")
        except UnicodeEncodeError as exc:
            raise error_type(f"{description} contains non-Unicode string data") from exc
    elif isinstance(value, dict):
        for key, item in value.items():
            validate_json_tree(key, description, error_type=error_type, max_depth=max_depth, depth=depth + 1)
            validate_json_tree(item, description, error_type=error_type, max_depth=max_depth, depth=depth + 1)
    elif isinstance(value, list):
        for item in value:
            validate_json_tree(item, description, error_type=error_type, max_depth=max_depth, depth=depth + 1)


def strict_json_loads(
    raw: bytes,
    description: str = "JSON document",
    *,
    max_bytes: int | None = None,
    error_type: Type[ValueError] = ValueError,
    require_object: bool = True,
    max_depth: int | None = 100,
) -> Any:
    if not isinstance(raw, bytes):
        raise TypeError(f"raw {description} must be bytes")
    if max_bytes is not None and len(raw) > max_bytes:
        raise error_type(f"{description} exceeds the {max_bytes}-byte limit")
    try:
        text = raw.decode("utf-8", errors="strict")
    except UnicodeDecodeError as exc:
        raise error_type(f"{description} is not strict UTF-8") from exc
    try:
        parsed = json.loads(
            text,
            object_pairs_hook=reject_duplicate_keys,
            parse_constant=reject_nonstandard_json_constant,
        )
    except DuplicateKeyError as exc:
        raise error_type(f"{description} contains duplicate JSON key: {exc}") from exc
    except NonstandardJsonConstantError as exc:
        raise error_type(f"{description} contains non-standard JSON number: {exc}") from exc
    except json.JSONDecodeError as exc:
        raise error_type(f"{description} is not valid JSON: {exc.msg}") from exc
    except RecursionError as exc:
        raise error_type(f"{description} JSON nesting is excessive") from exc
    if require_object and not isinstance(parsed, dict):
        raise error_type(f"{description} must be a JSON object")
    if max_depth is not None:
        validate_json_tree(parsed, description, error_type=error_type, max_depth=max_depth)
    return parsed
