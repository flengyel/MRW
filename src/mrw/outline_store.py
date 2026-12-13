"""Core OutlineStore persistence primitive (no cross-subsystem view enrichment)."""

from __future__ import annotations

from hashlib import sha256

from .artifact_context import CURRENT
from .local_files import read_bounded
from .mutable_files import save_mutable, sync_directory
from .outline_primitives import MAX_STATE, encoded, identity, local_path, revision, validate_state
from .private_persistence import persist_private_new
from .source import SourceDocument
from .source_lifecycle_state import require_active as _require_active
from .source_spans import MAX_SOURCE, span_text
from .workspace import strict_json


class OutlineStore:
    def __init__(self, directory_path, project_root, identifier=None):
        self.base, self.root = local_path(directory_path), local_path(project_root)
        managed = CURRENT.get() is not None and CURRENT.get().identity is not None
        if (
            self.root.resolve() != self.root
            or self.base.resolve() != self.base
            or (self.base.is_relative_to(self.root) and not managed)
        ):
            raise ValueError("Saved source storage requires a canonical private directory outside the project")
        self.id = identity(identifier) if identifier is not None else None
        self.directory = self.base / self.id if self.id else None
        self.raw, self.state = None, None
        if self.id:
            if self.directory.resolve() != self.directory:
                raise ValueError("Private saved source directory was redirected")
            self.raw = read_bounded(self.directory / "outline.json", MAX_STATE, "private source outline")
            self.state = validate_state(strict_json(self.raw), self.root, self.id)

    @property
    def revision(self):
        return sha256(self.raw).hexdigest() if self.raw is not None else None

    def require_active(self):
        _require_active(self)

    def expect(self, expected):
        if revision(expected) != self.revision:
            raise ValueError("Saved source changed; reopen it before editing")

    def blob(self, digest, *, source=False):
        return self.directory / (("source-" if source else "artifact-") + revision(digest) + ".bin")

    def retain(self, raw, *, source=False):
        self.require_active()
        destination = self.blob(sha256(raw).hexdigest(), source=source)
        if destination.exists():
            if read_bounded(destination, MAX_SOURCE, "retained artifact") != raw:
                raise ValueError("Retained artifact identity differs")
            sync_directory(destination.parent)
        else:
            persist_private_new(destination, raw)

    def source(self):
        if hasattr(self, "_source"):
            return self._source
        saved = self.state["source"]
        raw = read_bounded(self.blob(saved["revision"], source=True), MAX_SOURCE, "retained source")
        if sha256(raw).hexdigest() != saved["revision"]:
            raise ValueError("Retained source snapshot changed; no replacement was guessed")
        self._source = SourceDocument.from_bytes(saved["path"], raw)
        return self._source

    def artifact(self, item):
        raw = read_bounded(self.blob(item["revision"]), MAX_SOURCE, "retained supporting artifact")
        if sha256(raw).hexdigest() != item["revision"]:
            raise ValueError("Retained artifact changed; no replacement was guessed")
        return raw

    def publish_state(self, value, *, save_fn=None):
        self.require_active()
        validate_state(value, self.root, self.id)
        raw = encoded(value)
        if len(raw) > MAX_STATE:
            raise ValueError("Saved source annotations and selections exceed the 512 KiB state limit")
        saver = save_fn or save_mutable
        try:
            saver(self.directory / "outline.json", raw, previous=self.raw, lock_root=self.base / "locks")
        except (OSError, ValueError) as exc:
            return {"blocked": True, "write_error": str(exc)}
        self.raw, self.state = raw, value
        return None

    def check_spans(self, value):
        source = self.source()
        total = 0
        for r in value["regions"]:
            total += len(span_text(source, r["span"]).encode("utf-8"))
            if r["statement"]:
                total += len(span_text(source, r["statement"]["span"], 65536).encode("utf-8"))
        for c in value["contexts"]:
            total += len(span_text(source, c["span"], 65536).encode("utf-8"))
        if total > MAX_SOURCE:
            raise ValueError("Combined selections exceed the 2 MiB view limit")
