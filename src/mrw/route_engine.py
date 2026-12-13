"""Capability-specific port and registry for explicit offline justification engines.

Aligned with docs/INTEGRATION_BOUNDARIES.md (D01) and docs/DESIGN_RECONCILIATION.md
(D15):
- Never invoked on open, load, or listing; every execution is explicit and bounded.
- Historical retained records verify offline solely from immutable engine registry
  identities, without requiring the engine binary or toolchain to be installed.
- New engines (e.g., future selector kernels) register an explicit adapter name in
  ``mrw/data/route_runtime.json`` without altering existing engine fingerprints.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Protocol

DEFAULT_ADAPTER = "lean-j0-route-search"


@dataclass(frozen=True)
class EngineDescriptor:
    engine_id: str
    adapter: str
    fingerprint: str
    supported_profiles: frozenset[str]


class RouteEnginePort(Protocol):
    """Narrow port for one explicit, offline justification route/selector engine."""

    descriptor: EngineDescriptor

    def setup(self, assets: Path | str, cache: Path | str) -> dict[str, object]:
        """Explicitly verify/build/stage the pinned local engine (no implicit downloads)."""
        ...

    def verify_installation(self, cache: Path | str) -> Path:
        """Verify pinned host binary/manifest identity before and after execution."""
        ...

    def execute(self, cache: Path | str, request: dict[str, object]) -> tuple[dict[str, object], dict[str, object]]:
        """Run one explicit bounded check/search/selection; return (response, verification)."""
        ...

    def verify_retained_record(
        self,
        verification: dict[str, object],
        request: dict[str, object],
        response: dict[str, object],
    ) -> None:
        """Offline read-only validation of a retained record's engine identity & I/O digests."""
        ...


AdapterFactory = Callable[[str, dict[str, object], str], RouteEnginePort]
_ADAPTERS: dict[str, AdapterFactory] = {}


def register_adapter(name: str, factory: AdapterFactory) -> None:
    _ADAPTERS[name] = factory


def adapter_for(engine_id: str, engine_entry: dict[str, object], engine_fingerprint: str) -> RouteEnginePort:
    adapter_name = engine_entry.get("adapter", DEFAULT_ADAPTER)
    if not isinstance(adapter_name, str) or adapter_name not in _ADAPTERS:
        raise ValueError(
            "Unknown retained checker adapter; keep this record and use a version of MRW that supports this checker"
        )
    return _ADAPTERS[adapter_name](engine_id, engine_entry, engine_fingerprint)
