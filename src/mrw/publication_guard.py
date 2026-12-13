"""Writer exclusion guard for synchronized and legacy MRW artifact stores."""

from __future__ import annotations

from contextlib import contextmanager
import json
from pathlib import Path
import re

from .artifact_context import COORDINATED, CURRENT, PUBLICATION_HOMES
from .file_locks import file_lock
from .local_files import read_bounded

LEGACY_FAMILY_RE = re.compile(r"(?:outlines|investigation|justification|correspondence|books|feeds)-[a-f0-9]{64}")


def legacy_home(path):
    for ancestor in (Path(path), *Path(path).parents):
        if LEGACY_FAMILY_RE.fullmatch(ancestor.name):
            return ancestor.parent
        if ancestor.name == "model-calls" and (ancestor.parent / "artifact-runtime").is_dir():
            return ancestor.parent
    return None


@contextmanager
def publication_guard(path):
    """Independent updated Python callers share the extension's writer exclusion.

    Pre-0.7 executables cannot acquire a lock added in this release; close their
    windows before moving. This is not protection against arbitrary same-user
    filesystem writes or writers on other computers.
    """
    if CURRENT.get() is not None or COORDINATED.get():
        yield
        return
    # A synchronized store must only be written through its verified binding.
    for parent in Path(path).parents:
        marker = parent / "store.json"
        if marker.is_file():
            try:
                value = json.loads(read_bounded(marker, 32 * 1024 * 1024, "artifact store marker"))
            except (OSError, ValueError):
                continue
            if isinstance(value, dict) and value.get("schema") == "mrw-artifact-store":
                raise ValueError("Open this artifact directory through MRW before modifying its saved records")
    home = legacy_home(path)
    if home is not None:
        key = str(home.resolve())
        if key in PUBLICATION_HOMES.get():
            yield
            return
        runtime = home / "artifact-runtime"
        with file_lock(runtime / "workspace-store", runtime / "coordination"):
            if (runtime / "active-store.json").exists() or (runtime / "transaction.json").exists():
                raise ValueError(
                    "Saved artifact location moved or is moving; use the current MRW artifact binding, not this retired locator"
                )
            token = PUBLICATION_HOMES.set(PUBLICATION_HOMES.get() | {key})
            try:
                yield
            finally:
                PUBLICATION_HOMES.reset(token)
        return
    yield
