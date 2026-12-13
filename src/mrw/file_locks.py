"""Kernel advisory file locks and directory synchronization leaves.

Depends only on artifact_context.lock_location (pure contextvar leaf).
"""

from __future__ import annotations

from contextlib import contextmanager
from hashlib import sha256
import os
from pathlib import Path

from .artifact_context import lock_location


class MutableFileError(ValueError):
    pass


def private_directory(path: Path):
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    if path.is_symlink() or not path.is_dir():
        raise MutableFileError("Application storage must be a regular directory")


@contextmanager
def file_lock(path: Path, lock_root: Path, *, wait=False):
    lock_root = lock_location(lock_root)
    private_directory(lock_root)
    identity = sha256(os.path.normcase(str(path.resolve())).encode("utf-8")).hexdigest()
    lock = lock_root / (identity + ".lock")
    if lock.is_symlink():
        raise MutableFileError("Invalid application lock file")
    descriptor = os.open(lock, os.O_RDWR | os.O_CREAT, 0o600)
    try:
        if os.name == "nt":
            import msvcrt

            if os.fstat(descriptor).st_size == 0:
                os.write(descriptor, b"\0")
            os.lseek(descriptor, 0, os.SEEK_SET)
            msvcrt.locking(descriptor, msvcrt.LK_LOCK if wait else msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(descriptor, fcntl.LOCK_EX | (0 if wait else fcntl.LOCK_NB))
    except OSError as exc:
        os.close(descriptor)
        raise MutableFileError("Another process is saving this file; retry when it finishes") from exc
    try:
        yield
    finally:
        # Closing releases the kernel lock, including on Windows. Do not unlink
        # the lock pathname: another writer may already hold its descriptor.
        os.close(descriptor)


def sync_directory(path: Path):
    if os.name == "nt":
        raise MutableFileError(
            "Crash-durable mutable publication is unavailable on native Windows: "
            "no portable directory synchronization is implemented"
        )
    descriptor = os.open(path, os.O_RDONLY | getattr(os, "O_DIRECTORY", 0))
    try:
        os.fsync(descriptor)
    finally:
        os.close(descriptor)
