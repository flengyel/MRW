"""Low-level OS, file-hashing, atomic install, and bounded-process primitives.

Zero internal MRW domain dependencies. Shared by documentary_warrant,
route_checker, and lean_correspondence.
"""

from __future__ import annotations

import ctypes
import errno
from hashlib import sha256
import os
from pathlib import Path
import signal
import stat
import subprocess
import threading
from typing import Any, Type


def hash_regular_file(
    path: Path,
    description: str,
    *,
    max_bytes: int = 128 * 1024 * 1024,
    error_type: Type[ValueError] = ValueError,
) -> str:
    """Hash a regular non-symlink file with O_NOFOLLOW and (dev, ino) TOCTOU verification."""
    try:
        metadata = path.lstat()
        resolved = path.resolve(strict=True)
    except OSError as exc:
        raise error_type(f"{description} is unavailable: {exc}") from exc
    if stat.S_ISLNK(metadata.st_mode) or not stat.S_ISREG(metadata.st_mode) or resolved != path:
        raise error_type(f"{description} must be a regular non-symlink file")
    if metadata.st_size > max_bytes:
        raise error_type(f"{description} is unexpectedly large")
    digest = sha256()
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    try:
        descriptor = os.open(path, flags)
    except OSError as exc:
        raise error_type(f"could not read {description}: {exc}") from exc
    try:
        opened = os.fstat(descriptor)
        if (
            not stat.S_ISREG(opened.st_mode)
            or (opened.st_dev, opened.st_ino) != (metadata.st_dev, metadata.st_ino)
            or opened.st_size > max_bytes
        ):
            raise error_type(f"{description} changed or is not a regular file")
        with os.fdopen(descriptor, "rb") as stream:
            descriptor = -1
            while chunk := stream.read(1024 * 1024):
                digest.update(chunk)
    except error_type:
        if descriptor >= 0:
            os.close(descriptor)
        raise
    except OSError as exc:
        if descriptor >= 0:
            os.close(descriptor)
        raise error_type(f"could not read {description}: {exc}") from exc
    return digest.hexdigest()


def terminate_process_group(process: subprocess.Popen[bytes]) -> None:
    try:
        if os.name == "posix":
            os.killpg(process.pid, signal.SIGKILL)
        else:
            process.kill()
    except ProcessLookupError:
        pass


def rename_no_replace(
    source: Path,
    destination: Path,
    *,
    error_type: Type[ValueError] = ValueError,
    exists_message: str = "destination already exists",
    error_prefix: str = "could not atomically install package",
) -> None:
    """Atomically install one Linux runtime package without replacing an existing path."""
    libc = ctypes.CDLL(None, use_errno=True)
    try:
        renameat2 = libc.renameat2
    except AttributeError as exc:
        raise error_type("atomic no-replace package installation is unavailable") from exc
    renameat2.argtypes = [
        ctypes.c_int,
        ctypes.c_char_p,
        ctypes.c_int,
        ctypes.c_char_p,
        ctypes.c_uint,
    ]
    renameat2.restype = ctypes.c_int
    result = renameat2(
        -100,
        os.fsencode(source),
        -100,
        os.fsencode(destination),
        1,
    )
    if result == 0:
        return
    error = ctypes.get_errno()
    if error == errno.EEXIST:
        raise error_type(exists_message)
    raise error_type(f"{error_prefix}: {os.strerror(error)}")


def read_limited(
    stream: Any,
    limit: int,
    overflow: threading.Event,
    process: subprocess.Popen[bytes],
    destination: bytearray,
) -> None:
    try:
        while True:
            chunk = stream.read(65536)
            if not chunk:
                break
            destination.extend(chunk)
            if len(destination) > limit:
                overflow.set()
                terminate_process_group(process)
                break
    finally:
        stream.close()


def write_private_file(path: Path, data: bytes) -> None:
    """Create a new mode-0600 regular file without following symlinks and fsync it."""
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
    descriptor = os.open(path, flags, 0o600)
    try:
        os.fchmod(descriptor, 0o600)
        view = memoryview(data)
        while view:
            written = os.write(descriptor, view)
            view = view[written:]
        os.fsync(descriptor)
    finally:
        os.close(descriptor)
