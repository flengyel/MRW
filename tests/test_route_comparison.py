import hashlib
import os
import subprocess
import tempfile
import unittest
from copy import deepcopy
from pathlib import Path
from unittest import mock

from mrw import route_comparison, route_records, route_schema, route_store

CACHE = os.environ.get("MRW_ROUTE_CHECKER_CACHE")
ROOT = Path(__file__).resolve().parents[1]
EUCLID_DOC = ROOT / "docs/JUSTIFICATION_EUCLID_EXAMPLE.md"

PROFILE = dict(
    id="mrw-j0-routes-v1",
    system="J0",
    syntax_version="justification-syntax-v1",
    rule_version="j0-hilbert-v1",
    checker="MRW.Justification.checkCertificate",
    checker_version="justification-checker-v1",
    constant_specification=None,
)


def _euclid_request(limits=None):
    req = route_schema.example(EUCLID_DOC)
    if limits is not None:
        req["limits"] = dict(limits)
    return req


def _three_admission_request(
    limits,
    request_id="11111111-1111-4111-8111-111111111111",
    context_id="22222222-2222-4222-8222-222222222222",
):
    """Build a valid request with three admissions in order:
    first and third share the identical reason formula for the goal;
    the middle admission is an unrelated atom.
    """
    src_text = "Bounded search boundary fixture with equal-formula distinct admission IDs.\n"
    src_sha = route_schema.digest(src_text.encode("utf-8"))
    source = dict(
        id="src-1",
        title="Boundary fixture",
        reference="mrw-fixture:boundary#0",
        source_revision=src_sha,
        sha256=src_sha,
        text=src_text,
    )
    ref = [dict(kind="SourcePassage", id="src-1", revision=src_sha)]
    goal_assertion = "Goal statement G."
    other_assertion = "Unrelated statement U."
    goal_hash = {"algorithm": "sha256", "value": route_schema.digest(goal_assertion.encode("utf-8"))}
    other_hash = {"algorithm": "sha256", "value": route_schema.digest(other_assertion.encode("utf-8"))}
    claims = [
        dict(
            id="G",
            display_name="Goal G",
            assertion=goal_assertion,
            description="Goal claim.",
            content_hash=goal_hash,
            representation_refs=ref,
        ),
        dict(
            id="U",
            display_name="Unrelated U",
            assertion=other_assertion,
            description="Unrelated claim.",
            content_hash=other_hash,
            representation_refs=ref,
        ),
    ]
    goal_atom = ["atom", {"id": "G", "content_hash": goal_hash}]
    other_atom = ["atom", {"id": "U", "content_hash": other_hash}]
    shared_formula = ["reason", ["variable", "shared-reason"], goal_atom]
    other_formula = ["reason", ["variable", "middle-reason"], other_atom]
    admissions = [
        dict(
            id="first-goal-ground",
            formula=deepcopy(shared_formula),
            basis_refs=ref,
            admitted_by={"kind": "person", "id": "local-reader"},
            at="2026-12-23T00:00:00Z",
            scope="First active ground for G",
            rationale="First admission with the shared reason formula for G.",
            supersedes=None,
        ),
        dict(
            id="middle-unrelated-ground",
            formula=other_formula,
            basis_refs=ref,
            admitted_by={"kind": "person", "id": "local-reader"},
            at="2026-12-23T00:00:00Z",
            scope="Middle unrelated ground",
            rationale="Occupies one route slot before the third ground.",
            supersedes=None,
        ),
        dict(
            id="third-goal-ground",
            formula=deepcopy(shared_formula),
            basis_refs=ref,
            admitted_by={"kind": "person", "id": "local-reader"},
            at="2026-12-23T00:00:00Z",
            scope="Third active ground for G",
            rationale="Distinct admission ID carrying the identical reason formula for G.",
            supersedes=None,
        ),
    ]
    req = dict(
        schema="mrw.route-request",
        version=1,
        id=request_id,
        profile=deepcopy(PROFILE),
        context=dict(
            id=context_id,
            profile=PROFILE["id"],
            predecessor=None,
            admissions=["first-goal-ground", "middle-unrelated-ground", "third-goal-ground"],
            added=["first-goal-ground", "middle-unrelated-ground", "third-goal-ground"],
            removed=[],
            change_kind="initial",
            created_at="2026-12-23T00:00:00Z",
            created_by={"kind": "person", "id": "local-reader"},
            rationale="Initial three-admission boundary context.",
        ),
        claims=claims,
        sources=[source],
        admissions=admissions,
        goal=goal_atom,
        limits=dict(limits),
        withdrawal=None,
    )
    return route_schema.parse_request(route_schema.encode(req))


