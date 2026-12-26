#!/usr/bin/env python3
"""Unified local and CI test runner for MRW.

Runs syntax checks, documentation link/anchor checks, architecture DAG checks,
all three Lean 4 profiles (plus axiom audits), the Python core suite (with a
verified route checker cache), the VS Code extension suite (with the Lean
relocation contract executable when available), and the MRW Diagnostics suite.
"""

from __future__ import annotations

import argparse
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time

REPO_ROOT = Path(__file__).resolve().parents[1]
ALL_STAGES = (
    "bundle",
    "syntax",
    "docs",
    "lean",
    "route-cache",
    "python",
    "diagnostics",
    "contracts",
    "extension",
)
FAST_STAGES = ("bundle", "syntax", "docs", "diagnostics", "python-fast", "extension-fast")


def _node_major(binary: str) -> int | None:
    try:
        completed = subprocess.run(
            [binary, "-p", "process.versions.node.split('.')[0]"],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        if completed.returncode == 0:
            return int(completed.stdout.strip())
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return None
    return None


def find_linux_node(explicit: str | None = None) -> tuple[str, int]:
    """Locate a Linux Node.js 22+ binary, avoiding Windows /mnt/c shims."""
    candidates: list[str] = []
    if explicit:
        candidates.append(explicit)
    env_node = os.environ.get("MRW_NODE")
    if env_node:
        candidates.append(env_node)
    which_node = shutil.which("node")
    if which_node and not which_node.startswith("/mnt/"):
        candidates.append(which_node)
    vscode_server = Path.home() / ".vscode-server" / "bin"
    if vscode_server.is_dir():
        server_nodes = sorted(
            (p for p in vscode_server.glob("*/node") if p.is_file()),
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        )
        candidates.extend(str(p) for p in server_nodes)
    if which_node and which_node not in candidates:
        candidates.append(which_node)

    seen: set[str] = set()
    for candidate in candidates:
        if candidate in seen:
            continue
        seen.add(candidate)
        major = _node_major(candidate)
        if major is not None and major >= 22:
            return candidate, major
    raise RuntimeError(
        "Linux Node.js 22+ not found. Pass --node /path/to/node or set MRW_NODE."
    )


def find_lake() -> str | None:
    found = shutil.which("lake")
    if found:
        return found
    elan_lake = Path.home() / ".elan" / "bin" / "lake"
    if elan_lake.is_file():
        return str(elan_lake)
    return None


def run_step(
    cmd: list[str],
    *,
    cwd: Path = REPO_ROOT,
    env: dict[str, str] | None = None,
) -> None:
    printable = " ".join(cmd)
    print(f"$ ({cwd.relative_to(REPO_ROOT) if cwd != REPO_ROOT else '.'}) {printable}", flush=True)
    completed = subprocess.run(cmd, cwd=str(cwd), env=env, check=False)
    if completed.returncode != 0:
        raise RuntimeError(f"Command exited with status {completed.returncode}: {printable}")


def check_docs_links() -> None:
    """Verify internal relative links and heading anchors across repository docs."""
    files = [
        REPO_ROOT / "README.md",
        REPO_ROOT / "CONTRIBUTING.md",
        REPO_ROOT / "VISION.md",
        REPO_ROOT / "DOMAIN_MODEL.md",
        REPO_ROOT / "UX_SPEC.md",
        REPO_ROOT / "vscode/README.md",
        REPO_ROOT / "diagnostics/README.md",
        REPO_ROOT / "vscode/media/first-steps.md",
    ]
    files.extend(sorted((REPO_ROOT / "docs").glob("*.md")))

    link_re = re.compile(r"\[[^\]]+\]\(([^)]+)\)")
    heading_re = re.compile(r"^#{1,6}\s+(.+)$", re.M)
    anchor_re = re.compile(r'<a\s+id="([^"]+)"')
    fence_re = re.compile(r"```.*?```", re.S)
    inline_code_re = re.compile(r"`[^`\n]+`")

    def slug(heading: str) -> str:
        text = heading.strip().lower()
        text = re.sub(r"[^\w\s-]", "", text)
        return re.sub(r"\s+", "-", text)

    def anchors_for(path: Path, cache: dict[Path, set[str]]) -> set[str]:
        if path not in cache:
            body = path.read_text(encoding="utf-8", errors="ignore")
            cache[path] = set(anchor_re.findall(body)) | {slug(h) for h in heading_re.findall(body)}
        return cache[path]

    anchor_cache: dict[Path, set[str]] = {}
    errors: list[str] = []
    links_checked = 0

    for doc in files:
        if not doc.is_file():
            continue
        raw = doc.read_text(encoding="utf-8", errors="ignore")
        stripped = inline_code_re.sub("", fence_re.sub("", raw))
        for match in link_re.finditer(stripped):
            target = match.group(1).strip().split()[0]
            if target.startswith(("http://", "https://", "mailto:", "command:")):
                continue
            if target.startswith("#"):
                links_checked += 1
                frag = target[1:]
                if frag not in anchors_for(doc, anchor_cache):
                    errors.append(f"{doc.relative_to(REPO_ROOT)}: missing local anchor #{frag}")
                continue
            path_part, _, frag = target.partition("#")
            dest = (doc.parent / path_part).resolve()
            links_checked += 1
            if not dest.exists():
                errors.append(f"{doc.relative_to(REPO_ROOT)}: missing target {target}")
                continue
            if frag and dest.is_file():
                if frag not in anchors_for(dest, anchor_cache):
                    errors.append(
                        f"{doc.relative_to(REPO_ROOT)}: missing anchor #{frag} in {dest.relative_to(REPO_ROOT)}"
                    )

    print(
        f"Checked {len([f for f in files if f.is_file()])} Markdown docs, "
        f"{links_checked} internal links/anchors, {len(errors)} errors.",
        flush=True,
    )
    if errors:
        for err in errors:
            print(f"  ERROR: {err}", flush=True)
        raise RuntimeError(f"Found {len(errors)} broken documentation link(s)")


def ensure_route_cache(explicit_cache: str | None, env: dict[str, str]) -> tuple[Path, Path | None]:
    """Return a verified route checker cache directory and optional temp dir to clean up."""
    sys.path.insert(0, str(REPO_ROOT / "src"))
    from mrw import route_checker

    candidate = explicit_cache or env.get("MRW_ROUTE_CHECKER_CACHE")
    if candidate:
        cache_path = Path(candidate).resolve()
        if cache_path.is_dir():
            try:
                binary = route_checker.verify(cache_path)
                print(f"Using verified route checker cache: {cache_path} ({binary})", flush=True)
                return cache_path, None
            except Exception as exc:
                print(f"Existing route cache {cache_path} not reusable ({exc}); building fresh cache.", flush=True)

    cache_parent = Path.home() / ".cache"
    cache_parent.mkdir(parents=True, exist_ok=True)
    temp_cache = Path(tempfile.mkdtemp(prefix="mrw-route-cache-", dir=str(cache_parent))).resolve()
    os.chmod(temp_cache, 0o700)
    try:
        assets = (REPO_ROOT / "vscode/media/route-engine").resolve()
        print(f"Building verified route checker cache in {temp_cache}...", flush=True)
        old_path = os.environ.get("PATH", "")
        os.environ["PATH"] = env["PATH"]
        try:
            route_checker.setup(assets, temp_cache)
            binary = route_checker.verify(temp_cache)
        finally:
            os.environ["PATH"] = old_path
        print(f"Verified route checker binary: {binary}", flush=True)
        return temp_cache, temp_cache
    except Exception:
        shutil.rmtree(temp_cache, ignore_errors=True)
        raise


def build_base_env(node_bin: str) -> dict[str, str]:
    env = os.environ.copy()
    path_parts = [str(Path(node_bin).parent)]
    elan_bin = Path.home() / ".elan" / "bin"
    if elan_bin.is_dir():
        path_parts.append(str(elan_bin))
    path_parts.extend(["/usr/local/bin", "/usr/bin", "/bin"])
    if env.get("PATH"):
        path_parts.append(env["PATH"])
    env["PATH"] = os.pathsep.join(path_parts)
    env["PYTHONPATH"] = str(REPO_ROOT / "src")
    if not env.get("MRW_TEST_PANDOC"):
        pandoc = shutil.which("pandoc")
        if pandoc and not pandoc.startswith("/mnt/"):
            env["MRW_TEST_PANDOC"] = pandoc
    return env


def select_stages(args: argparse.Namespace) -> list[str]:
    if args.only:
        requested = [s.strip() for s in args.only.split(",") if s.strip()]
        valid = set(ALL_STAGES) | set(FAST_STAGES)
        unknown = [s for s in requested if s not in valid]
        if unknown:
            raise ValueError(f"Unknown stage(s): {', '.join(unknown)}. Valid: {', '.join(sorted(valid))}")
        stages = requested
    elif args.mode == "fast":
        stages = list(FAST_STAGES)
    else:
        stages = list(ALL_STAGES)

    if args.no_lean:
        stages = [s for s in stages if s not in ("lean", "route-cache", "contracts")]
    return stages


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--mode",
        choices=("full", "fast"),
        default="full",
        help="full (default) runs all Lean, Python, extension, and Diagnostics suites; fast runs quick checks.",
    )
    parser.add_argument(
        "--only",
        help="Comma-separated stages to run (e.g. bundle,syntax,docs,lean,route-cache,python,diagnostics,contracts,extension).",
    )
    parser.add_argument("--no-lean", action="store_true", help="Skip Lean builds, route-cache setup, and Lean contract checks.")
    parser.add_argument("--node", help="Explicit path to a Linux Node.js 22+ binary.")
    parser.add_argument("--route-cache", help="Reuse an existing verified MRW route checker cache directory.")
    parser.add_argument("--native-diagrams", action="store_true", help="Enable opt-in MRW_DIAGRAM_TESTS=1 (requires bwrap/pdflatex/pdftocairo).")
    parser.add_argument("--lean-correspondence", action="store_true", help="Enable opt-in MRW_LEAN_CORRESPONDENCE_TESTS=1 (requires Lean 4.35.0 + bwrap).")
    parser.add_argument("--list", action="store_true", help="Print selected stages and detected tools without running tests.")
    args = parser.parse_args(argv)

    stages = select_stages(args)
    node_bin, node_major = find_linux_node(args.node)
    lake_bin = find_lake()
    env = build_base_env(node_bin)
    if args.native_diagrams:
        env["MRW_DIAGRAM_TESTS"] = "1"
    if args.lean_correspondence:
        env["MRW_LEAN_CORRESPONDENCE_TESTS"] = "1"

    print(f"MRW Test Runner ({args.mode} mode)", flush=True)
    print(f"  Repo:   {REPO_ROOT}", flush=True)
    print(f"  Python: {sys.executable} ({sys.version.split()[0]})", flush=True)
    print(f"  Node:   {node_bin} (v{node_major})", flush=True)
    print(f"  Lake:   {lake_bin or 'not found'}", flush=True)
    print(f"  Pandoc: {env.get('MRW_TEST_PANDOC') or 'not installed (6 citeproc tests will skip)'}", flush=True)
    print(f"  Stages: {', '.join(stages)}", flush=True)

    if args.list:
        return 0

    results: list[tuple[str, str, float, str]] = []
    temp_cache: Path | None = None
    contracts_bin = REPO_ROOT / "lean/.lake/contracts-build/bin/contracts_tests"

    try:
        for stage in stages:
            print(f"\n=== [{stage}] ===", flush=True)
            t0 = time.monotonic()
            try:
                if stage == "bundle":
                    run_step([sys.executable, "vscode/scripts/bundle-core.py"], env=env)
                elif stage == "syntax":
                    run_step([node_bin, "vscode/scripts/check-js.js"], env=env)
                    run_step([node_bin, "--check", "diagnostics/src/extension.js"], env=env)
                    run_step([node_bin, "--check", "diagnostics/src/reports.js"], env=env)
                elif stage == "docs":
                    check_docs_links()
                elif stage == "lean":
                    if not lake_bin:
                        raise RuntimeError("lake not found; install elan or pass --no-lean")
                    lean_dir = REPO_ROOT / "lean"
                    run_step([lake_bin, "build"], cwd=lean_dir, env=env)
                    run_step([lake_bin, "test"], cwd=lean_dir, env=env)
                    run_step([lake_bin, "-f", "lakefile-routes.toml", "build"], cwd=lean_dir, env=env)
                    run_step([lake_bin, "-f", "lakefile-routes.toml", "test"], cwd=lean_dir, env=env)
                    run_step([lake_bin, "-f", "lakefile-routes.toml", "env", "lean", "RouteAudit.lean"], cwd=lean_dir, env=env)
                    run_step([lake_bin, "-f", "lakefile-contracts.toml", "build"], cwd=lean_dir, env=env)
                    run_step([lake_bin, "-f", "lakefile-contracts.toml", "test"], cwd=lean_dir, env=env)
                    if contracts_bin.is_file():
                        env["MRW_CONTRACT_EXECUTABLE"] = str(contracts_bin)
                elif stage == "route-cache":
                    cache_dir, created = ensure_route_cache(args.route_cache, env)
                    if created is not None:
                        temp_cache = created
                    env["MRW_ROUTE_CHECKER_CACHE"] = str(cache_dir)
                elif stage == "python":
                    run_step(
                        [sys.executable, "-m", "unittest", "discover", "-s", "tests", "-p", "test_*.py", "-v"],
                        env=env,
                    )
                elif stage == "python-fast":
                    run_step(
                        [
                            sys.executable,
                            "-m",
                            "unittest",
                            "tests/test_architecture_dag.py",
                            "tests/test_route_engine_port.py",
                            "tests/test_route_comparison.py",
                            "tests/test_verify_vsix.py",
                            "-v",
                        ],
                        env=env,
                    )
                elif stage == "diagnostics":
                    diag_tests = sorted(str(p.relative_to(REPO_ROOT)) for p in (REPO_ROOT / "diagnostics/test").glob("*.test.js"))
                    run_step([node_bin, "--test", *diag_tests], env=env)
                elif stage == "contracts":
                    if not env.get("MRW_CONTRACT_EXECUTABLE") and contracts_bin.is_file():
                        env["MRW_CONTRACT_EXECUTABLE"] = str(contracts_bin)
                    if not env.get("MRW_CONTRACT_EXECUTABLE"):
                        raise RuntimeError(
                            "MRW_CONTRACT_EXECUTABLE not found; run the lean stage first or set MRW_CONTRACT_EXECUTABLE."
                        )
                    run_step([node_bin, "--test", "vscode/test/contracts-relocation.test.js"], env=env)
                elif stage == "extension":
                    if not env.get("MRW_CONTRACT_EXECUTABLE") and contracts_bin.is_file():
                        env["MRW_CONTRACT_EXECUTABLE"] = str(contracts_bin)
                    ext_tests = sorted(str(p.relative_to(REPO_ROOT)) for p in (REPO_ROOT / "vscode/test").glob("*.test.js"))
                    run_step([node_bin, "--test", *ext_tests], env=env)
                elif stage == "extension-fast":
                    run_step(
                        [
                            node_bin,
                            "--test",
                            "vscode/test/tutorial.test.js",
                            "vscode/test/justification.test.js",
                            "vscode/test/justification-view.test.js",
                            "vscode/test/selector-kernel.test.js",
                            "vscode/test/selector-trace.test.js",
                            "vscode/test/native-fixture.test.js",
                        ],
                        env=env,
                    )
                else:
                    raise RuntimeError(f"Unhandled stage: {stage}")
                results.append((stage, "PASS", time.monotonic() - t0, ""))
            except Exception as exc:
                results.append((stage, "FAIL", time.monotonic() - t0, str(exc)))
                break
    finally:
        if temp_cache is not None:
            shutil.rmtree(temp_cache, ignore_errors=True)

    print("\n=== SUMMARY ===", flush=True)
    failed = 0
    for stage, status, elapsed, detail in results:
        line = f"  {stage:<16} {status:<4} ({elapsed:6.1f}s)"
        if detail:
            line += f"  {detail}"
        print(line, flush=True)
        if status != "PASS":
            failed += 1
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
