"""Core-owned source snapshots. Offline reading never loads a source plugin."""

from __future__ import annotations

import base64
from copy import deepcopy
import importlib.metadata
from urllib.parse import urlsplit
from uuid import NAMESPACE_URL, uuid4, uuid5

from .artifact_context import CURRENT, reference_scopes
from .local_files import read_bounded
from .outline_primitives import BIBLIOGRAPHY, SCHEMA, directory, encoded, identity, now, validate_state
from .outline_view import EnrichedOutlineStore as OutlineStore
from .private_persistence import persist_private_new
from .source import SourceDocument
from .source_plugins import LIMIT, Acquisition, Registry, manifest, qualified, resource_limit
from .source_snapshot import digest, metadata_check, model_check, published_identity, snapshot
from .workspace import strict_json


def preparation_directory(store):
    access = CURRENT.get()
    runtime = access.manager.runtime if access else store.base.parent / "artifact-runtime"
    target = runtime / "source-preparations"
    directory(target)
    return target


def packet_check(packet):
    expected_keys = {"spec", "producer", "item", "plan", "resources", "model", "retrievedAt", "derivedFrom"}
    if not isinstance(packet, dict) or set(packet) != expected_keys:
        raise ValueError("Invalid source preparation")
    spec = manifest(packet["spec"])
    producer = packet["producer"]
    if producer != dict(pluginId=spec["pluginId"], pluginVersion=spec["pluginVersion"], apiVersion=1):
        raise ValueError("Invalid source transformation producer")
    metadata_check(spec, packet["item"], packet["plan"])
    resources = {}
    if not isinstance(packet["resources"], dict) or not 1 <= len(packet["resources"]) <= resource_limit(spec):
        raise ValueError("Invalid retained source resources")
    for name, record in packet["resources"].items():
        if not isinstance(record, dict) or set(record) != {"url", "sha256", "bytes"}:
            raise ValueError("Invalid acquired resource record")
        if not isinstance(name, str) or not name or len(name) > 128 or any(p in (".", "..", "") for p in name.split("/")):
            raise ValueError("Invalid retained resource name")
        parsed = urlsplit(record["url"])
        if parsed.scheme != "https" or parsed.username or parsed.password or parsed.fragment or "https://" + parsed.netloc not in spec["origins"]:
            raise ValueError("Invalid retained resource URL")
        raw = base64.b64decode(record["bytes"], validate=True)
        if digest(raw) != record["sha256"] or len(raw) > LIMIT:
            raise ValueError("Acquired source bytes changed")
        raw.decode("utf-8")
        resources[name] = raw
    if sum(map(len, resources.values())) > LIMIT:
        raise ValueError("Acquired source exceeds 2 MiB")
    primary = packet["plan"]["primary"]
    if primary not in resources:
        raise ValueError("Primary source bytes are missing")
    source = SourceDocument.from_bytes("/" + primary, resources[primary])
    model_check(packet["model"], source)
    return spec, resources, source


def save_preparation(store, packet):
    packet_check(packet)
    ticket = str(uuid4())
    persist_private_new(
        preparation_directory(store) / (ticket + ".json"),
        encoded(dict(project=str(store.root), scope=reference_scopes(store)[0], packet=packet)),
    )
    model = packet["model"]
    primary_bytes = base64.b64decode(packet["resources"][packet["plan"]["primary"]]["bytes"])
    return dict(
        ticket=ticket,
        preview=dict(
            title=model["title"],
            sourceId=packet["spec"]["sourceId"],
            sourceName=packet["spec"]["name"],
            producer=packet["producer"],
            revision=packet["plan"]["revision"],
            sourceRevision=digest(primary_bytes),
            choices=model["choices"],
            default=model["default"],
            capabilities=packet["spec"]["capabilities"],
            attribution=packet["spec"]["attribution"],
        ),
    )


def prepare(request, downloader=None):
    store = OutlineStore(request["store"], request["project_root"])
    spec, adapter = Registry().adapter(request["source_id"])
    if not spec["capabilities"]["savedImport"]:
        raise ValueError("This source plugin does not support saved import")
    try:
        if not adapter.recognize(request["input"]):
            raise ValueError("The selected source plugin does not recognize this input")
        item = adapter.normalize(request["input"])
        host = Acquisition(spec, downloader)
        plan = adapter.plan(deepcopy(item), host)
        resources = {name: resource["bytes"] for name, resource in host.resources.items()}
        if not resources or plan["primary"] not in resources:
            raise ValueError("The plugin acquisition plan did not retain its primary source")
        model = adapter.parse(deepcopy(item), resources, deepcopy(plan))
        live = adapter.live_url(deepcopy(item))
        url = urlsplit(live)
        if url.scheme != "https" or url.username or url.password or "https://" + url.netloc not in spec["origins"]:
            raise ValueError("Plugin live-page URL is outside its declared origins")
        plan = dict(plan, canonicalUrl=live)
        packet = dict(
            spec=spec,
            producer=dict(pluginId=spec["pluginId"], pluginVersion=spec["pluginVersion"], apiVersion=1),
            item=item,
            plan=plan,
            resources={
                name: dict(
                    url=resource["url"],
                    sha256=digest(resource["bytes"]),
                    bytes=base64.b64encode(resource["bytes"]).decode(),
                )
                for name, resource in host.resources.items()
            },
            model=model,
            retrievedAt=now(),
            derivedFrom=None,
        )
        return save_preparation(store, packet)
    except Exception as exc:
        raise ValueError("Source plugin " + spec["pluginId"] + " failed: " + str(exc)) from exc


