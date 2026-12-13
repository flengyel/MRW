"""Atomic mutable files, independent of immutable mathematical publication.

Locks live in user-local state, not beside source files. OS advisory locks are
released on process death; the lock file's continued existence is harmless.
This coordinates workstation writers, not arbitrary external editors. Revision
checks also detect external edits up to the final atomic replacement.
"""

import os
from pathlib import Path
import stat
import tempfile

from .file_locks import MutableFileError, file_lock, private_directory, sync_directory
from .local_files import read_bounded
from .publication_guard import publication_guard


def save_mutable(path: Path, raw: bytes, *, previous: bytes | None,
                 lock_root: Path, mode: int = 0o600):
    """Replace a complete file if its bytes still match; None means create only.

    The temporary file shares the destination filesystem. File data is synced
    before replacement. A post-replacement durability failure is reported while
    retaining the complete destination. No immutable record calls this service.
    """
    path = path.absolute()
    with publication_guard(path), file_lock(path, lock_root):
        _replace_locked(path, raw, previous, mode)


def verify_mutable(path: Path, previous: bytes, *, limit: int, lock_root: Path):
    """Confirm exact cached bytes and directory durability without replacing.

    A memory-cache hit is not evidence that the destination still exists or
    contains these bytes. Use the same writer lock and bounded regular-file
    check as publication, including parent synchronization on a true no-op.
    """
    path = path.absolute()
    with publication_guard(path), file_lock(path, lock_root):
        observed = read_bounded(path, limit, 'cached mutable destination')
        if observed != previous:
            raise MutableFileError('File changed on disk; cached bytes are no longer current')
        sync_directory(path.parent)


def delete_mutable(path: Path, *, previous: bytes | None, limit: int, lock_root: Path):
    """Delete exact bounded bytes, or verify expected absence, under the writer lock.

    The parent must exist. Success includes directory synchronization, even for
    expected absence. A post-unlink sync error is uncertain; never compensate by
    rewriting the deleted file or report it as a completed deletion.
    """
    path = path.absolute()
    with publication_guard(path), file_lock(path, lock_root):
        try:
            observed = read_bounded(path, limit, 'mutable deletion destination')
        except FileNotFoundError:
            observed = None
        if observed != previous:
            raise MutableFileError('File changed on disk; refusing to delete unexpected bytes or absence')
        if observed is not None:
            path.unlink()
        sync_directory(path.parent)


def update_mutable(path, transform, *, limit, lock_root, mode=0o600):
    """Read/merge/replace bounded mutable state under the same kernel lock."""
    with publication_guard(path), file_lock(path, lock_root, wait=True):
        previous = read_bounded(path, limit, "mutable settings") if path.exists() else None
        raw = transform(previous)
        if len(raw) > limit:
            raise MutableFileError("Mutable settings exceed their size limit")
        if raw != previous:
            _replace_locked(path, raw, previous, mode)
        return raw


def _replace_locked(path, raw, previous, mode):
    def check():
        if path.is_symlink():
            raise MutableFileError("Refusing to replace a symlink")
        if previous is None:
            if path.exists():
                raise FileExistsError("Destination already exists; choose a new file")
        else:
            try:
                observed = read_bounded(path, len(previous), 'save destination')
            except (OSError, ValueError) as exc:
                raise MutableFileError("File changed on disk; refresh or compare before saving") from exc
            if observed != previous:
                raise MutableFileError("File changed on disk; refresh or compare before saving")
    check()
    descriptor, name = tempfile.mkstemp(prefix='.' + path.name + '.', suffix='.tmp', dir=path.parent)
    temporary = Path(name)
    try:
        with os.fdopen(descriptor, 'wb') as stream:
            stream.write(raw)
            stream.flush()
            if hasattr(os, 'fchmod'):
                os.fchmod(stream.fileno(), stat.S_IMODE(mode))
            os.fsync(stream.fileno())
        check()
        os.replace(temporary, path)
        sync_directory(path.parent)
    finally:
        temporary.unlink(missing_ok=True)
