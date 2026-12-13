"""Artifact store inventory, content manifests, verification, and safe cleanup."""

from __future__ import annotations

import stat

from .artifact_fs import LIMIT, MAX_FILES, canonical, digest, regular, relative_file
from .local_files import read_bounded
from .mutable_files import sync_directory
from .store_families import FAMILY, owns_legacy_path


def inventory(root, *, legacy=False):
    """Exact bytes and deletion identities; never include enclosing VS Code data."""
    rows = {}
    if not root.exists():
        return rows
    canonical(str(root))

    def visit(folder, prefix=""):
        for p in sorted(folder.iterdir()):
            name = prefix + p.name
            if legacy and not prefix and not (FAMILY.fullmatch(p.name) or p.name == "model-calls"):
                continue
            if "sync-conflict" in p.name.lower():
                raise ValueError("Conflicting synchronized artifact copy: " + str(p))
            if p.is_symlink():
                raise ValueError("Redirected artifact path: " + str(p))
            if p.is_dir():
                if legacy and p.name == "locks":
                    continue
                visit(p, name + "/")
            else:
                if legacy and not owns_legacy_path(name):
                    continue
                st = regular(p)
                raw = read_bounded(p, LIMIT, "artifact payload")
                rows[name] = dict(sha256=digest(raw), size=len(raw), device=st.st_dev, inode=st.st_ino)
                if len(rows) > MAX_FILES or sum(v["size"] for v in rows.values()) > LIMIT:
                    raise ValueError("Artifact store exceeds the 20,000-file / 512 MiB relocation limit")

    visit(root)
    return rows


def content_manifest(rows):
    return {name: {k: row[k] for k in ("sha256", "size")} for name, row in rows.items()}


def verify(root, files, *, deletion_identity=False, private=False):
    for name, item in files.items():
        p = relative_file(root, name)
        st = regular(p)
        if private and stat.S_IMODE(st.st_mode) != 0o600:
            raise ValueError("Private artifact mode 0600 is not preserved: " + str(p))
        raw = read_bounded(p, LIMIT, "required artifact")
        if len(raw) != item["size"] or digest(raw) != item["sha256"]:
            raise ValueError("Incomplete synchronization or changed artifact: " + str(p))
        if deletion_identity and (st.st_dev, st.st_ino) != (item["device"], item["inode"]):
            raise ValueError("Artifact identity changed during move: " + str(p))


def safe_cleanup(root, rows):
    """Repeatable, exact-inode/bytes deletion. Preserve changed/unrelated files."""
    pending = []
    for name, item in sorted(rows.items(), reverse=True):
        p = relative_file(root, name)
        if not p.exists():
            parent = p.parent
            while not parent.exists() and parent != root:
                parent = parent.parent
            try:
                sync_directory(parent)
            except OSError as exc:
                pending.append(str(exc))
            continue
        try:
            verify(root, {name: item}, deletion_identity=True)
            p.unlink()
            sync_directory(p.parent)
        except (OSError, ValueError) as exc:
            pending.append(str(exc))
    # Only empty descendants containing inventoried files; never the VS Code home.
    parents = {relative_file(root, n).parent for n in rows}
    for p in sorted(parents, key=lambda x: len(x.parts), reverse=True):
        while p != root and p.is_relative_to(root):
            try:
                p.rmdir()
                sync_directory(p.parent)
            except OSError:
                break
            p = p.parent
    return pending