def _node_limit_request(limits):
    """Build a valid request with one direct 1-node route and one 5-node MP route."""
    src_text = "Node-only limit boundary fixture.\n"
    src_sha = route_schema.digest(src_text.encode("utf-8"))
    source = dict(
        id="src-n",
        title="Node fixture",
        reference="mrw-fixture:nodes#0",
        source_revision=src_sha,
        sha256=src_sha,
        text=src_text,
    )
    ref = [dict(kind="SourcePassage", id="src-n", revision=src_sha)]
    p_text = "Premise P."
    q_text = "Goal Q."
    p_hash = {"algorithm": "sha256", "value": route_schema.digest(p_text.encode("utf-8"))}
    q_hash = {"algorithm": "sha256", "value": route_schema.digest(q_text.encode("utf-8"))}
    p_atom = ["atom", {"id": "P", "content_hash": p_hash}]
    q_atom = ["atom", {"id": "Q", "content_hash": q_hash}]
    req = dict(
        schema="mrw.route-request",
        version=1,
        id="33333333-3333-4333-8333-333333333333",
        profile=deepcopy(PROFILE),
        context=dict(
            id="44444444-4444-4444-8444-444444444444",
            profile=PROFILE["id"],
            predecessor=None,
            admissions=["direct-q", "premise-p", "imp-p-q"],
            added=["direct-q", "premise-p", "imp-p-q"],
            removed=[],
            change_kind="initial",
            created_at="2026-12-23T00:00:00Z",
            created_by={"kind": "person", "id": "local-reader"},
            rationale="Node-limit test context.",
        ),
        claims=[
            dict(id="P", display_name="P", assertion=p_text, description="P", content_hash=p_hash, representation_refs=ref),
            dict(id="Q", display_name="Q", assertion=q_text, description="Q", content_hash=q_hash, representation_refs=ref),
        ],
        sources=[source],
        admissions=[
            dict(
                id="direct-q",
                formula=["reason", ["variable", "direct"], q_atom],
                basis_refs=ref,
                admitted_by={"kind": "person", "id": "local-reader"},
                at="2026-12-23T00:00:00Z",
                scope="Direct",
                rationale="Direct 1-node ground for Q.",
                supersedes=None,
            ),
            dict(
                id="premise-p",
                formula=["reason", ["variable", "p"], p_atom],
                basis_refs=ref,
                admitted_by={"kind": "person", "id": "local-reader"},
                at="2026-12-23T00:00:00Z",
                scope="Premise",
                rationale="Ground for P.",
                supersedes=None,
            ),
            dict(
                id="imp-p-q",
                formula=["reason", ["variable", "pq"], ["implication", p_atom, q_atom]],
                basis_refs=ref,
                admitted_by={"kind": "person", "id": "local-reader"},
                at="2026-12-23T00:00:00Z",
                scope="Implication",
                rationale="Implication P -> Q needing 5 nodes when combined.",
                supersedes=None,
            ),
        ],
        goal=q_atom,
        limits=dict(limits),
        withdrawal=None,
    )
    return route_schema.parse_request(route_schema.encode(req))


