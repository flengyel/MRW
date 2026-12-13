"""Explicit workspace artifact relocation. The host-local binding is authority.

Managed stores publish complete copy-on-write generations. HEAD lists every
required byte, so a receiving host never opens a half-synchronized generation.
This is local coordination, not a distributed lock or synchronization service.
"""

from __future__ import annotations

from contextlib import contextmanager
from copy import deepcopy
from dataclasses import replace
import os
from pathlib import Path
import re
import stat
from uuid import uuid4

from .artifact_context import COORDINATED, CURRENT, stable_paths
from .artifact_fs import (
    HEX,
    JSON_LIMIT,
    LIMIT,
    MAX_FILES,
    canonical,
    digest,
    filesystem,
    probe as _probe_fs,
    read_json,
    regular,
    relative_file,
)
from .artifact_manifest import content_manifest, inventory, safe_cleanup, verify
from .artifact_migration import ArtifactMigrationMixin
from .local_files import read_bounded
from .mutable_files import file_lock, save_mutable, sync_directory
from .outline_primitives import directory, encoded, identity as check_uuid
from .store_families import (
    CORRESPONDENCE_FILE,
    FAMILY,
    WRITE,
    family_for_directory,
    family_for_method,
    validate_all_families,
)
from .workspace import strict_json


def probe(parent):
    return _probe_fs(parent, filesystem_fn=filesystem, save_fn=save_mutable)


class StoreAccess:
    def __init__(self, manager, identity, payload, aliases=None):
        self.manager, self.identity, self.payload = manager, identity, payload
        self.runtime = manager.runtime
        self.aliases = aliases or {}

    def project(self, root):
        for p in self.identity["projects"]:
            if p["root"] == root:
                return p
        raise ValueError("Project is not part of this verified artifact store")

    def read_location(self, path):
        if self.payload is None:
            return path
        key = str(path)
        if key in self.aliases:
            return relative_file(self.payload, self.aliases[key])
        original = Path(self.identity["original_home"])
        if path.is_relative_to(original):
            rel = path.relative_to(original)
            if rel.parts and (FAMILY.fullmatch(rel.parts[0]) or rel.parts[0] == "model-calls"):
                return self.payload / rel
        return path


