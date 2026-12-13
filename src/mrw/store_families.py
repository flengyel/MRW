"""Declarative registry of MRW private store families for ArtifactStorage.

Centralizes the 5 formerly duplicated per-family definitions (directory regex,
write methods, legacy owned-file filters, legacy project-root discovery,
method-prefix routing, and payload validation).
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
import re
from typing import Callable, Iterable

from .artifact_fs import digest
from .correspondence_records import WRITE_METHODS as CORRESPONDENCE_WRITES
from .local_files import read_bounded
from .outline_primitives import identity as check_uuid

CORRESPONDENCE_FILE = re.compile(
    r"(?:(?:reviews|readings|observations)/[a-f0-9]{64}|"
    r"reports/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})\.json"
)


@dataclass(frozen=True)
class StoreFamily:
    name: str
    method_prefixes: tuple[str, ...]
    write_methods: frozenset[str]
    owns_legacy_parts: Callable[[list[str]], bool]
    legacy_root_files: Callable[[Path], Iterable[Path]]
    validate_project_store: Callable[[Path, str, bool], None]


def _validate_outlines(base: Path, root: str, _allow_pending: bool) -> None:
    if not base.exists():
        return
    from .outline_notes import note_action
    from .outline_view import EnrichedOutlineStore as OutlineStore
    from .reader_diagrams_view import validate_retained
    from .source_lifecycle_state import status

    for folder in base.iterdir():
        if folder.name == "locks":
            continue
        check_uuid(folder.name)
        if not (folder / "outline.json").exists():
            raise ValueError("Incomplete saved outline: " + str(folder))
        store = OutlineStore(str(base), root, folder.name)
        status(store)
        store.check_spans(store.state)
        for artifact in store.state["artifacts"]:
            store.artifact(artifact)
        note_action(dict(method="outline_notes", store=str(base), project_root=root, id=folder.name))
        validate_retained(store)


def _validate_justification(folder: Path, root: str, _allow_pending: bool) -> None:
    from .route_materials import listing as materials_listing
    from .route_pending import catalog
    from .route_records import list_records

    for _retained in list_records(folder, root):
        pass
    for _intent in catalog(folder, root):
        pass
    for _material in materials_listing(folder, root):
        pass


def _validate_correspondence(folder: Path, root: str, _allow_pending: bool) -> None:
    from .correspondence_records import validate_store as validate_correspondence

    validate_correspondence(folder, root)


def _validate_books(folder: Path, root: str, _allow_pending: bool) -> None:
    from .book_sampler import validate_books
    from .reading_catalog import ReadingCatalog

    ReadingCatalog(str(folder), root, "books", validate_books)


def _validate_feeds(folder: Path, root: str, _allow_pending: bool) -> None:
    from .math_news import validate_feeds
    from .reading_catalog import ReadingCatalog

    ReadingCatalog(str(folder), root, "feeds", validate_feeds)


def _validate_investigation(folder: Path, root: str, allow_pending: bool) -> None:
    from .editor_investigation import InvestigationStore, as_state, checked_parent
    from .investigation_actions import restore_investigation

    inv = InvestigationStore(str(folder), root)
    if inv.active:
        checked_parent(inv.active)
        if inv.active["phase"] != "terminal":
            if allow_pending:
                return
            raise ValueError("An unresolved child transmission blocks moving/opening this store; reconcile or end it explicitly first")
        restored = restore_investigation(as_state(inv.active))
        if restored.error:
            raise ValueError("Required investigation record unavailable: " + restored.error)


STORE_FAMILIES: tuple[StoreFamily, ...] = (
    StoreFamily(
        name="outlines",
        method_prefixes=("outline_",),
        write_methods=frozenset(
            {
                "outline_trash",
                "outline_restore",
                "outline_continue_note",
                "outline_source_import",
                "outline_create",
                "outline_capture_ranges",
                "outline_import_note",
                "outline_mutate",
                "outline_attach",
                "outline_update_note",
                "outline_stacks_import",
                "outline_kerodon_import",
                "outline_render_diagram",
            }
        ),
        owns_legacy_parts=lambda parts: (
            len(parts) == 3
            and re.fullmatch(r"[a-f0-9-]{36}", parts[1]) is not None
            and (
                parts[2] in ("outline.json", "obsidian-links.json", "diagram-renders.json", "source-status.json")
                or re.fullmatch(r"(?:source|artifact)-[a-f0-9]{64}\.bin", parts[2]) is not None
            )
        ),
        legacy_root_files=lambda folder: folder.glob("*/outline.json"),
        validate_project_store=_validate_outlines,
    ),
    StoreFamily(
        name="investigation",
        method_prefixes=(),  # default fallback family
        write_methods=frozenset({"update_investigation", "end_investigation", "resume_investigation", "send_assistance"}),
        owns_legacy_parts=lambda parts: len(parts) == 2 and parts[1] == "active.json",
        legacy_root_files=lambda folder: [folder / "active.json"],
        validate_project_store=_validate_investigation,
    ),
    StoreFamily(
        name="justification",
        method_prefixes=("route_",),
        write_methods=frozenset(
            {
                "route_material_create",
                "route_material_import",
                "route_material_edit",
                "route_material_write",
                "route_material_accept",
                "route_stage",
                "route_run",
            }
        ),
        owns_legacy_parts=lambda parts: (
            (len(parts) == 2 and re.fullmatch(r"[a-f0-9]{64}\.json", parts[1]) is not None)
            or (len(parts) == 3 and parts[1] in ("pending", "preparations") and re.fullmatch(r"[a-f0-9]{64}\.json", parts[2]) is not None)
        ),
        legacy_root_files=lambda folder: [*folder.glob("*.json"), *folder.glob("pending/*.json"), *folder.glob("preparations/*.json")],
        validate_project_store=_validate_justification,
    ),
    StoreFamily(
        name="correspondence",
        method_prefixes=("correspondence_",),
        write_methods=frozenset(CORRESPONDENCE_WRITES),
        owns_legacy_parts=lambda parts: len(parts) == 3 and CORRESPONDENCE_FILE.fullmatch("/".join(parts[1:])) is not None,
        legacy_root_files=lambda folder: (
            file for file in folder.glob("*/*.json") if CORRESPONDENCE_FILE.fullmatch(file.relative_to(folder).as_posix())
        ),
        validate_project_store=_validate_correspondence,
    ),
    StoreFamily(
        name="books",
        method_prefixes=("book_",),
        write_methods=frozenset({"book_index", "book_pdf_add", "book_correct"}),
        owns_legacy_parts=lambda parts: len(parts) == 2 and parts[1] == "catalog.json",
        legacy_root_files=lambda folder: [folder / "catalog.json"],
        validate_project_store=_validate_books,
    ),
    StoreFamily(
        name="feeds",
        method_prefixes=("feed_",),
        write_methods=frozenset({"feed_add", "feed_replace", "feed_remove"}),
        owns_legacy_parts=lambda parts: len(parts) == 2 and parts[1] == "catalog.json",
        legacy_root_files=lambda folder: [folder / "catalog.json"],
        validate_project_store=_validate_feeds,
    ),
)

FAMILIES_BY_NAME: dict[str, StoreFamily] = {family.name: family for family in STORE_FAMILIES}
FAMILY = re.compile("(" + "|".join(family.name for family in STORE_FAMILIES) + ")-[a-f0-9]{64}")
WRITE: set[str] = set().union(*(family.write_methods for family in STORE_FAMILIES))


def family_for_directory(dirname: str) -> StoreFamily | None:
    match = FAMILY.fullmatch(dirname)
    return FAMILIES_BY_NAME[match.group(1)] if match else None


def owns_legacy_path(name: str) -> bool:
    parts = name.split("/")
    if len(parts) == 2 and parts[0] == "model-calls" and parts[1].endswith(".json"):
        return True
    family = family_for_directory(parts[0])
    return bool(family and family.owns_legacy_parts(parts))


def family_for_method(method: str) -> str:
    for family in STORE_FAMILIES:
        if any(method.startswith(prefix) for prefix in family.method_prefixes):
            return family.name
    return "investigation"


def validate_all_families(payload: Path, ident: dict, *, allow_pending: bool = True) -> None:
    """Validate retained model-calls and every registered family for each project."""
    from .model_projection import parse_terminal_model_call

    calls = payload / "model-calls"
    if calls.exists():
        for record in calls.iterdir():
            parse_terminal_model_call(read_bounded(record, 4 * 1024 * 1024, "saved ModelCall"))
    for project in ident["projects"]:
        root = project["root"]
        key = digest(root.encode())
        for family in STORE_FAMILIES:
            family.validate_project_store(payload / f"{family.name}-{key}", root, allow_pending)