def _synthetic_pair(
    *,
    parent_limits_hit=(),
    child_limits_hit=(),
    parent_routes=None,
    child_routes=None,
    removed=("c",),
    project_root="/tmp/mrw-synth",
):
    """Build valid parent and child route-result records for structural unit tests."""
    src_text = "Synthetic proof text.\n"
    src_sha = route_schema.digest(src_text.encode("utf-8"))
    source = dict(
        id="s0",
        title="Source",
        reference="mrw:synth#0",
        source_revision=src_sha,
        sha256=src_sha,
        text=src_text,
    )
    ref = [dict(kind="SourcePassage", id="s0", revision=src_sha)]
    g_text = "Goal G"
    g_hash = {"algorithm": "sha256", "value": route_schema.digest(g_text.encode("utf-8"))}
    g_atom = ["atom", {"id": "G", "content_hash": g_hash}]
    f_c = ["reason", ["variable", "c"], g_atom]
    f_d = ["reason", ["variable", "d"], g_atom]
    f_e = ["reason", ["variable", "e"], g_atom]
    admissions = [
        dict(
            id="c",
            formula=f_c,
            basis_refs=ref,
            admitted_by={"kind": "person", "id": "local-reader"},
            at="2026-12-23T00:00:00Z",
            scope="s",
            rationale="r",
            supersedes=None,
        ),
        dict(
            id="d",
            formula=f_d,
            basis_refs=ref,
            admitted_by={"kind": "person", "id": "local-reader"},
            at="2026-12-23T00:00:00Z",
            scope="s",
            rationale="r",
            supersedes=None,
        ),
        dict(
            id="e",
            formula=f_e,
            basis_refs=ref,
            admitted_by={"kind": "person", "id": "local-reader"},
            at="2026-12-23T00:00:00Z",
            scope="s",
            rationale="r",
            supersedes=None,
        ),
    ]
    parent_req = dict(
        schema="mrw.route-request",
        version=1,
        id="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        profile=deepcopy(PROFILE),
        context=dict(
            id="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
            profile=PROFILE["id"],
            predecessor=None,
            admissions=["c", "d", "e"],
            added=["c", "d", "e"],
            removed=[],
            change_kind="initial",
            created_at="2026-12-23T00:00:00Z",
            created_by={"kind": "person", "id": "local-reader"},
            rationale="initial",
        ),
        claims=[
            dict(
                id="G",
                display_name="Goal G",
                assertion=g_text,
                description="Goal",
                content_hash=g_hash,
                representation_refs=ref,
            )
        ],
        sources=[source],
        admissions=admissions,
        goal=g_atom,
        limits=dict(rounds=1, routes=16, pairs=8, nodes=64),
        withdrawal=None,
    )

    def make_route(aid, term_var):
        formula = ["reason", ["variable", term_var], g_atom]
        return dict(
            term=["variable", term_var],
            claim=deepcopy(g_atom),
            admission_ids=[aid],
            certificate=dict(
                conclusion=formula,
                nodes=[dict(index=0, formula=formula, rule=dict(kind="premise", admission_id=aid))],
            ),
        )

    r_c = make_route("c", "c")
    r_d = make_route("d", "d")
    r_e = make_route("e", "e")

    p_routes = [r_c, r_d] if parent_routes is None else parent_routes
    c_routes = [r_d] if child_routes is None else child_routes

    parent_resp = dict(
        schema="mrw.route-response",
        version=1,
        request_id=parent_req["id"],
        request=deepcopy(parent_req),
        context=dict(
            id=parent_req["context"]["id"],
            profile_id=PROFILE["id"],
            admissions=[dict(id=a["id"], formula=deepcopy(a["formula"])) for a in admissions],
        ),
        goal=deepcopy(g_atom),
        routes=deepcopy(p_routes),
        statistics=dict(
            known_routes=len(p_routes),
            attempted_pairs=0,
            completed_rounds=1,
            limits_hit=list(parent_limits_hit),
        ),
    )
    parent_record = dict(
        schema="mrw.route-result",
        version=1,
        project_root=project_root,
        request=parent_req,
        response=parent_resp,
        verification=dict(checked_at="2026-12-23T00:00:00Z"),
    )
    parent_rev = route_schema.digest(route_schema.encode(parent_record))

    child_req = deepcopy(parent_req)
    child_req["id"] = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
    child_req["withdrawal"] = dict(
        predecessor=parent_rev,
        predecessor_digest=parent_rev,
        successor_id="dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        removed=list(removed),
        at="2026-12-23T00:01:00Z",
        actor={"kind": "person", "id": "local-reader"},
        rationale="Withdraw ground.",
    )
    child_resp = dict(
        schema="mrw.route-response",
        version=1,
        request_id=child_req["id"],
        request=deepcopy(child_req),
        context=dict(
            id=child_req["withdrawal"]["successor_id"],
            profile_id=PROFILE["id"],
            admissions=[dict(id=a["id"], formula=deepcopy(a["formula"])) for a in admissions if a["id"] not in removed],
        ),
        goal=deepcopy(g_atom),
        routes=deepcopy(c_routes),
        statistics=dict(
            known_routes=len(c_routes),
            attempted_pairs=0,
            completed_rounds=1,
            limits_hit=list(child_limits_hit),
        ),
    )
    child_record = dict(
        schema="mrw.route-result",
        version=1,
        project_root=project_root,
        request=child_req,
        response=child_resp,
        verification=dict(checked_at="2026-12-23T00:01:00Z"),
    )
    child_rev = route_schema.digest(route_schema.encode(child_record))
    return parent_rev, parent_record, child_rev, child_record, (r_c, r_d, r_e)


