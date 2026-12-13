"""Correspondence report snapshots, Markdown export, and report Trash lifecycle."""

from __future__ import annotations

from uuid import uuid4

from . import correspondence_schema
from .artifact_context import CURRENT
from .correspondence_reviews import discrepancies, reading_summaries, source_locator
from .correspondence_schema import (
    ASPECTS,
    LIMIT,
    REPORT_LIMIT,
    SOURCE_LIMIT,
    absolute,
    digest,
    encode,
    lean_status,
    local_path,
    manuscript_status,
    now,
    report_rows,
    report_view,
    revision,
    scope_fields,
    utf16_span,
)
from .local_files import read_bounded
from .private_persistence import persist_private_new


def report_snapshot(store, scope):
    scope_fields(scope)
    manuscript = None
    matching = {}
    for key, item in sorted(store.events["review"].items(), key=lambda row: row[1]["at"]):
        source, facts = item["source"], item["facts"]
        if (source["uri"], source["revision"]) != (scope["source_uri"], scope["source_revision"]):
            continue
        manuscript = source["text"]
        if (facts["project"], facts["derived_from"]["commit"]) != (scope["lean_project"], scope["lean_commit"]):
            continue
        # A later revision for another document/project pair does not erase
        # the best available review at the pair selected for this report.
        matching[item["id"]] = key
    inventory = {(item["start"], item["end"]): item["title"] for item in scope.get("results", [])}
    if inventory and manuscript is None:
        path = local_path(scope["source_uri"])
        if path is None or path.resolve() != path:
            raise ValueError("The result inventory requires the exact saved manuscript")
        raw = read_bounded(path, SOURCE_LIMIT, "report manuscript")
        if digest(raw) != scope["source_revision"]:
            raw = raw.removeprefix(b"\xef\xbb\xbf")
        if digest(raw) != scope["source_revision"]:
            raise ValueError("The result inventory does not match the manuscript revision")
        manuscript = raw.decode("utf-8")
    for start, end in inventory:
        utf16_span(manuscript, start, end)
    by_span = {span: [] for span in inventory}
    lean_states = {}
    manuscript_state = manuscript_status(dict(uri=scope["source_uri"], revision=scope["source_revision"]))
    for key in matching.values():
        item = store.events["review"][key]
        facts, source = item["facts"], item["source"]
        actual_span = source["start"], source["end"]
        # A reviewed statement may select just the mathematical prose inside
        # an environment inventoried by the atlas. Preserve its precise range.
        containing = [span for span in inventory if span[0] <= actual_span[0] < actual_span[1] <= span[1]]
        span = min(containing, key=lambda s: s[1] - s[0]) if containing else actual_span
        inventory.setdefault(span, source.get("label", source["title"]))
        facts_key = digest(encode(facts["derived_from"]))
        if facts_key not in lean_states:
            lean_states[facts_key] = lean_status(facts)
        status = dict(manuscript=manuscript_state, lean=lean_states[facts_key])
        kind, found = correspondence_schema.decision(item["aspects"], facts)
        by_span.setdefault(span, []).append(
            dict(
                id=item["id"],
                revision=key,
                declaration=facts["declaration"],
                module=facts["module"],
                kind=kind,
                aspects=item["aspects"],
                axioms=facts["axiom_dependencies"],
                discrepancies=discrepancies(store, key, status, found),
                status=status,
                second_readings=reading_summaries(store, key),
                passage=source_locator(source),
                source_location=facts["source_location"],
            )
        )
    if len(inventory) > REPORT_LIMIT:
        raise ValueError("Report contains too many results")
    rows = []
    for (start, end), title in sorted(inventory.items()):
        reviews = by_span[(start, end)]
        rows.append(
            dict(
                title=title,
                start=start,
                end=end,
                source_revision=scope["source_revision"],
                lean_commit=scope["lean_commit"],
                review=reviews[-1] if reviews else None,
                alternatives=reviews[:-1],
            )
        )
    value = dict(scope=scope, rows=rows)
    if len(encode(value)) > LIMIT - 4096:
        raise ValueError("The report exceeds the snapshot size limit")
    return value


