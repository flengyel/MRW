"""Architectural dependency graph checks for MRW Python and VS Code JS modules."""

from __future__ import annotations

import ast
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PY_SRC = ROOT / 'src' / 'mrw'
JS_SRC = ROOT / 'vscode' / 'src'

_JS_REQUIRE_RE = re.compile(r"""require\(\s*['"](\.[^'"]+)['"]\s*\)""")


def _tarjan_sccs(graph: dict[str, set[str]]) -> list[list[str]]:
    index = 0
    indices: dict[str, int] = {}
    lowlink: dict[str, int] = {}
    stack: list[str] = []
    on_stack: set[str] = set()
    sccs: list[list[str]] = []

    def strongconnect(node: str) -> None:
        nonlocal index
        indices[node] = index
        lowlink[node] = index
        index += 1
        stack.append(node)
        on_stack.add(node)
        for neighbor in sorted(graph.get(node, ())):
            if neighbor not in graph:
                continue
            if neighbor not in indices:
                strongconnect(neighbor)
                lowlink[node] = min(lowlink[node], lowlink[neighbor])
            elif neighbor in on_stack:
                lowlink[node] = min(lowlink[node], indices[neighbor])
        if lowlink[node] == indices[node]:
            component: list[str] = []
            while True:
                member = stack.pop()
                on_stack.remove(member)
                component.append(member)
                if member == node:
                    break
            if len(component) > 1:
                sccs.append(sorted(component))

    for node in sorted(graph):
        if node not in indices:
            strongconnect(node)
    return sccs


def python_import_graph() -> dict[str, set[str]]:
    modules: dict[str, Path] = {}
    for path in sorted(PY_SRC.rglob('*.py')):
        rel = path.relative_to(PY_SRC)
        parts = list(rel.with_suffix('').parts)
        if parts[-1] == '__init__':
            parts = parts[:-1]
        name = '.'.join(['mrw', *parts])
        modules[name] = path

    graph: dict[str, set[str]] = {name: set() for name in modules}
    for name, path in modules.items():
        pkg_parts = name.split('.')[:-1]
        tree = ast.parse(path.read_text(encoding='utf-8'), filename=str(path))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    target = alias.name
                    if target in graph and target != name:
                        graph[name].add(target)
            elif isinstance(node, ast.ImportFrom):
                if node.level:
                    base = pkg_parts[: len(pkg_parts) - (node.level - 1)]
                    if node.module:
                        base = [*base, *node.module.split('.')]
                    target_base = '.'.join(base)
                else:
                    target_base = node.module or ''
                if target_base in graph and target_base != name:
                    graph[name].add(target_base)
                for alias in node.names:
                    cand = f'{target_base}.{alias.name}' if target_base else alias.name
                    if cand in graph and cand != name:
                        graph[name].add(cand)
    return graph


def js_import_graph() -> dict[str, set[str]]:
    modules: dict[str, Path] = {}
    for path in sorted(JS_SRC.rglob('*.js')):
        rel = path.relative_to(JS_SRC).with_suffix('').as_posix()
        modules[rel] = path

    graph: dict[str, set[str]] = {name: set() for name in modules}
    for name, path in modules.items():
        text = path.read_text(encoding='utf-8')
        for match in _JS_REQUIRE_RE.finditer(text):
            raw = match.group(1)
            resolved = (path.parent / raw).resolve()
            candidates = [resolved, resolved.with_suffix('.js'), resolved / 'index.js']
            for cand in candidates:
                if cand.is_file() and cand.is_relative_to(JS_SRC):
                    target = cand.relative_to(JS_SRC).with_suffix('').as_posix()
                    if target in graph and target != name:
                        graph[name].add(target)
                    break
    return graph


class ArchitectureDagTests(unittest.TestCase):
    def test_vscode_src_is_acyclic(self) -> None:
        sccs = _tarjan_sccs(js_import_graph())
        self.assertEqual(sccs, [], f'VS Code JS cycles detected: {sccs}')

    def test_python_src_is_acyclic(self) -> None:
        sccs = _tarjan_sccs(python_import_graph())
        self.assertEqual(sccs, [], f'Python MRW cycles detected: {sccs}')


if __name__ == '__main__':
    unittest.main()
