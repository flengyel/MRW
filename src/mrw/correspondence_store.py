"""Content-addressed event and report storage for correspondence records."""

from __future__ import annotations

import stat

from .artifact_context import read_location
from .correspondence_schema import (
    ENTRY_LIMIT,
    EVENTS,
    LIMIT,
    REPORT_LIMIT,
    STAGES,
    TEMPORARY,
    TOTAL_LIMIT,
    absolute,
    check_keys,
    comparison,
    digest,
    encode,
    reconciliation_text,
    reconstruction_text,
    report_view,
    revision,
    scope_fields,
    string,
    subject,
    uuid,
    validate_facts,
    validate_review,
)
from .local_files import read_bounded
from .mutable_files import private_directory, save_mutable, sync_directory
from .private_persistence import persist_private_new
from .workspace import strict_json


class Store:
    def __init__(self, store, project):
        self.folder = read_location(absolute(str(store)))
        if self.folder.resolve() != self.folder:
            raise ValueError("Correspondence store must be a canonical private directory")
        self.project = str(absolute(project))
        self.events = {kind: {} for kind in EVENTS}
        self.reports = {}
        self.passages = {}
        self._heads = {}
        self.size = 0
        self.count = 0
        if self.folder.exists():
            self._load()

    def _load(self):
        for folder in self.folder.iterdir():
            if folder.name not in (*EVENTS.values(), "reports") or folder.is_symlink() or not folder.is_dir():
                raise ValueError("Invalid correspondence storage directory")
            kind = next((key for key, name in EVENTS.items() if name == folder.name), "report")
            for file in folder.iterdir():
                st = file.lstat()
                self._reserve(st.st_size)
                if not stat.S_ISREG(st.st_mode):
                    raise ValueError("Invalid correspondence storage entry")
                if TEMPORARY.fullmatch(file.name):
                    continue
                if file.suffix != ".json":
                    raise ValueError("Unrecognized correspondence storage entry")
                raw = read_bounded(file, LIMIT, "correspondence record")
                record = strict_json(raw)
                if not isinstance(record, dict) or (
                    record.get("schema") != "mrw.correspondence-" + kind
                    or type(record.get("version")) is not int
                    or record["version"] != 1
                    or record.get("project_root") != self.project
                ):
                    raise ValueError("Correspondence record schema or workspace differs")
                uuid(record.get("id"))
                string(record.get("at"), "record time", 64)
                if kind == "report":
                    if file.stem != record["id"]:
                        raise ValueError("Report identity differs from its storage filename")
                    self._validate_report(record)
                    self.reports[record["id"]] = (record, raw)
                else:
                    if digest(raw) != revision(file.stem):
                        raise ValueError("Correspondence record bytes changed")
                    self.events[kind][file.stem] = record
        self._validate_events()

    def _reserve(self, size, count=1):
        if size > LIMIT or self.size + size > TOTAL_LIMIT or self.count + count > ENTRY_LIMIT:
            raise ValueError("Correspondence storage limit reached; earlier reviews are preserved")
        self.size += size
        self.count += count

    def _validate_events(self):
        for key, record in self.events["review"].items():
            check_keys(
                record,
                {
                    "schema",
                    "version",
                    "project_root",
                    "id",
                    "at",
                    "source",
                    "facts",
                    "aspects",
                    "reviewer",
                    "kind",
                    "prior",
                    "attribution",
                    "verification",
                },
            )
            self.passages[key] = validate_review(record, allow_legacy=True)
            if record["prior"]:
                parent = self.event("review", record["prior"])
                if record["id"] != parent["id"] or subject(record["facts"]) != subject(parent["facts"]):
                    raise ValueError("Review revision changed its identity")
                old, new = parent["source"], record["source"]
                if new["uri"] != old["uri"] or (
                    new["revision"] == old["revision"] and (new["start"], new["end"]) != (old["start"], old["end"])
                ):
                    raise ValueError("Revision refers to another manuscript passage")
        for record in self.events["observation"].values():
            check_keys(record, {"schema", "version", "project_root", "id", "at", "review", "facts", "kind"})
            reviewed = self.event("review", record["review"])
            validate_facts(record["facts"], allow_missing=True)
            if subject(record["facts"]) != subject(reviewed["facts"]) or record["kind"] != comparison(reviewed["facts"], record["facts"]):
                raise ValueError("Observation differs from its exact reviewed declaration")
        for item in self.events["reading"].values():
            self._validate_reading(item)
        for kind in ("review", "reading"):
            self.heads(kind)

    def _validate_reading(self, item):
        required = {"schema", "version", "project_root", "id", "at", "review", "prior", "stage"}
        stage = item.get("stage")
        if stage not in STAGES:
            raise ValueError("Invalid second-reading stage")
        index = STAGES.index(stage)
        if index >= 1:
            required |= {"reviewer", "reconstruction", "saved_at"}
        if index >= 2:
            required.add("facts_revealed_at")
        if index >= 3:
            required.add("revealed_at")
        if index >= 4:
            required.add("reconciliation")
        check_keys(item, required)
        if index >= 1:
            string(item["reviewer"], "second reader", 512)
            reconstruction_text(item["reconstruction"])
            string(item["saved_at"], "second-reading saved timestamp", 64)
        if index >= 2:
            string(item["facts_revealed_at"], "facts reveal timestamp", 64)
        if index >= 3:
            string(item["revealed_at"], "first-review reveal timestamp", 64)
        if index >= 4:
            reconciliation_text(item["reconciliation"])
        self.event("review", item["review"])
        if index:
            parent = self.event("reading", item["prior"])
            shared = set(parent) - {"prior", "stage", "at"}
            if parent["stage"] != STAGES[index - 1] or any(parent[key] != item[key] for key in shared):
                raise ValueError("Second reading changed evidence or advanced out of order")
        elif item["prior"] is not None:
            raise ValueError("Blind reading must precede every disclosure")

    def _validate_report(self, record):
        check_keys(record, {"schema", "version", "project_root", "id", "at", "state", "snapshot", "digest", "transition"})
        uuid(record["transition"])
        if record["state"] not in ("active", "trash", "deleted"):
            raise ValueError("Invalid report lifecycle state")
        revision(record["digest"])
        snapshot = record["snapshot"]
        if record["state"] == "deleted":
            if snapshot is not None:
                raise ValueError("Deleted report still has snapshot bytes")
            return
        check_keys(snapshot, {"scope", "rows"})
        scope_fields(snapshot["scope"])
        if not isinstance(snapshot["rows"], list) or len(snapshot["rows"]) > REPORT_LIMIT or digest(encode(snapshot)) != record["digest"]:
            raise ValueError("Report snapshot differs from its saved revision")

    def event(self, kind, key):
        value = self.events[kind].get(revision(key))
        if value is None:
            raise ValueError("The exact saved " + kind + " revision is unavailable")
        return value

    def heads(self, kind):
        if kind in self._heads:
            return self._heads[kind]
        events = self.events[kind]
        prior = {item["prior"] for item in events.values() if item["prior"]}
        heads = {}
        for key, item in events.items():
            if key in prior:
                continue
            if item["id"] in heads:
                raise ValueError("Conflicting correspondence revisions; earlier work is preserved")
            heads[item["id"]] = key
        if {item["id"] for item in events.values()} != heads.keys():
            raise ValueError("Cyclic correspondence revisions")
        self._heads[kind] = heads
        return heads

    def publish(self, kind, payload):
        record = dict(schema="mrw.correspondence-" + kind, version=1, project_root=self.project, **payload)
        raw = encode(record)
        self._reserve(len(raw))
        key = digest(raw)
        folder = self.folder / EVENTS[kind]
        private_directory(folder)
        persist_private_new(folder / (key + ".json"), raw)
        if not (folder / (key + ".json")).exists():
            raise ValueError("Saved record did not survive publication")
        self.events[kind][key] = record
        self._heads.pop(kind, None)
        sync_directory(folder.parent)
        return key

    def report(self, identifier):
        result = self.reports.get(uuid(identifier))
        if result is None or result[0]["state"] == "deleted":
            raise ValueError("The saved report is unavailable")
        return result

    def publish_report(self, record, previous=None):
        raw = encode(record)
        self._reserve(len(raw) - (len(previous) if previous else 0), count=int(previous is None))
        if len(raw) > LIMIT:
            raise ValueError("Report snapshot exceeds the record size limit")
        folder = self.folder / "reports"
        private_directory(folder)
        target = folder / (record["id"] + ".json")
        if previous is None:
            persist_private_new(target, raw)
            sync_directory(folder.parent)
        else:
            save_mutable(target, raw, previous=previous, lock_root=self.folder.parent / "correspondence-locks")
        self.reports[record["id"]] = (record, raw)
        return report_view(record, raw)