class ArtifactStorage(ArtifactMigrationMixin):
    def __init__(self, home, *, checkpoint=None):
        self.home = canonical(home)
        self.runtime = self.home / "artifact-runtime"
        self.binding_path = self.runtime / "active-store.json"
        self.journal = self.runtime / "transaction.json"
        user = next((p for p in self.home.parents if p.name == "User"), None)
        self.coordination = (
            user / "globalStorage" / "flengyel.mrw" / "artifact-coordination" if user else self.home.parent / "artifact-coordination"
        )
        self.held_store = None
        self.checkpoint = checkpoint or (lambda phase: None)

    def _store_access(self, identity, payload, aliases=None):
        return StoreAccess(self, identity, payload, aliases)

    @staticmethod
    def _save_mutable(*args, **kwargs):
        return save_mutable(*args, **kwargs)

    @staticmethod
    def _filesystem(path):
        return filesystem(path)

    @staticmethod
    def _probe(parent):
        return probe(parent)

    @contextmanager
    def store_exclusion(self, identifier):
        check_uuid(identifier)
        if self.held_store == identifier:
            yield
            return
        directory(self.coordination)
        with file_lock(self.coordination / identifier, self.coordination / "locks"):
            previous = self.held_store
            self.held_store = identifier
            try:
                yield
            finally:
                self.held_store = previous

    @contextmanager
    def exclusive(self):
        directory(self.runtime)
        with file_lock(self.runtime / "workspace-store", self.runtime / "coordination"):
            token = COORDINATED.set(True)
            try:
                binding, _ = self.binding()
                if binding:
                    with self.store_exclusion(binding["store_id"]):
                        yield
                else:
                    yield
            finally:
                COORDINATED.reset(token)

    def binding(self):
        try:
            raw = read_bounded(self.binding_path, JSON_LIMIT, "active artifact location")
        except FileNotFoundError:
            return None, None
        b = strict_json(raw)
        if set(b) != {"version", "location", "store_id", "identity_hash", "projects", "epoch"} or b["version"] != 1:
            raise ValueError("Invalid host-local artifact binding; use Recover Artifact Move")
        canonical(b["location"])
        check_uuid(b["store_id"])
        check_uuid(b["epoch"])
        if not HEX.fullmatch(b["identity_hash"]) or not isinstance(b["projects"], dict):
            raise ValueError("Invalid bound store identity")
        return b, raw

    def status(self):
        b, raw = self.binding()
        return dict(
            location=b["location"] if b else str(self.home),
            epoch=digest(raw) if raw else "legacy",
            store_id=b["store_id"] if b else None,
            recovery_required=self.journal.exists(),
            scope="All MRW saved artifacts in this VS Code workspace; other workspaces are unchanged",
            projects=b["projects"] if b else {},
        )

    def load(self, location, *, expected=None):
        try:
            return self._load(location, expected=expected)
        except FileNotFoundError as exc:
            raise ValueError(
                "Artifact store unavailable: incomplete synchronization or missing required material. "
                "Finish synchronization or restore a complete consistent copy before opening it. "
                "Missing file: " + str(exc.filename)
            ) from exc

    def _load(self, location, *, expected=None):
        location = canonical(str(location))
        if not location.is_dir():
            raise ValueError("Artifact directory unavailable. Restore its mount or use Recover Artifact Move; no empty store was created")
        if stat.S_IMODE(location.stat().st_mode) != 0o700:
            raise ValueError("Artifact directory must preserve private mode 0700")
        raw = read_bounded(location / "store.json", JSON_LIMIT, "persistent store identity")
        ident = strict_json(raw)
        if set(ident) != {"schema", "version", "id", "original_home", "projects"} or ident["schema"] != "mrw-artifact-store" or ident["version"] != 2:
            raise ValueError("Unsupported artifact store identity")
        check_uuid(ident["id"])
        canonical(ident["original_home"])
        if not isinstance(ident["projects"], list) or not ident["projects"]:
            raise ValueError("Store contains no identified projects")
        roots, ids = set(), set()
        for project in ident["projects"]:
            if set(project) != {"id", "root", "reference_scopes"}:
                raise ValueError("Invalid project identity mapping")
            check_uuid(project["id"])
            canonical(project["root"])
            scopes = project["reference_scopes"]
            valid_scopes = (
                isinstance(scopes, list)
                and 1 <= len(scopes) <= 32
                and all(isinstance(x, str) and HEX.fullmatch(x) for x in scopes)
                and len(scopes) == len(set(scopes))
            )
            if project["root"] in roots or project["id"] in ids or not valid_scopes:
                raise ValueError("Invalid MRW citation scope mapping")
            roots.add(project["root"])
            ids.add(project["id"])
        if expected and (ident["id"] != expected["store_id"] or digest(raw) != expected["identity_hash"]):
            raise ValueError("Artifact store identity differs from the locally bound store; path spelling is not identity")
        for metadata in ("store.json", "HEAD.json"):
            if stat.S_IMODE(regular(location / metadata).st_mode) != 0o600:
                raise ValueError("Private artifact metadata mode 0600 is not preserved")
        head_raw = read_bounded(location / "HEAD.json", JSON_LIMIT, "complete artifact manifest")
        head = strict_json(head_raw)
        if set(head) != {"version", "store_id", "generation", "files", "aliases"} or head["version"] != 1 or head["store_id"] != ident["id"]:
            raise ValueError("Incomplete or incompatible artifact manifest")
        check_uuid(head["generation"])
        if not isinstance(head["files"], dict) or len(head["files"]) > MAX_FILES or not isinstance(head["aliases"], dict):
            raise ValueError("Invalid complete artifact manifest")
        for _n, row in head["files"].items():
            if not isinstance(row, dict) or set(row) != {"sha256", "size"} or not HEX.fullmatch(row["sha256"]) or type(row["size"]) is not int or row["size"] < 0:
                raise ValueError("Invalid artifact content hash or size")
        if sum(row["size"] for row in head["files"].values()) > LIMIT:
            raise ValueError("Artifact generation exceeds its size limit")
        payload = relative_file(location, "versions/" + head["generation"] + "/payload")
        found = inventory(location)
        allowed = {"store.json", "HEAD.json"}
        for name in found:
            if name not in allowed and not re.fullmatch(r"versions/[a-f0-9-]{36}/payload/.+", name):
                raise ValueError("Unrecognized or conflicting file in synchronized store: " + name)
        verify(payload, head["files"], private=True)
        if content_manifest(inventory(payload)) != head["files"]:
            raise ValueError("Incomplete synchronization or unexpected files in the active generation")
        for original, name in head["aliases"].items():
            canonical(original)
            if name not in head["files"]:
                raise ValueError("Missing required dependent record")
        access = StoreAccess(self, ident, payload, head["aliases"])
        token = CURRENT.set(access)
        try:
            self.validate_payload(payload, ident)
        finally:
            CURRENT.reset(token)
        return ident, head, head_raw, payload

    def validate_payload(self, payload, ident, *, allow_pending=True):
        """Validate required retained bytes and existing investigation identities."""
        validate_all_families(payload, ident, allow_pending=allow_pending)

    def legacy_identity(self, roots):
        projects = {str(canonical(p)): True for p in roots}
        if self.home.exists():
            for folder in self.home.iterdir():
                family = family_for_directory(folder.name)
                if family is None:
                    continue
                for path in family.legacy_root_files(folder):
                    if path.exists():
                        projects[read_json(path)["project_root"]] = True
        return dict(
            schema="mrw-artifact-store",
            version=2,
            id=str(uuid4()),
            original_home=str(self.home),
            projects=[
                dict(
                    id=str(uuid4()),
                    root=root,
                    reference_scopes=[digest((root + "\0" + str(self.home / ("outlines-" + digest(root.encode())))).encode())],
                )
                for root in sorted(projects)
            ],
        )

    def dependent_manifest(self, payload, ident, aliases):
        access = StoreAccess(self, ident, payload, aliases)
        result = {}
        for project in ident["projects"]:
            state = payload / ("investigation-" + digest(project["root"].encode())) / "active.json"
            if not state.exists():
                continue
            active = read_json(state)["active"]
            if not active:
                continue
            if active["phase"] != "terminal":
                raise ValueError("Unresolved investigation transmission; reconcile or end it before moving")
            for side, revision in [("parent", "revision"), ("child", "record_revision")]:
                saved = active[side]
                original = canonical(saved["path"])
                actual = access.read_location(original)
                if actual.is_relative_to(payload):
                    continue
                st = regular(actual)
                raw = read_bounded(actual, 4 * 1024 * 1024, "required dependent record")
                if digest(raw) != saved[revision]:
                    raise ValueError("Required dependent record changed or is unavailable")
                result[str(actual)] = dict(sha256=digest(raw), size=len(raw), device=st.st_dev, inode=st.st_ino)
        return result

    def source(self, roots):
        b, raw = self.binding()
        if b:
            ident, head, _, payload = self.load(b["location"], expected=b)
            return b, raw, ident, head["aliases"], payload, inventory(Path(b["location"])), self.dependent_manifest(payload, ident, head["aliases"])
        ident = self.legacy_identity(roots)
        return None, None, ident, {}, self.home, inventory(self.home, legacy=True), self.dependent_manifest(self.home, ident, {})

    def publish_generation(self, access):
        access.aliases = self.dependencies(access.payload, access.identity, access.aliases)
        self.validate_payload(access.payload, access.identity)
        candidate = dict(
            version=1,
            store_id=access.identity["id"],
            generation=access.payload.parent.name,
            files=content_manifest(inventory(access.payload)),
            aliases=access.aliases,
        )
        raw = encoded(candidate)
        if access.payload == access.parent_payload:
            if raw != access.head_raw:
                raise ValueError("Active artifact generation changed without staging; recover before writing")
            return
        if self.journal.exists():
            previous = read_bounded(self.journal, JSON_LIMIT, "storage transaction")
            journal = strict_json(previous)
            if journal["operation"] != "send":
                raise ValueError("Unexpected pending publication; recover it first")
            journal["after_hash"] = digest(raw)
            self.journal_save(journal, previous)
        else:
            self.journal_save(dict(version=1, operation="publish", before_hash=digest(access.head_raw), after_hash=digest(raw)))
        save_mutable(Path(self.binding()[0]["location"]) / "HEAD.json", raw, previous=access.head_raw, lock_root=self.runtime / "heads")
        self.journal_clear()
        leftovers = safe_cleanup(access.parent_payload, access.parent_files) if access.parent_files else []
        if not leftovers:
            try:
                for dirpath, _dirs, files in os.walk(access.parent_payload, topdown=False):
                    current = Path(dirpath)
                    if current != access.parent_payload and not files:
                        current.rmdir()
                access.parent_payload.rmdir()
                access.parent_payload.parent.rmdir()
                sync_directory(access.parent_payload.parent.parent)
            except OSError:
                pass
        access.head_raw = raw
        access.parent_payload = access.payload
        access.parent_files = inventory(access.payload)

    def before_transmission(self, access, prepared, investigation):
        """Preserve the existing durable pending-reservation / provider cut line."""
        from .editor_investigation import InvestigationStore, prepared_fingerprint

        if investigation is not None:
            old_payload = access.payload
            self.publish_generation(access)  # Pending pointer is durable BEFORE transport.
            new_payload = old_payload.parent.parent / str(uuid4()) / "payload"
            self.copy_payload(old_payload, new_payload, content_manifest(access.parent_files))
            output = new_payload / prepared.operation.output.relative_to(old_payload)
            directory(output.parent)
            access.payload = new_payload
            prepared = replace(prepared, operation=replace(prepared.operation, output=output))
            investigation = InvestigationStore(str(new_payload / investigation.directory.relative_to(old_payload)), str(investigation.root))
        self.journal_save(
            dict(
                version=1,
                operation="send",
                store_id=access.identity["id"],
                before_hash=digest(access.head_raw),
                after_hash=None,
                generation=access.payload.parent.name,
                output=str(prepared.operation.output.relative_to(access.payload)),
                request_fingerprint=prepared_fingerprint(prepared),
            )
        )
        return prepared, investigation

    def discard_candidate(self, location, payload, identity):
        """Discard only this call's unpublished, unjournaled private generation."""
        try:
            if self.journal.exists() or not payload.exists():
                return
            current = strict_json(read_bounded(Path(location) / "HEAD.json", JSON_LIMIT, "active artifact head"))
            if current["generation"] == payload.parent.name:
                return
            observed = payload.stat()
            if (observed.st_dev, observed.st_ino) != identity:
                return
            rows = inventory(payload)
            if safe_cleanup(payload, rows):
                return
            payload.rmdir()
            payload.parent.rmdir()
            sync_directory(payload.parent.parent)
        except (OSError, ValueError):
            # An identity change or uncertain cleanup preserves bytes for inspection.
            pass

    def run(self, request, dispatch):
        """Every updated extension writer enters this exclusion and reads binding."""
        if self.journal.exists():
            raise ValueError("Artifact operation needs recovery; run MRW: Recover Artifact Move. Writes remain blocked")
        status = self.status()
        b, _ = self.binding()
        method = request["method"]
        mutating = method in WRITE or method in ("project", "correspondence_report_export")
        if mutating and request.pop("artifact_epoch", None) != status["epoch"]:
            raise ValueError(
                "Artifact location changed; this stale client cannot write. Refresh Artifact Location and reopen the reader; unsaved text is retained"
            )
        request.pop("artifact_epoch", None)
        if not b:
            access = StoreAccess(self, None, None)
            token = CURRENT.set(access)
            try:
                draft = request.get("draft")
                if draft and method in ("prepare_assistance", "send_assistance"):
                    output = canonical(draft["output"])
                    if output.parent != self.home / "model-calls":
                        raise ValueError("Unexpected artifact output directory")
                    directory(output.parent)
                return dispatch(request)
            finally:
                CURRENT.reset(token)
        ident, head, head_raw, payload = self.load(b["location"], expected=b)
        copying = method in WRITE
        generation = str(uuid4()) if copying else head["generation"]
        active_payload = Path(b["location"]) / "versions" / generation / "payload"
        old_files = inventory(payload) if copying else None
        candidate_identity = None
        if copying:
            directory(active_payload)
            st = active_payload.stat()
            candidate_identity = (st.st_dev, st.st_ino)
        access = StoreAccess(self, ident, active_payload, head["aliases"])
        access.head_raw = head_raw
        access.parent_payload = payload
        access.parent_files = old_files
        token = CURRENT.set(access)
        preserve_candidate = False
        try:
            if copying:
                self.copy_payload(payload, active_payload, head["files"])
            req = deepcopy(request)

            def translate(value):
                root = value.get("project_root")
                if root is None:
                    return
                if root not in b["projects"]:
                    raise ValueError("Wrong workspace project; explicitly open the synchronized store for this local folder first")
                original = b["projects"][root]
                value["project_root"] = original
                if "store" in value:
                    family = family_for_method(method)
                    expected = self.home / (family + "-" + digest(root.encode()))
                    if Path(value["store"]) != expected:
                        raise ValueError("Unexpected or stale private-store locator")
                    value["store"] = str(active_payload / (family + "-" + digest(original.encode())))

            translate(req)
            if isinstance(req.get("draft"), dict):
                translate(req["draft"])
                out = canonical(req["draft"]["output"])
                if out.parent != self.home / "model-calls":
                    raise ValueError("Unexpected ModelCall output locator")
                req["draft"]["output"] = str(active_payload / "model-calls" / out.name)
                if copying:
                    directory(active_payload / "model-calls")
            result = dispatch(req)
            if method == "send_assistance" and result.get("status") == "not_sent":
                return stable_paths(result)
            if result.get("blocked") or result.get("investigation", {}).get("blocked"):
                # Status-only operations reserve no external work. Discard their
                # own candidate if HEAD and the journal prove it unpublished.
                preserve_candidate = method not in ("outline_trash", "outline_restore")
                return result
            if copying:
                self.publish_generation(access)
            return stable_paths(result)
        finally:
            CURRENT.reset(token)
            if copying and not preserve_candidate:
                self.discard_candidate(b["location"], active_payload, candidate_identity)