class RouteComparisonUnitTests(unittest.TestCase):
    def test_structural_matching_ignores_key_order_and_preserves_distinct_proofs_with_same_support(self):
        parent_rev, parent_record, child_rev, child_record, (_, r_d, _) = _synthetic_pair()
        g_atom = parent_record["request"]["goal"]
        # Create a second distinct certificate using the exact same admission_ids ["d"]
        # via a different node structure (reordered keys in child certificate).
        r_d_alt = deepcopy(r_d)
        r_d_alt["term"] = ["sum", ["variable", "d"], ["variable", "d"]]
        r_d_alt["certificate"] = {
            "conclusion": ["reason", r_d_alt["term"], g_atom],
            "nodes": [
                {"index": 0, "formula": ["reason", ["variable", "d"], g_atom], "rule": {"kind": "premise", "admission_id": "d"}},
                {
                    "index": 1,
                    "formula": ["reason", r_d_alt["term"], g_atom],
                    "rule": {"kind": "sum_left", "premise": 0, "other": ["variable", "d"]},
                },
            ],
        }
        # Reorder keys in child certificate objects explicitly
        r_d_reordered_keys = {
            "term": deepcopy(r_d["term"]),
            "claim": deepcopy(r_d["claim"]),
            "admission_ids": list(r_d["admission_ids"]),
            "certificate": {
                "nodes": [
                    {
                        "rule": {"admission_id": "d", "kind": "premise"},
                        "formula": deepcopy(r_d["certificate"]["nodes"][0]["formula"]),
                        "index": 0,
                    }
                ],
                "conclusion": deepcopy(r_d["certificate"]["conclusion"]),
            },
        }
        parent_record["response"]["routes"] = [deepcopy(r_d), deepcopy(r_d_alt)]
        parent_record["response"]["statistics"]["known_routes"] = 2
        parent_rev = route_schema.digest(route_schema.encode(parent_record))
        child_record["request"]["withdrawal"]["predecessor"] = parent_rev
        child_record["request"]["withdrawal"]["predecessor_digest"] = parent_rev
        child_record["response"]["request"] = deepcopy(child_record["request"])
        child_record["response"]["routes"] = [r_d_reordered_keys, deepcopy(r_d_alt)]
        child_record["response"]["statistics"]["known_routes"] = 2
        child_rev = route_schema.digest(route_schema.encode(child_record))

        pred = route_comparison.predict_withdrawal(parent_record["response"]["routes"], ["c"])
        self.assertEqual([e["earlier_route"] for e in pred["predicted_survivors"]], [1, 2])
        cmp = route_comparison.compare_withdrawal(parent_rev, parent_record, child_rev, child_record)
        self.assertEqual(cmp["status"], "ok")
        self.assertEqual([(e["earlier_route"], e["current_route"]) for e in cmp["found_again"]], [(1, 1), (2, 2)])
        self.assertEqual(cmp["newly_found"], [])

        # Swapping the two proofs that share support ["d"] MUST produce a discrepancy, not a match!
        swapped_child = deepcopy(child_record)
        swapped_child["response"]["routes"] = [deepcopy(r_d_alt), r_d_reordered_keys]
        swapped_rev = route_schema.digest(route_schema.encode(swapped_child))
        bad = route_comparison.compare_withdrawal(parent_rev, parent_record, swapped_rev, swapped_child)
        self.assertEqual(bad["status"], "discrepancy")
        self.assertEqual(bad["discrepancy"]["kind"], "reordered_survivor")
        self.assertEqual(bad["discrepancy"]["first_differing_position"], 0)
        self.assertEqual(bad["discrepancy"]["first_differing_route"], 1)

    def test_validation_rejects_changed_goal_hash_and_mismatched_parent(self):
        parent_rev, parent_record, child_rev, child_record, _ = _synthetic_pair()
        # Mismatched parent revision
        with self.assertRaises(ValueError):
            route_comparison.compare_withdrawal("f" * 64, parent_record, child_rev, child_record)

        # Changed goal content hash in child
        tampered = deepcopy(child_record)
        new_hash = {"algorithm": "sha256", "value": "0" * 64}
        tampered["request"]["claims"][0]["content_hash"] = new_hash
        tampered["request"]["goal"][1]["content_hash"] = new_hash
        for a in tampered["request"]["admissions"]:
            a["formula"][2][1]["content_hash"] = new_hash
        tampered["response"]["request"] = deepcopy(tampered["request"])
        tampered["response"]["goal"] = deepcopy(tampered["request"]["goal"])
        for a in tampered["response"]["context"]["admissions"]:
            a["formula"][2][1]["content_hash"] = new_hash
        for r in tampered["response"]["routes"]:
            r["claim"] = deepcopy(tampered["request"]["goal"])
            r["certificate"]["conclusion"][2] = deepcopy(tampered["request"]["goal"])
            r["certificate"]["nodes"][0]["formula"][2] = deepcopy(tampered["request"]["goal"])
        with self.assertRaises(ValueError):
            route_comparison.compare_withdrawal(parent_rev, parent_record, child_rev, tampered)

        # Changed limits
        bad_limits = deepcopy(child_record)
        bad_limits["request"]["limits"]["pairs"] = 99
        bad_limits["response"]["request"] = deepcopy(bad_limits["request"])
        with self.assertRaises(ValueError):
            route_comparison.compare_withdrawal(parent_rev, parent_record, child_rev, bad_limits)

    def test_deliberate_prefix_and_equality_violations_return_discrepancy(self):
        # 1. Missing survivor
        parent_rev, parent_record, child_rev, child_record, (r_c, r_d, r_e) = _synthetic_pair(
            parent_routes=None,
            child_routes=[],
        )
        missing = route_comparison.compare_withdrawal(parent_rev, parent_record, child_rev, child_record)
        self.assertEqual(missing["status"], "discrepancy")
        self.assertEqual(missing["discrepancy"]["kind"], "missing_survivor")
        self.assertEqual(missing["discrepancy"]["first_differing_position"], 0)
        self.assertEqual(missing["predecessor_revision"], parent_rev)
        self.assertEqual(missing["successor_revision"], child_rev)
        self.assertEqual(missing["limits"], parent_record["request"]["limits"])

        # 2. Altered survivor certificate (e replaces d at position 0)
        parent_rev, parent_record, child_rev, child_record, (r_c, r_d, r_e) = _synthetic_pair(
            parent_routes=[r_c, r_d],
            child_routes=[r_e],
        )
        altered = route_comparison.compare_withdrawal(parent_rev, parent_record, child_rev, child_record)
        self.assertEqual(altered["status"], "discrepancy")
        self.assertEqual(altered["discrepancy"]["kind"], "altered_survivor")
        self.assertEqual(altered["discrepancy"]["first_differing_position"], 0)
        self.assertEqual(altered["newly_found"], [])

        # 3. Unexpected extension when parent limits_hit has neither routes nor pairs
        for flags in ([], ["rounds"], ["nodes"], ["rounds", "nodes"]):
            parent_rev, parent_record, child_rev, child_record, (r_c, r_d, r_e) = _synthetic_pair(
                parent_limits_hit=flags,
                child_limits_hit=flags,
                parent_routes=[r_c, r_d],
                child_routes=[r_d, r_e],
            )
            ext = route_comparison.compare_withdrawal(parent_rev, parent_record, child_rev, child_record)
            self.assertEqual(ext["status"], "discrepancy", f"Failed for parent limits_hit={flags}")
            self.assertEqual(ext["equality_required"], True)
            self.assertEqual(ext["discrepancy"]["kind"], "unexpected_extension")
            self.assertEqual(ext["discrepancy"]["first_differing_position"], 1)
            self.assertEqual(ext["discrepancy"]["first_differing_route"], 2)
            self.assertEqual(ext["parent_limits_hit"], flags)
            self.assertEqual(ext["newly_found"], [])


