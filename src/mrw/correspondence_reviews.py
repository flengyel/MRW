"""Review, observation refresh, and blind second-reading workflows."""

from __future__ import annotations

from uuid import uuid4

from . import correspondence_schema
from .correspondence_schema import (
    comparison,
    judgments,
    lean_status,
    manuscript_status,
    now,
    reconciliation_text,
    reconstruction_text,
    revision,
    string,
    subject,
    uuid,
    validate_facts,
    validate_review,
)


def source_locator(source):
    return {key: value for key, value in source.items() if key != "text"}


def review_summary(key, item):
    facts = item["facts"]
    return dict(
        id=item["id"],
        revision=key,
        source=source_locator(item["source"]),
        declaration=facts["declaration"],
        module=facts["module"],
        lean_project=facts["project"],
        lean_commit=facts["derived_from"]["commit"],
        kind=correspondence_schema.decision(item["aspects"], facts)[0],
        reviewer=item["reviewer"],
        at=item["at"],
    )


def reading_summaries(store, key):
    items = []
    for identifier, reading in store.heads("reading").items():
        item = store.events["reading"][reading]
        if item["review"] == key:
            items.append(
                dict(
                    id=identifier,
                    revision=reading,
                    stage=item["stage"],
                    reviewer=item.get("reviewer"),
                    saved_before_reveal="revealed_at" in item,
                    reconciled=item["stage"] == "reconciled",
                )
            )
    return items


def discrepancies(store, key, status, aspect_discrepancies):
    result = list(aspect_discrepancies)
    if "changed" in status.values():
        result.append(dict(kind="stale_correspondence", reason="A captured source revision has changed"))
    for observation, item in store.events["observation"].items():
        if item["review"] == key and item["kind"] != "same_signature":
            result.append(dict(kind=item["kind"], at=item["at"], revision=observation))
    for item in reading_summaries(store, key):
        reading = store.events["reading"][item["revision"]]
        for aspect, value in reading.get("reconciliation", {}).items():
            if value["resolution"] == "open":
                result.append(dict(kind="manuscript_vs_formalization", aspect=aspect, reason=value["reason"]))
    return result


def review_view(store, key):
    record = store.event("review", key)
    status = dict(manuscript=manuscript_status(record["source"]), lean=lean_status(record["facts"]))
    source = dict(record["source"], passage=store.passages[key])
    kind, found = correspondence_schema.decision(record["aspects"], record["facts"])
    return dict(
        record,
        revision=key,
        source=source,
        status=status,
        kind=kind,
        discrepancies=discrepancies(store, key, status, found),
        readings=reading_summaries(store, key),
        revisions=sorted(
            (other for other, event in store.events["review"].items() if event["id"] == record["id"]),
            key=lambda other: store.events["review"][other]["at"],
        ),
    )


def same_passage(a, b):
    return (a["uri"], a["revision"], a["start"], a["end"]) == (b["uri"], b["revision"], b["start"], b["end"])


def save_review(store, request):
    source, facts = request["source"], validate_facts(request["facts"])
    aspects = judgments(request["aspects"])
    attribution, verification = request.get("attribution"), request.get("verification")
    prior = request.get("prior")
    payload = dict(
        source=source,
        facts=facts,
        aspects=aspects,
        kind=correspondence_schema.decision(aspects, facts)[0],
        reviewer=request["reviewer"],
        prior=prior,
        attribution=attribution,
        verification=verification,
    )
    passage = validate_review(payload)
    if prior:
        parent = store.event("review", prior)
        if (
            subject(parent["facts"]) != subject(facts)
            or parent["source"]["uri"] != source["uri"]
            or (parent["source"]["revision"] == source["revision"] and not same_passage(parent["source"], source))
        ):
            raise ValueError("A revised judgment must concern the same result and Lean declaration")
        identifier = parent["id"]
    else:
        identifier = str(uuid4())
    for key in store.heads("review").values():
        current = store.events["review"][key]
        if all(current[field] == value for field, value in payload.items()):
            return review_view(store, key)
    if prior and store.heads("review")[identifier] != prior:
        raise ValueError("The review changed; reopen its latest revision before saving")
    key = store.publish("review", dict(payload, id=identifier, at=now()))
    store.passages[key] = passage
    return review_view(store, key)


def refresh_review(store, request):
    key = request["revision"]
    record = store.event("review", key)
    facts = validate_facts(request["facts"], allow_missing=True)
    if subject(facts) != subject(record["facts"]):
        raise ValueError("Read the same declaration to compare its new revision")
    payload = dict(review=key, facts=facts, kind=comparison(record["facts"], facts))
    for observation, existing in store.events["observation"].items():
        if all(existing[field] == value for field, value in payload.items()):
            return dict(existing, revision=observation)
    revision_id = store.publish("observation", dict(payload, id=str(uuid4()), at=now()))
    return dict(store.events["observation"][revision_id], revision=revision_id)


def reading_view(store, key):
    item = store.event("reading", key)
    record = store.event("review", item["review"])
    # A blind panel receives only the selected manuscript statement. In
    # particular its webview receives no declaration, verdict or first-review ID.
    source = dict(source_locator(record["source"]), passage=store.passages[item["review"]])
    result = dict(id=item["id"], revision=key, stage=item["stage"], source=source)
    if item["stage"] != "blind":
        result.update(reconstruction=item["reconstruction"], reviewer=item["reviewer"], saved_at=item["saved_at"])
    if "facts_revealed_at" in item:
        result.update(facts=record["facts"], facts_revealed_at=item["facts_revealed_at"])
    if "revealed_at" in item:
        result.update(review=review_view(store, item["review"]), revealed_at=item["revealed_at"])
    if "reconciliation" in item:
        result["reconciliation"] = item["reconciliation"]
    return result


def reading_action(store, method, request):
    if method == "begin":
        store.event("review", request["review"])
        key = store.publish("reading", dict(id=str(uuid4()), at=now(), stage="blind", prior=None, review=request["review"]))
        return reading_view(store, key)
    identifier = uuid(request["id"])
    current = store.heads("reading").get(identifier)
    if current is None:
        raise ValueError("The second reading is unavailable")
    if method == "read":
        key = request.get("revision", current)
        if store.event("reading", key)["id"] != identifier:
            raise ValueError("Revision belongs to another second reading")
        return reading_view(store, key)
    if revision(request["revision"]) != current:
        raise ValueError("The second reading changed; reopen it before continuing")
    record = store.event("reading", current).copy()
    for field in ("schema", "version", "project_root"):
        del record[field]
    recorded = now()
    if method == "save" and record["stage"] == "blind":
        reconstruction_text(request["reconstruction"])
        reviewer = string(request["reviewer"], "second reader", 512)
        record.update(stage="saved", reconstruction=request["reconstruction"], reviewer=reviewer, saved_at=recorded)
    elif method == "reveal" and record["stage"] == "saved":
        record.update(stage="facts", facts_revealed_at=recorded)
    elif method == "reveal" and record["stage"] == "facts":
        record.update(stage="revealed", revealed_at=recorded)
    elif method == "reconcile" and record["stage"] == "revealed":
        reconciliation_text(request["reconciliation"])
        record.update(stage="reconciled", reconciliation=request["reconciliation"])
    else:
        raise ValueError("Save the reconstruction before reveal and reveal both readings before reconciliation")
    key = store.publish("reading", dict(record, at=recorded, prior=current))
    return reading_view(store, key)
