"""Filesystem path canonicalization, regular-file checks, and Linux mount probing."""

from __future__ import annotations

from pathlib import Path
import re
import stat
import tempfile

from ._json import sha256_hex as digest
from .local_files import read_bounded
from .mutable_files import save_mutable, sync_directory
from .private_persistence import persist_private_new
from .workspace import strict_json

LIMIT = 512 * 1024 * 1024
MAX_FILES = 20000
JSON_LIMIT = 32 * 1024 * 1024
HEX = re.compile(r"[a-f0-9]{64}")


def canonical(value):
    p = Path(value)
    if not p.is_absolute() or p.resolve() != p or "\0" in str(p):
        raise ValueError("Use an absolute directory without symlinks or redirected path components")
    return p


def read_json(path):
    return strict_json(read_bounded(path, JSON_LIMIT, "MRW storage metadata"))


def regular(path):
    canonical(str(path))
    st = path.lstat()
    if not stat.S_ISREG(st.st_mode) or st.st_nlink != 1:
        raise ValueError("Artifact payloads must be regular non-symlink files without external hard links: " + str(path))
    return st


def relative_file(root, name):
    if not isinstance(name, str) or not name or "\\" in name or ":" in name or any(x in ("", ".", "..") for x in name.split("/")):
        raise ValueError("Invalid artifact manifest path")
    return canonical(str(root / name))


def filesystem(path):
    """Read the actual Linux mount, not just Python's operating-system name."""
    try:
        lines = Path("/proc/self/mountinfo").read_text().splitlines()
    except OSError as exc:
        raise ValueError("Cannot identify the artifact filesystem through Linux mount information") from exc
    matches = []
    for line in lines:
        left, right = line.split(" - ", 1)
        fields = left.split()
        kind = right.split()[0]
        mount = re.sub(r"\\([0-7]{3})", lambda m: chr(int(m[1], 8)), fields[4])
        if path.is_relative_to(Path(mount)):
            matches.append((len(Path(mount).parts), dict(type=kind, mount=mount)))
    if not matches:
        raise ValueError("Cannot identify the selected artifact mount")
    return max(enumerate(matches), key=lambda item: (item[1][0], item[0]))[1][1]


def probe(parent, *, filesystem_fn=filesystem, save_fn=save_mutable):
    """Test the actual destination mount, retaining all existing permission checks."""
    parent = canonical(str(parent))
    mounted = filesystem_fn(parent)
    if mounted["type"] in ("tmpfs", "ramfs"):
        raise ValueError("Volatile " + mounted["type"] + " storage cannot retain saved artifacts across a host restart; choose a persistent filesystem")
    if not parent.is_dir():
        raise ValueError("Choose a destination whose parent directory already exists")
    with tempfile.TemporaryDirectory(prefix=".mrw-filesystem-check-", dir=parent) as name:
        p = Path(name)
        if stat.S_IMODE(p.stat().st_mode) != 0o700:
            raise ValueError(
                "Unsupported destination filesystem: private directories requested as 0700 are reported as "
                + oct(stat.S_IMODE(p.stat().st_mode))
                + ". On WSL/DrvFS without working Unix permission metadata, "
                "MRW cannot preserve its private-record permission requirements. No move committed."
            )
        f = p / "record"
        persist_private_new(f, b"exact MRW filesystem probe\r\n\xce\xb1")
        if stat.S_IMODE(f.stat().st_mode) != 0o600:
            raise ValueError("Unsupported destination filesystem: mode 0600 is not preserved")
        save_fn(f, b"replaced", previous=f.read_bytes(), lock_root=p / "locks")
        if f.read_bytes() != b"replaced":
            raise ValueError("Destination replacement did not retain exact bytes")
        sync_directory(p)
        return dict(
            filesystem=mounted,
            device=p.stat().st_dev,
            private_modes=True,
            file_sync=True,
            directory_sync=True,
            immutable_link=True,
            atomic_replace=True,
        )