@unittest.skipUnless(CACHE, "Set MRW_ROUTE_CHECKER_CACHE to a verified route checker cache")
class RouteComparisonLeanTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.project = str(self.root / "project")
        self.store = self.root / "store"
        self.cache = Path(CACHE)

    def tearDown(self):
        self.temp.cleanup()

    def _run(self, request):
        return route_records.run(self.store, self.project, request, self.cache)

    def _withdraw(self, parent_rev, removed, req_uuid):
        req = route_store.successor(self.store, self.project, parent_rev, removed, req_uuid)
        return self._run(req)

    def test_euclid_three_rows_and_offline_reopen(self):
        # Row 1: Normal limits, withdraw bezout-proof-bridge (c)
        normal_parent = self._run(_euclid_request())
        p1_routes = normal_parent["record"]["response"]["routes"]
        self.assertEqual(
            [r["admission_ids"] for r in p1_routes],
            [
                ["bezout-proof-bridge", "bezout-theorem"],
                ["factorization-proof-bridge", "factorization-theorem"],
            ],
        )
        self.assertEqual(normal_parent["record"]["response"]["statistics"]["limits_hit"], [])
        pred1 = route_comparison.predict_withdrawal(p1_routes, ["bezout-proof-bridge"])
        self.assertEqual([e["earlier_route"] for e in pred1["using_withdrawn"]], [1])
        self.assertEqual([e["earlier_route"] for e in pred1["predicted_survivors"]], [2])

        normal_child = self._withdraw(
            normal_parent["revision"],
            ["bezout-proof-bridge"],
            "10000000-0000-4000-8000-000000000001",
        )
        c1_routes = normal_child["record"]["response"]["routes"]
        self.assertEqual([r["admission_ids"] for r in c1_routes], [["factorization-proof-bridge", "factorization-theorem"]])
        self.assertEqual(c1_routes[0]["certificate"], p1_routes[1]["certificate"])

        cmp1 = route_comparison.compare_stored(self.store, self.project, normal_child["revision"])
        self.assertEqual(cmp1["status"], "ok")
        self.assertTrue(cmp1["equality_required"])
        self.assertEqual([e["earlier_route"] for e in cmp1["using_withdrawn"]], [1])
        self.assertEqual([(e["earlier_route"], e["current_route"]) for e in cmp1["found_again"]], [(2, 1)])
        self.assertEqual(cmp1["newly_found"], [])

        # Rows 2 & 3 share the EXACT SAME eight-pair predecessor (never chained!)
        eight_parent = self._run(_euclid_request(dict(rounds=1, routes=16, pairs=8, nodes=64)))
        p2_routes = eight_parent["record"]["response"]["routes"]
        self.assertEqual([r["admission_ids"] for r in p2_routes], [["bezout-proof-bridge", "bezout-theorem"]])
        self.assertEqual(eight_parent["record"]["response"]["statistics"]["limits_hit"], ["pairs"])
        self.assertEqual(eight_parent["record"]["response"]["statistics"]["attempted_pairs"], 8)

        # Row 2: withdraw c -> predicted survivors None, fresh d·u newly found
        pred2 = route_comparison.predict_withdrawal(p2_routes, ["bezout-proof-bridge"])
        self.assertEqual([e["earlier_route"] for e in pred2["using_withdrawn"]], [1])
        self.assertEqual(pred2["predicted_survivors"], [])

        eight_child_c = self._withdraw(
            eight_parent["revision"],
            ["bezout-proof-bridge"],
            "10000000-0000-4000-8000-000000000002",
        )
        c2_routes = eight_child_c["record"]["response"]["routes"]
        self.assertEqual([r["admission_ids"] for r in c2_routes], [["factorization-proof-bridge", "factorization-theorem"]])
        self.assertEqual(eight_child_c["record"]["response"]["statistics"]["limits_hit"], ["pairs"])
        self.assertEqual(c2_routes[0]["certificate"], p1_routes[1]["certificate"])

        cmp2 = route_comparison.compare_stored(self.store, self.project, eight_child_c["revision"])
        self.assertEqual(cmp2["status"], "ok")
        self.assertFalse(cmp2["equality_required"])
        self.assertEqual([e["earlier_route"] for e in cmp2["using_withdrawn"]], [1])
        self.assertEqual(cmp2["found_again"], [])
        self.assertEqual([e["current_route"] for e in cmp2["newly_found"]], [1])
        self.assertEqual(cmp2["newly_found"][0]["admission_ids"], ["factorization-proof-bridge", "factorization-theorem"])

        # Row 3: SAME predecessor, withdraw d -> predicted survivor c·b, found again, newly found None
        pred3 = route_comparison.predict_withdrawal(p2_routes, ["factorization-proof-bridge"])
        self.assertEqual(pred3["using_withdrawn"], [])
        self.assertEqual([e["earlier_route"] for e in pred3["predicted_survivors"]], [1])

        eight_child_d = self._withdraw(
            eight_parent["revision"],
            ["factorization-proof-bridge"],
            "10000000-0000-4000-8000-000000000003",
        )
        c3_routes = eight_child_d["record"]["response"]["routes"]
        self.assertEqual([r["admission_ids"] for r in c3_routes], [["bezout-proof-bridge", "bezout-theorem"]])
        self.assertEqual(eight_child_d["record"]["response"]["statistics"]["limits_hit"], ["pairs"])
        self.assertEqual(c3_routes[0]["certificate"], p2_routes[0]["certificate"])

        cmp3 = route_comparison.compare_stored(self.store, self.project, eight_child_d["revision"])
        self.assertEqual(cmp3["status"], "ok")
        self.assertFalse(cmp3["equality_required"])
        self.assertEqual(cmp3["using_withdrawn"], [])
        self.assertEqual([(e["earlier_route"], e["current_route"]) for e in cmp3["found_again"]], [(1, 1)])
        self.assertEqual(cmp3["newly_found"], [])

        # Offline reopening: zero subprocesses and identical stored file bytes
        snapshot_before = {
            str(p.relative_to(self.store)): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(self.store.rglob("*"))
            if p.is_file()
        }
        with mock.patch.object(subprocess, "run", side_effect=AssertionError("Subprocess must not run on reopen")):
            self.assertIsNone(route_comparison.compare_stored(self.store, self.project, normal_parent["revision"]))
            reopened1 = route_comparison.compare_stored(self.store, self.project, normal_child["revision"])
            reopened2 = route_comparison.compare_stored(self.store, self.project, eight_child_c["revision"])
            reopened3 = route_comparison.compare_stored(self.store, self.project, eight_child_d["revision"])
        self.assertEqual(reopened1, cmp1)
        self.assertEqual(reopened2, cmp2)
        self.assertEqual(reopened3, cmp3)
        snapshot_after = {
            str(p.relative_to(self.store)): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(self.store.rglob("*"))
            if p.is_file()
        }
        self.assertEqual(snapshot_before, snapshot_after)

    def test_boundary_1_routes_limit_exposes_factorization(self):
        parent = self._run(_euclid_request(dict(rounds=1, routes=5, pairs=4096, nodes=64)))
        self.assertEqual(
            [r["admission_ids"] for r in parent["record"]["response"]["routes"]],
            [["bezout-proof-bridge", "bezout-theorem"]],
        )
        self.assertEqual(parent["record"]["response"]["statistics"]["known_routes"], 5)
        self.assertEqual(parent["record"]["response"]["statistics"]["limits_hit"], ["routes"])

        child = self._withdraw(
            parent["revision"],
            ["bezout-proof-bridge"],
            "10000000-0000-4000-8000-000000000004",
        )
        self.assertEqual(
            [r["admission_ids"] for r in child["record"]["response"]["routes"]],
            [["factorization-proof-bridge", "factorization-theorem"]],
        )
        cmp = route_comparison.compare_stored(self.store, self.project, child["revision"])
        self.assertEqual(cmp["status"], "ok")
        self.assertFalse(cmp["equality_required"])
        self.assertEqual(cmp["found_again"], [])
        self.assertEqual([e["current_route"] for e in cmp["newly_found"]], [1])
        self.assertEqual(cmp["newly_found"][0]["admission_ids"], ["factorization-proof-bridge", "factorization-theorem"])

    def test_boundary_2_exact_totals_round_only_and_node_only_limits(self):
        # Exact totals: rounds=1, routes=6, pairs=16, nodes=64 -> neither routes nor pairs hit
        parent = self._run(_euclid_request(dict(rounds=1, routes=6, pairs=16, nodes=64)))
        stats = parent["record"]["response"]["statistics"]
        self.assertEqual(stats["known_routes"], 6)
        self.assertEqual(stats["attempted_pairs"], 16)
        self.assertEqual(stats["limits_hit"], ["rounds"])
        child = self._withdraw(
            parent["revision"],
            ["bezout-proof-bridge"],
            "10000000-0000-4000-8000-000000000005",
        )
        cmp = route_comparison.compare_stored(self.store, self.project, child["revision"])
        self.assertEqual(cmp["status"], "ok")
        self.assertTrue(cmp["equality_required"])
        self.assertEqual([(e["earlier_route"], e["current_route"]) for e in cmp["found_again"]], [(2, 1)])
        self.assertEqual(cmp["newly_found"], [])

        # Round-only limit (rounds=0): no pairs attempted, only rounds hit
        round_parent = self._run(_euclid_request(dict(rounds=0, routes=16, pairs=4096, nodes=64)))
        self.assertEqual(round_parent["record"]["response"]["statistics"]["limits_hit"], ["rounds"])
        self.assertEqual(round_parent["record"]["response"]["routes"], [])
        round_child = self._withdraw(
            round_parent["revision"],
            ["bezout-proof-bridge"],
            "10000000-0000-4000-8000-000000000006",
        )
        round_cmp = route_comparison.compare_stored(self.store, self.project, round_child["revision"])
        self.assertEqual(round_cmp["status"], "ok")
        self.assertTrue(round_cmp["equality_required"])
        self.assertEqual(round_cmp["found_again"], [])
        self.assertEqual(round_cmp["newly_found"], [])

        # Node-only limit: nodes=2 finds 1-node direct-q and rejects 5-node MP with nodes flag only
        node_parent = self._run(_node_limit_request(dict(rounds=4, routes=16, pairs=4096, nodes=2)))
        self.assertEqual(node_parent["record"]["response"]["statistics"]["limits_hit"], ["nodes"])
        self.assertEqual([r["admission_ids"] for r in node_parent["record"]["response"]["routes"]], [["direct-q"]])
        node_child = self._withdraw(
            node_parent["revision"],
            ["imp-p-q"],
            "10000000-0000-4000-8000-000000000007",
        )
        self.assertEqual(node_child["record"]["response"]["statistics"]["limits_hit"], [])
        self.assertEqual([r["admission_ids"] for r in node_child["record"]["response"]["routes"]], [["direct-q"]])
        node_cmp = route_comparison.compare_stored(self.store, self.project, node_child["revision"])
        self.assertEqual(node_cmp["status"], "ok")
        self.assertTrue(node_cmp["equality_required"])
        self.assertEqual([(e["earlier_route"], e["current_route"]) for e in node_cmp["found_again"]], [(1, 1)])
        self.assertEqual(node_cmp["newly_found"], [])

    def test_boundary_3_equal_formula_distinct_ids_strict_prefix_and_identifiability(self):
        # Part A: routes=2 -> middle admission fills 2nd slot; withdrawing middle exposes 3rd (nonempty strict prefix)
        parent = self._run(_three_admission_request(dict(rounds=1, routes=2, pairs=64, nodes=64)))
        self.assertEqual(parent["record"]["response"]["statistics"]["limits_hit"], ["routes"])
        self.assertEqual(
            [r["admission_ids"] for r in parent["record"]["response"]["routes"]],
            [["first-goal-ground"]],
        )
        child = self._withdraw(
            parent["revision"],
            ["middle-unrelated-ground"],
            "10000000-0000-4000-8000-000000000008",
        )
        self.assertEqual(
            [r["admission_ids"] for r in child["record"]["response"]["routes"]],
            [["first-goal-ground"], ["third-goal-ground"]],
        )
        cmp = route_comparison.compare_stored(self.store, self.project, child["revision"])
        self.assertEqual(cmp["status"], "ok")
        self.assertFalse(cmp["equality_required"])
        self.assertEqual(cmp["using_withdrawn"], [])
        self.assertEqual([(e["earlier_route"], e["current_route"]) for e in cmp["found_again"]], [(1, 1)])
        self.assertEqual([e["current_route"] for e in cmp["newly_found"]], [2])
        self.assertEqual(cmp["newly_found"][0]["admission_ids"], ["third-goal-ground"])

        # Part B: routes=16 -> both equal-formula active IDs produce routes; withdrawing 1st leaves 3rd identifiable
        full_parent = self._run(
            _three_admission_request(
                dict(rounds=1, routes=16, pairs=64, nodes=64),
                request_id="11111111-1111-4111-8111-111111111112",
                context_id="22222222-2222-4222-8222-222222222223",
            )
        )
        self.assertEqual(
            [r["admission_ids"] for r in full_parent["record"]["response"]["routes"]],
            [["first-goal-ground"], ["third-goal-ground"]],
        )
        full_child = self._withdraw(
            full_parent["revision"],
            ["first-goal-ground"],
            "10000000-0000-4000-8000-000000000009",
        )
        self.assertEqual(
            [r["admission_ids"] for r in full_child["record"]["response"]["routes"]],
            [["third-goal-ground"]],
        )
        full_cmp = route_comparison.compare_stored(self.store, self.project, full_child["revision"])
        self.assertEqual(full_cmp["status"], "ok")
        self.assertTrue(full_cmp["equality_required"])
        self.assertEqual([e["earlier_route"] for e in full_cmp["using_withdrawn"]], [1])
        self.assertEqual(full_cmp["using_withdrawn"][0]["admission_ids"], ["first-goal-ground"])
        self.assertEqual([(e["earlier_route"], e["current_route"]) for e in full_cmp["found_again"]], [(2, 1)])
        self.assertEqual(full_cmp["found_again"][0]["admission_ids"], ["third-goal-ground"])
        self.assertEqual(full_cmp["newly_found"], [])


if __name__ == "__main__":
    unittest.main()