def storage_action(request):
    fields = {
        "artifact_status": set(),
        "artifact_recover": set(),
        "artifact_plan": {"destination", "roots"},
        "artifact_move": {"destination", "roots", "manifest"},
        "artifact_inspect": {"destination"},
        "artifact_adopt": {"destination", "mapping", "store_id", "head_hash"},
        "artifact_match_reference": {"reference", "project", "local_root"},
    }
    method = request.get("method")
    if method not in fields or set(request) != fields[method] | {"protocol", "method", "artifact_home"}:
        raise ValueError("Invalid artifact storage command fields")
    manager = ArtifactStorage(request["artifact_home"])
    with manager.exclusive():
        method = request["method"]
        if method == "artifact_status":
            return manager.status()
        if method == "artifact_plan":
            return manager.plan(request["destination"], request["roots"])
        if method == "artifact_move":
            return manager.move(request["destination"], request["roots"], request["manifest"])
        if method == "artifact_recover":
            return manager.recover()
        if method == "artifact_inspect":
            ident, head, raw, _payload = manager.load(request["destination"])
            return dict(store_id=ident["id"], projects=[p["root"] for p in ident["projects"]], files=len(head["files"]), head_hash=digest(raw))
        if method == "artifact_match_reference":
            from .outline_references import parse_reference

            b, _ = manager.binding()
            if not b or request["local_root"] not in b["projects"]:
                return {"matches": False}
            ident, _head, _raw, _payload = manager.load(b["location"], expected=b)
            original = b["projects"][request["local_root"]]
            project = next(p for p in ident["projects"] if p["root"] == original)
            scope = digest(("mrw-store-v1\0" + ident["id"] + "\0" + project["id"]).encode())
            ref = parse_reference(request["reference"])
            return {"matches": ref["scope"] in {scope, *project["reference_scopes"]}}
        if method == "artifact_adopt":
            return manager.adopt(request["destination"], request["mapping"], request["store_id"], request["head_hash"])
        raise ValueError("Unknown artifact storage action")
