"""Exact revision-pinned reviews, blind readings, and report snapshots.

Facade over correspondence_schema, correspondence_store, correspondence_reviews,
and correspondence_reports.
"""

from __future__ import annotations

from .artifact_context import read_location
from .correspondence_reports import report_markdown, report_snapshot, reports_action
from .correspondence_reviews import (
    discrepancies,
    reading_action,
    reading_summaries,
    reading_view,
    refresh_review,
    review_summary,
    review_view,
    same_passage,
    save_review,
    source_locator,
)
from .correspondence_schema import (
    ASPECTS,
    COMMON,
    ENTRY_LIMIT,
    EVENTS,
    FIELDS,
    GIT,
    HEX,
    LIMIT,
    REPORT_LIMIT,
    RESOLUTIONS,
    SORRY_REASON,
    SOURCE_LIMIT,
    STAGES,
    TEMPORARY,
    TOTAL_LIMIT,
    VERDICTS,
    WRITE_METHODS,
    absolute,
    aspect_decision,
    check_keys,
    comparison,
    decision,
    digest,
    encode,
    judgments,
    lean_status,
    local_path,
    manuscript_status,
    now,
    receipt,
    reconciliation_text,
    reconstruction_text,
    report_rows,
    report_view,
    revision,
    scope_fields,
    source_snapshot,
    string,
    subject,
    utf16_span,
    uuid,
    validate_facts,
    validate_review,
)
from .correspondence_store import Store
from .mutable_files import file_lock
from .publication_guard import publication_guard


def validate_store(store, project_root):
    """Verify retained record structure and bindings without touching current sources."""
    return Store(store, project_root)


def _dispatch(store, method, request):
    if method == "correspondence_list":
        return dict(
            reviews=sorted(
                (review_summary(key, store.events["review"][key]) for key in store.heads("review").values()),
                key=lambda item: item["at"],
                reverse=True,
            ),
            reports=sorted(
                (report_view(record, raw, include_rows=False) for record, raw in store.reports.values() if record["state"] != "deleted"),
                key=lambda item: item["at"],
                reverse=True,
            ),
        )
    if method == "correspondence_review":
        return review_view(store, request["revision"])
    if method == "correspondence_save":
        return save_review(store, request)
    if method == "correspondence_refresh":
        return refresh_review(store, request)
    if method.startswith("correspondence_reconstruction_"):
        return reading_action(store, method.removeprefix("correspondence_reconstruction_"), request)
    return reports_action(store, method.removeprefix("correspondence_report_"), request)


def action(request):
    method = request["method"]
    required, optional = FIELDS[method]
    check_keys(request, required | {"method"}, optional | {"protocol"})
    folder = read_location(absolute(request["store"]))
    if method in WRITE_METHODS:
        with publication_guard(folder / "record.json"), file_lock(folder, folder.parent / "correspondence-locks"):
            return _dispatch(Store(folder, request["project_root"]), method, request)
    return _dispatch(Store(folder, request["project_root"]), method, request)