def commit_import(request):
    store = OutlineStore(request["store"], request["project_root"])
    ticket = identity(request["ticket"])
    saved = strict_json(read_bounded(preparation_directory(store) / (ticket + ".json"), 8 * 1024 * 1024, "source preparation"))
    if saved.get("project") != str(store.root) or saved.get("scope") != reference_scopes(store)[0]:
        raise ValueError("Source preparation belongs to another workspace")
    packet = saved["packet"]
    spec, resources, source = packet_check(packet)
    model = deepcopy(packet["model"])
    choice = next((c for c in model["choices"] if c["id"] == request["section"]), None)
    if choice is None:
        raise ValueError("Choose an available source section")
    if not spec["capabilities"]["sectionSelection"] and choice["id"] != "whole":
        raise ValueError("This plugin does not support section selection")
    identifier = qualified(spec["sourceId"], packet["item"]["itemId"])
    key = packet["plan"].get("identityKey", identifier + "@" + source.revision)
    if request["section"] != "whole":
        key += ":section:" + request["section"]
    if packet["derivedFrom"]:
        key += ":derived:" + packet["derivedFrom"] + ":" + digest(encoded(model))
    store.id = str(uuid5(NAMESPACE_URL, str(store.root) + "\0" + key))
    store.directory = store.base / store.id
    if (store.directory / "outline.json").exists():
        existing = OutlineStore(str(store.base), str(store.root), store.id)
        existing.require_active()
        if existing.source().revision != source.revision or published_identity(existing) != identifier:
            raise ValueError("Existing source identity conflicts; no saved work was overwritten")
        result = existing.view()
        result["reused"] = True
        return result

    model["parts"] = model["parts"][choice["first"] : choice["last"]]
    model["choices"] = [dict(id=request["section"], title=choice["title"], first=0, last=len(model["parts"]))]
    model["default"] = request["section"]

    regions = []
    mapping = []
    for index, part in enumerate(model["parts"]):
        region_id = str(uuid5(NAMESPACE_URL, store.id + ":part:" + str(index)))
        mapping.append(region_id)
        level = "argument" if part["role"] == "proof" else "concepts_results" if part["role"] == "statement" else "orientation"
        regions.append(
            dict(
                id=region_id,
                title=part["title"],
                level=level,
                span=part["span"],
                statement=None,
                collapsed=False,
                annotations=[],
            )
        )

    artifacts = []
    records = {}

    def retain_artifact(name, raw):
        artifact_id = str(uuid5(NAMESPACE_URL, store.id + ":" + name))
        artifacts.append(
            dict(
                id=artifact_id,
                path=str(store.blob(digest(raw))),
                revision=digest(raw),
                kind="supporting_artifact",
                label=name,
                region=None,
                selector=None,
                captured_at=packet["retrievedAt"],
            )
        )
        return artifact_id

    for name, raw in resources.items():
        records[name] = dict(
            url=packet["resources"][name]["url"],
            sha256=digest(raw),
            artifact=None if name == packet["plan"]["primary"] else retain_artifact(name, raw),
        )

    saved_model = dict(
        schema="mrw.source-snapshot",
        version=1,
        sourceId=spec["sourceId"],
        itemId=packet["item"]["itemId"],
        sourceRevision=source.revision,
        spec=spec,
        producer=packet["producer"],
        item=packet["item"],
        plan=packet["plan"],
        resources=records,
        model=model,
        regions=mapping,
        selectedScope=request["section"],
        retrievedAt=packet["retrievedAt"],
        derivedFrom=packet["derivedFrom"],
    )
    raw_model = encoded(saved_model)
    if len(raw_model) > LIMIT:
        raise ValueError("Retained normalized source model exceeds 2 MiB")
    acquisition = retain_artifact("Source display and acquisition mappings", raw_model)

    bibliography = {field: None for field in BIBLIOGRAPHY}
    bibliography.update(
        title=model["title"] + ((" · " + choice["title"]) if request["section"] != "whole" else ""),
        authors=spec["attribution"]["authors"],
        reference=packet["plan"]["canonicalUrl"],
        locator=identifier,
        revision=packet["plan"]["revision"].get("label") or "Snapshot SHA-256 " + source.revision,
    )
    state = dict(
        schema=SCHEMA,
        version=2,
        id=store.id,
        project_root=str(store.root),
        created_at=now(),
        source=dict(
            path=str(store.blob(source.revision, source=True)),
            revision=source.revision,
            authorship="unknown",
            bibliography=bibliography,
        ),
        regions=regions,
        contexts=[],
        annotations=[],
        artifacts=artifacts,
        acquisition=dict(kind="source-plugin", artifact=acquisition),
    )
    validate_state(state, store.root, store.id)
    allowed = {
        store.blob(source.revision, source=True).name,
        "outline.json",
        *("artifact-" + a["revision"] + ".bin" for a in artifacts),
    }
    if store.directory.exists() and any(p.name not in allowed for p in store.directory.iterdir()):
        raise ValueError("Existing source destination contains unrelated work")
    try:
        directory(store.directory)
        store.retain(source.text.encode("utf-8"), source=True)
        for name, raw in resources.items():
            if name != packet["plan"]["primary"]:
                store.retain(raw)
        store.retain(raw_model)
        result = store.publish(state)
    except (OSError, ValueError) as exc:
        return dict(blocked=True, write_error=str(exc))
    result["reused"] = False
    return result