def report_markdown(snapshot):
    def cell(value):
        escapes = {
            "&": "&amp;", "<": "&lt;", ">": "&gt;", "|": "&#124;", "\r": " ", "\n": " ",
            "\x60": "&#96;", "[": "&#91;", "]": "&#93;", "*": "&#42;", "_": "&#95;",
            "$": "&#36;", "~": "&#126;", "\\": "&#92;",
        }
        return "".join(escapes.get(char, char) for char in str(value))

    def literal(value):
        return "<code>" + cell(value) + "</code>"

    def row(*values):
        return "| " + " | ".join(values) + " |"

    scope = snapshot["scope"]
    lines = [
        "# Paper–Lean correspondence review",
        "",
        "Manuscript " + literal(scope["source_uri"]),
        "",
        "Lean project " + literal(scope["lean_project"]),
        "",
        row("Result", "Exact manuscript revision and range", "Lean commit and declaration", "Verdict", "Aspects", "Axioms", "Discrepancies", "Second reading"),
        row(*(["---"] * 8)),
    ]
    for item in report_rows(snapshot["rows"]):
        for review in [item["review"], *item.get("alternatives", [])]:
            passage = review["passage"] if review else item
            source = literal(item["source_revision"]) + f" {passage['start']}–{passage['end']} (UTF-16 offsets)"
            if review and passage.get("reference"):
                source += " " + literal(passage["reference"])
            lean = literal(item["lean_commit"])
            facts, discrepancies_text, readings = "", "", ""
            if review:
                lean += " " + literal(review["module"] + " · " + review["declaration"])
                location = review.get("source_location")
                if location:
                    start, end = location["start"], location["end"]
                    lean += "<br>" + literal(location["path"]) + " " + literal(location["revision"])
                    lean += f" {start['line'] + 1}:{start['column']}–{end['line'] + 1}:{end['column']} (scalar columns)"
                aspects = ", ".join(cell(aspect + "=" + review["aspects"][aspect]["verdict"]) for aspect in ASPECTS)
                facts = ", ".join(literal(axiom) for axiom in review["axioms"])
                discrepancies_text = ", ".join(
                    cell(entry["kind"] + (" · " + entry["reason"] if entry.get("reason") else ""))
                    for entry in review["discrepancies"]
                )
                readings = ", ".join(
                    "reconstruction saved before reveal" + ("; reconciled" if entry["reconciled"] else "")
                    if entry["saved_before_reveal"]
                    else cell(entry["stage"])
                    for entry in review["second_readings"]
                )
            else:
                aspects = ""
            verdict = cell(review["kind"] or "Open") if review else "Unreviewed"
            lines.append(row(cell(item["title"]), source, lean, verdict, aspects, facts, discrepancies_text, readings))
    lines.append("")
    return "\n".join(lines).encode()


def reports_action(store, method, request):
    if method in ("build", "save"):
        snapshot = report_snapshot(store, request["scope"])
        key = digest(encode(snapshot))
        if method == "build":
            return dict(snapshot, revision=key)
        if request.get("expected") is not None and revision(request["expected"]) != key:
            raise ValueError("Report inputs changed; rebuild the preview before saving")
        for record, raw in store.reports.values():
            if record["digest"] == key and record["state"] != "deleted":
                if record["state"] == "trash":
                    raise ValueError("This report is in Trash; restore the snapshot to reuse it")
                return report_view(record, raw)
        record = dict(
            schema="mrw.correspondence-report",
            version=1,
            project_root=store.project,
            id=str(uuid4()),
            at=now(),
            state="active",
            digest=key,
            snapshot=snapshot,
            transition=str(uuid4()),
        )
        return store.publish_report(record)
    record, raw = store.report(request["id"])
    if method == "read":
        return report_view(record, raw)
    if method == "export":
        destination = absolute(request["destination"])
        if destination.suffix.lower() != ".md" or destination.parent.resolve(strict=True) != destination.parent:
            raise ValueError("Choose a Markdown file in an existing local directory")
        private_roots = [store.folder]
        access = CURRENT.get()
        if access is not None:
            private_roots.append(access.manager.home)
            if access.payload is not None:
                private_roots.append(access.payload.parents[2])
        if any(destination.is_relative_to(root) for root in private_roots):
            raise ValueError("Export to an ordinary file outside private MRW storage")
        persist_private_new(destination, report_markdown(record["snapshot"]))
        return dict(path=str(destination))
    if revision(request["revision"]) != digest(raw):
        raise ValueError("Report status changed; reopen the snapshot before changing it")
    required, target = {"trash": ("active", "trash"), "restore": ("trash", "active"), "delete": ("trash", "deleted")}[method]
    if record["state"] != required:
        raise ValueError("This action is unavailable for the current report state")
    snapshot = None if target == "deleted" else record["snapshot"]
    return store.publish_report(dict(record, state=target, snapshot=snapshot, transition=str(uuid4())), raw)
