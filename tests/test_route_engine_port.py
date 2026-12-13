"""Unit tests for the capability-specific RouteEnginePort seam."""

from __future__ import annotations

from pathlib import Path
import tempfile
import unittest

from mrw.route_checker import (
    LeanRouteSearchAdapter,
    adapter_for_verification,
    current_adapter,
    current_engine,
    fingerprint,
    registry,
)
from mrw.route_engine import DEFAULT_ADAPTER, EngineDescriptor, adapter_for
from mrw.route_records import digest, encode, example, read_record, run

ROOT = Path(__file__).resolve().parents[1]
EUCLID = ROOT / "docs" / "JUSTIFICATION_EUCLID_EXAMPLE.md"


class _FakeRouteEngine:
    def __init__(self) -> None:
        known = registry()
        engine_id = known["current"]
        entry = known["engines"][engine_id]
        self.descriptor = EngineDescriptor(
            engine_id=engine_id,
            adapter=DEFAULT_ADAPTER,
            fingerprint=fingerprint(entry),
            supported_profiles=frozenset({"mrw-j0-routes-v1"}),
        )
        self.calls: list[dict[str, object]] = []

    def setup(self, assets, cache):
        return {"ready": True, "path": str(cache), "built": False}

    def verify_installation(self, cache):
        return Path(cache) / "fake-engine"

    def execute(self, cache, request):
        self.calls.append(request)
        by_id = {a["id"]: a for a in request["admissions"]}
        context = request["context"]
        response = {
            "schema": "mrw.route-response",
            "version": 1,
            "request_id": request["id"],
            "request": request,
            "context": {
                "id": context["id"],
                "profile_id": context["profile"],
                "admissions": [{"id": i, "formula": by_id[i]["formula"]} for i in context["admissions"]],
            },
            "goal": request["goal"],
            "routes": [],
            "statistics": {
                "known_routes": 0,
                "attempted_pairs": 0,
                "completed_rounds": 1,
                "limits_hit": [],
            },
        }
        verification = {
            "method": "Lean bounded route search / checkCertificate",
            "engine": self.descriptor.engine_id,
            "engine_fingerprint": self.descriptor.fingerprint,
            "input_sha256": digest(encode(request)),
            "output_sha256": digest(encode(response)),
            "checked_at": "2026-12-12T00:00:00Z",
            "outcome": "checked_relative_to_admissions",
            "stderr": "",
        }
        return response, verification

    def verify_retained_record(self, verification, request, response):
        current_adapter().verify_retained_record(verification, request, response)


class RouteEnginePortTests(unittest.TestCase):
    def test_current_adapter_preserves_existing_engine_identity(self) -> None:
        adapter = current_adapter()
        self.assertIsInstance(adapter, LeanRouteSearchAdapter)
        self.assertEqual(adapter.descriptor.engine_id, registry()["current"])
        self.assertEqual(adapter.descriptor.adapter, DEFAULT_ADAPTER)
        self.assertEqual(adapter.descriptor.fingerprint, fingerprint(current_engine()))
        self.assertIn("mrw-j0-routes-v1", adapter.descriptor.supported_profiles)

    def test_injected_engine_runs_without_monkeypatching_checker(self) -> None:
        fake = _FakeRouteEngine()
        req = example(EUCLID)
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp).resolve()
            project = base / "project"
            project.mkdir()
            store = base / "justification-store"
            cache = base / "cache"
            result = run(store, str(project), req, cache, engine=fake)
            self.assertEqual(len(fake.calls), 1)
            reloaded = read_record(store, result["revision"])
            self.assertEqual(reloaded["request"]["id"], req["id"])
            self.assertEqual(reloaded["verification"]["engine"], fake.descriptor.engine_id)

    def test_unknown_adapter_and_unknown_engine_fail_closed(self) -> None:
        with self.assertRaisesRegex(ValueError, "Unknown retained checker adapter"):
            adapter_for("future-engine", {"adapter": "nonexistent-adapter"}, "0" * 64)
        with self.assertRaisesRegex(ValueError, "Unknown retained checker identity"):
            adapter_for_verification({"engine": "unknown-engine-v99"})


if __name__ == "__main__":
    unittest.main()