def retained_reference(request):
    store = OutlineStore(request["store"], request["project_root"], request["id"])
    store.expect(request["revision"])
    view = store.view()["outline"]["published"]
    tag = request["tag"]
    identifier = tag if ":" in tag else qualified(view["source_id"], tag)
    target = next((p for p in view["parts"].values() if p["qualified_tag"] == identifier and p["role"] == "statement"), None)
    if target is None:
        raise ValueError("The cited passage is not retained in this source")
    from .outline_references import pinned_reference, reference_action

    reference = pinned_reference(store, store.source(), target["region"], target["span"])
    return reference_action(
        dict(method="outline_follow_reference", store=str(store.base), project_root=str(store.root), reference=reference)
    )


def reparse(request):
    store = OutlineStore(request["store"], request["project_root"], request["id"])
    store.expect(request["revision"])
    saved = snapshot(store)
    spec, adapter = Registry().adapter(saved["sourceId"])
    resources = {}
    for name, record in saved["resources"].items():
        if record["artifact"] is None:
            resources[name] = store.source().text.encode()
        else:
            artifact = next(a for a in store.state["artifacts"] if a["id"] == record["artifact"])
            resources[name] = store.artifact(artifact)
    try:
        model = adapter.parse(deepcopy(saved["item"]), resources, deepcopy(saved["plan"]))
    except Exception as exc:
        raise ValueError("Source reparse failed; original snapshot preserved: " + str(exc)) from exc
    choice = next((c for c in model["choices"] if c["id"] == saved["selectedScope"]), None)
    if choice is None:
        raise ValueError("The new parser no longer identifies the saved scope; no annotation was moved")
    model["default"] = choice["id"]
    packet = dict(
        spec=spec,
        producer=dict(pluginId=spec["pluginId"], pluginVersion=spec["pluginVersion"], apiVersion=1),
        item=saved["item"],
        plan=saved["plan"],
        resources={
            name: dict(
                url=saved["resources"][name]["url"],
                sha256=digest(raw),
                bytes=base64.b64encode(raw).decode(),
            )
            for name, raw in resources.items()
        },
        model=model,
        retrievedAt=now(),
        derivedFrom=store.id,
    )
    return save_preparation(store, packet)


def action(request):
    method = request["method"]
    if method == "outline_source_prepare":
        return prepare(request)
    if method == "outline_source_import":
        return commit_import(request)
    if method == "outline_source_reference":
        return retained_reference(request)
    if method == "outline_source_reparse":
        return reparse(request)
    registry = Registry()
    if method == "source_plugins_list":
        return registry.list()
    if method == "source_plugins_installed":
        return dict(
            adapters=[
                dict(entryPoint=entry.name, distribution=entry.dist.name, version=entry.dist.version)
                for entry in importlib.metadata.entry_points(group="mrw.sources")
            ]
        )
    if method == "source_plugins_add_profile":
        return registry.add_profile(request["path"])
    if method == "source_plugins_add_adapter":
        return registry.add_adapter(request["entry_point"], request["distribution"])
    if method == "source_plugins_change":
        if type(request["enabled"]) is not bool or type(request["remove"]) is not bool:
            raise ValueError("Invalid source plugin activation choice")
        return registry.change(request["source_id"], request["enabled"], request["remove"])
    raise ValueError("Unsupported source plugin action")
