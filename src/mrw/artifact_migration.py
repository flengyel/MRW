"""Journaled two-phase move, adopt, recover, and send-recovery operations."""

from __future__ import annotations

import os
from pathlib import Path
from uuid import uuid4

from .artifact_context import CURRENT
from .artifact_fs import JSON_LIMIT, LIMIT, canonical, digest, read_json, regular, relative_file
from .artifact_manifest import content_manifest, inventory, safe_cleanup, verify
from .local_files import read_bounded
from .mutable_files import delete_mutable, sync_directory
from .outline_primitives import directory, encoded, identity as check_uuid
from .private_persistence import persist_private_new
from .workspace import strict_json


class ArtifactMigrationMixin:
    """Two-phase journaled relocation, adoption, and crash recovery mixin."""

    def destination(self, destination, source):
        dest = canonical(destination)
        if dest == source or dest.is_relative_to(source) or source.is_relative_to(dest):
            raise ValueError("Choose a separate directory; self, ancestor and descendant moves are rejected")
        if dest == self.home or dest.is_relative_to(self.home) or self.home.is_relative_to(dest):
            raise ValueError("Destination must be separate from VS Code host-local storage")
        if dest.exists():
            raise ValueError(
                "Move requires a new directory. To use an existing synchronized store, choose Open Existing Artifact Directory; stores are never merged"
            )
        self._probe(dest.parent)
        return dest

    def plan(self, destination, roots):
        if self.journal.exists():
            raise ValueError("Recover the previous artifact operation before moving")
        b, _raw, ident, _aliases, _payload, rows, dependencies = self.source(roots)
        source = Path(b["location"]) if b else self.home
        host_capabilities = self._probe(self.home)
        source_capabilities = host_capabilities if source == self.home else self._probe(source)
        dest = self.destination(destination, source)
        return {
            **self.status(),
            "destination": str(dest),
            "files": len(rows),
            "bytes": sum(x["size"] for x in rows.values()),
            "source_manifest": digest(encoded(dict(files=rows, dependencies=dependencies))),
            "projects": [p["root"] for p in ident["projects"]],
            "source_filesystem": source_capabilities["filesystem"],
            "host_filesystem": host_capabilities["filesystem"],
            "destination_filesystem": self._filesystem(dest.parent),
        }

    def journal_save(self, value, previous=None):
        self._save_mutable(self.journal, encoded(value), previous=previous, lock_root=self.runtime / "journals")

    def journal_clear(self):
        # Exact byte deletion with the existing durability boundary.
        raw = read_bounded(self.journal, JSON_LIMIT, "storage transaction")
        delete_mutable(self.journal, previous=raw, limit=JSON_LIMIT, lock_root=self.runtime / "journals")

    def copy_payload(self, source, destination, files):
        directory(destination)
        for name, row in files.items():
            src = relative_file(source, name)
            dst = relative_file(destination, name)
            directory(dst.parent)
            raw = read_bounded(src, LIMIT, "source artifact")
            if digest(raw) != row["sha256"] or len(raw) != row["size"]:
                raise ValueError("Source changed during artifact copying")
            persist_private_new(dst, raw)
            self.checkpoint("copy_file")

    def dependencies(self, payload, ident, aliases):
        """Retain external ModelCall dependencies; never delete their originals."""
        aliases = dict(aliases)
        for project in ident["projects"]:
            p = payload / ("investigation-" + digest(project["root"].encode())) / "active.json"
            if not p.exists():
                continue
            active = read_json(p)["active"]
            if not active:
                continue
            sides = [("parent", "revision")] + ([("child", "record_revision")] if active["phase"] == "terminal" else [])
            for side, rev in sides:
                pointer = active[side]
                original = canonical(pointer["path"])
                access = CURRENT.get()
                actual = access.read_location(original) if access else original
                if actual.is_relative_to(payload):
                    continue
                raw = read_bounded(original, 4 * 1024 * 1024, "required dependent ModelCall")
                if digest(raw) != pointer[rev]:
                    raise ValueError("Required dependent record changed")
                name = "dependencies/" + digest(raw) + ".json"
                target = payload / name
                directory(target.parent)
                if not target.exists():
                    persist_private_new(target, raw)
                aliases[str(original)] = name
        return aliases

    def new_binding(self, dest, ident, projects):
        return dict(
            version=1,
            location=str(dest),
            store_id=ident["id"],
            identity_hash=digest(encoded(ident)),
            projects=projects,
            epoch=str(uuid4()),
        )

    def move(self, destination, roots, expected):
        if self.journal.exists():
            raise ValueError("Recover the previous artifact operation before moving")
        state = self.source(roots)
        with self.store_exclusion(state[2]["id"]):
            return self._move_prepared(destination, expected, state)

    def _move_prepared(self, destination, expected, state):
        b, old_raw, ident, aliases, payload, rows, dependencies = state
        source = Path(b["location"]) if b else self.home
        if digest(encoded(dict(files=rows, dependencies=dependencies))) != expected:
            raise ValueError("Saved work changed since confirmation; review the move again")
        self._probe(self.home)
        if source != self.home:
            self._probe(source)
        dest = self.destination(destination, source)
        projects = b["projects"] if b else {p["root"]: p["root"] for p in ident["projects"]}
        candidate = self.new_binding(dest, ident, projects)
        gen = str(uuid4())
        stage = dest / "versions" / gen / "payload"
        journal = dict(
            version=1,
            operation="move",
            source=str(source),
            source_files=rows,
            dependencies=dependencies,
            destination=str(dest),
            binding_before=old_raw.decode() if old_raw else None,
            binding_after=encoded(candidate).decode(),
            destination_files=None,
        )
        self.journal_save(journal)
        self.checkpoint("before_copy")
        # Reserve this previously absent destination exclusively. Two stores
        # must never start staging into the same directory after racing their
        # preflight existence checks.
        dest.mkdir(mode=0o700)
        sync_directory(dest.parent)
        directory(stage)
        self.checkpoint("staging_created")
        try:
            files = content_manifest(inventory(payload, legacy=b is None))
            self.copy_payload(payload, stage, files)
            access = self._store_access(ident, stage, aliases)
            token = CURRENT.set(access)
            try:
                aliases = self.dependencies(stage, ident, aliases)
                self.validate_payload(stage, ident)
            finally:
                CURRENT.reset(token)
            self.checkpoint("verified_destination")
            verify(source, rows, deletion_identity=True)
            if inventory(source, legacy=b is None) != rows:
                raise ValueError("Source changed during migration; original store remains active")
            for original, row in dependencies.items():
                path = Path(original)
                verify(path.parent, {path.name: row}, deletion_identity=True)
            head = dict(version=1, store_id=ident["id"], generation=gen, files=content_manifest(inventory(stage)), aliases=aliases)
            persist_private_new(dest / "store.json", encoded(ident))
            persist_private_new(dest / "HEAD.json", encoded(head))
            sync_directory(dest / "versions" / gen)
            sync_directory(dest / "versions")
            sync_directory(dest)
            self.load(dest)
            self.checkpoint("destination_published")
            previous = encoded(journal)
            journal["destination_files"] = inventory(dest)
            self.journal_save(journal, previous)
            self.checkpoint("before_binding")
            verify(source, rows, deletion_identity=True)
            if inventory(source, legacy=b is None) != rows:
                raise ValueError("Source changed before the authority switch")
            for original, row in dependencies.items():
                path = Path(original)
                verify(path.parent, {path.name: row}, deletion_identity=True)
            canonical(str(self.runtime))
            # Sole authority switch, on the host filesystem, under migration exclusion.
            self._save_mutable(self.binding_path, encoded(candidate), previous=old_raw, lock_root=self.runtime / "bindings")
            self.checkpoint("binding_replaced")
        except BaseException:
            # Persisted journal + binding settle authority on recovery, never phase flags.
            raise
        return self.finish_move(journal)

    def finish_move(self, journal):
        self.checkpoint("before_cleanup")
        try:
            pending = safe_cleanup(Path(journal["source"]), journal["source_files"])
        except (OSError, ValueError) as exc:
            pending = [str(exc)]
        self.checkpoint("after_cleanup")
        if pending:
            return dict(
                **self.status(),
                committed=True,
                cleanup_pending=True,
                message="Move committed; old copies still need cleanup",
                details=pending,
            )
        self.journal_clear()
        return dict(
            **self.status(),
            committed=True,
            cleanup_pending=False,
            message="Artifact directory moved; old artifact payloads removed",
        )

    def recover(self):
        if not self.journal.exists():
            return self._recover()
        journal = read_json(self.journal)
        binding, _ = self.binding()
        identifier = binding["store_id"] if binding else strict_json(journal["binding_after"].encode())["store_id"]
        with self.store_exclusion(identifier):
            return self._recover()

    def _recover(self):
        if not self.journal.exists():
            return dict(**self.status(), message="No artifact operation needs recovery")
        j = read_json(self.journal)
        b, raw = self.binding()
        if j["operation"] == "send":
            if not b:
                raise ValueError("Request recovery binding unavailable; writes remain blocked")
            return self.recover_send(j, b)
        if j["operation"] == "publish":
            if not b:
                raise ValueError("Publication binding unavailable; writes remain blocked")
            self.load(b["location"], expected=b)
            head = Path(b["location"]) / "HEAD.json"
            observed = read_bounded(head, JSON_LIMIT, "artifact manifest")
            if digest(observed) not in (j["before_hash"], j["after_hash"]):
                raise ValueError("Manifest differs from both recorded publication outcomes; writes remain blocked")
            self.sync_file(head)
            self.journal_clear()
            return dict(**self.status(), message="Complete artifact publication verified and synchronized")
        before = j["binding_before"].encode() if j["binding_before"] is not None else None
        after = j["binding_after"].encode()
        if raw == after:
            self.load(b["location"], expected=b)
            self.sync_file(self.binding_path)
            if j["operation"] == "adopt":
                self.journal_clear()
                return dict(**self.status(), message="Existing artifact directory opened")
            return self.finish_move(j)
        if raw != before:
            raise ValueError("Active binding differs from both recorded outcomes; writes remain blocked; no location guessed")
        if raw is not None:
            self.sync_file(self.binding_path)
        else:
            sync_directory(self.runtime)
        if j["operation"] == "move":
            dest = Path(j["destination"])
            if dest.exists():
                owned = j["destination_files"]
                if owned is None:
                    self.journal_clear()
                    return dict(
                        **self.status(),
                        committed=False,
                        uncommitted_directory=str(dest),
                        message="Move not committed; original directory remains active. Uncommitted destination retained for inspection: " + str(dest),
                    )
                pending = safe_cleanup(dest, owned)
                if pending:
                    raise ValueError("Original remains active; uncommitted copies preserved: " + "; ".join(pending))
                try:
                    dest.rmdir()
                    sync_directory(dest.parent)
                except OSError:
                    pass
        self.journal_clear()
        return dict(**self.status(), message="Original artifact directory remains active; uncommitted move abandoned")

    @staticmethod
    def sync_file(path):
        with path.open("rb") as stream:
            os.fsync(stream.fileno())
        sync_directory(path.parent)

    def adopt(self, destination, mapping, expected_identity, expected_head):
        with self.store_exclusion(expected_identity):
            return self._adopt(destination, mapping, expected_identity, expected_head)

    def _adopt(self, destination, mapping, expected_identity, expected_head):
        if self.journal.exists():
            raise ValueError("Recover the previous operation first")
        b, old_raw = self.binding()
        if b or inventory(self.home, legacy=True):
            raise ValueError("This workspace already has saved artifacts. Move its store separately; existing stores cannot be merged or silently replaced")
        self._probe(self.home)
        dest = canonical(destination)
        self._probe(dest.parent)
        ident, head, head_raw, payload = self.load(dest)
        access = self._store_access(ident, payload, head["aliases"])
        token = CURRENT.set(access)
        try:
            self.validate_payload(payload, ident, allow_pending=False)
        finally:
            CURRENT.reset(token)
        if ident["id"] != expected_identity or digest(head_raw) != expected_head:
            raise ValueError("Store identity or contents changed since confirmation")
        if set(mapping.values()) != {p["root"] for p in ident["projects"]} or len(mapping) != len(ident["projects"]):
            raise ValueError("Explicitly map every stored project to exactly one local project folder")
        for root in mapping:
            canonical(root)
        candidate = self.new_binding(dest, ident, mapping)
        self.journal_save(dict(version=1, operation="adopt", binding_before=None, binding_after=encoded(candidate).decode()))
        self._save_mutable(self.binding_path, encoded(candidate), previous=old_raw, lock_root=self.runtime / "bindings")
        self.journal_clear()
        return dict(**self.status(), message="Verified existing artifact directory opened; no stores merged")

    def recover_send(self, journal, binding):
        from .editor_investigation import terminal_fingerprint
        from .model_projection import parse_terminal_model_call

        ident, head, head_raw, payload = self.load(binding["location"], expected=binding)
        if journal["store_id"] != ident["id"]:
            raise ValueError("Pending request belongs to another artifact store")
        observed = digest(head_raw)
        if observed == journal["after_hash"]:
            self.sync_file(Path(binding["location"]) / "HEAD.json")
            self.journal_clear()
            return dict(**self.status(), message="Complete retained request outcome verified; no request was retried")
        if observed != journal["before_hash"]:
            raise ValueError("Request recovery manifest differs from both recorded outcomes; writes remain blocked")
        check_uuid(journal["generation"])
        staged = Path(binding["location"]) / "versions" / journal["generation"] / "payload"
        output = relative_file(staged, journal["output"])
        try:
            raw = read_bounded(output, 4 * 1024 * 1024, "interrupted request outcome")
        except FileNotFoundError:
            self.sync_file(Path(binding["location"]) / "HEAD.json")
            self.journal_clear()
            return dict(
                **self.status(),
                message="No terminal record was published; saved pending state retained. No request was retried; inspect or end the unresolved investigation explicitly",
            )
        terminal = parse_terminal_model_call(raw)
        if terminal_fingerprint(terminal) != journal["request_fingerprint"]:
            raise ValueError("Request outcome differs from the exact reserved request; preserved without guessing")
        recovered = Path(binding["location"]) / "versions" / str(uuid4()) / "payload"
        self.copy_payload(payload, recovered, head["files"])
        destination = relative_file(recovered, journal["output"])
        directory(destination.parent)
        if destination.exists():
            raise ValueError("Reserved request outcome collided with existing retained material")
        persist_private_new(destination, raw)
        access = self._store_access(ident, recovered, head["aliases"])
        access.head_raw = head_raw
        access.parent_payload = payload
        access.parent_files = inventory(payload)
        token = CURRENT.set(access)
        try:
            self.publish_generation(access)
        finally:
            CURRENT.reset(token)
        return dict(**self.status(), message="Exact retained request outcome recovered. Resume the saved investigation explicitly; no request was retried")
