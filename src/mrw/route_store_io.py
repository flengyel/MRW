"""Low-level route-store directory layout and quota helpers."""

from __future__ import annotations

from pathlib import Path
import stat

from .artifact_context import read_location
from .route_schema import HEX, MAX_BYTES, MAX_RECORD, TEMP


def base(store):
    p = Path(store)
    if not p.is_absolute() or p.resolve() != p:
        raise ValueError("Use canonical private route storage")
    return read_location(p)


def entries(folder):
    if not folder.exists():
        return
    if folder.is_symlink() or not folder.is_dir():
        raise ValueError("Invalid unfinished context directory")
    paths = list(folder.iterdir())
    if len(paths) > 256:
        raise ValueError("Unfinished context entry limit")
    count = 0
    size = 0
    for p in sorted(paths):
        st = p.lstat()
        size += st.st_size
        if not stat.S_ISREG(st.st_mode) or size > MAX_BYTES or st.st_size > MAX_RECORD:
            raise ValueError("Invalid or oversized unfinished context entry")
        if TEMP.fullmatch(p.name):
            continue
        if p.suffix != ".json" or not HEX.fullmatch(p.stem):
            raise ValueError("Unrecognized unfinished context entry")
        count += 1
        if count > 128:
            raise ValueError("Unfinished context record limit")
        yield p


def storage_size(store):
    folder = base(store)
    if not folder.exists():
        return 0
    files = []
    for p in folder.iterdir():
        if p.name in ("pending", "preparations"):
            if p.is_symlink() or not p.is_dir():
                raise ValueError("Invalid unfinished context directory")
            files.extend(p.iterdir())
        else:
            files.append(p)
    if len(files) > 512:
        raise ValueError("Justification storage entry limit")
    total = 0
    for p in files:
        st = p.lstat()
        if not stat.S_ISREG(st.st_mode):
            raise ValueError("Invalid justification storage entry")
        total += st.st_size
    return total
