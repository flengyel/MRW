"""Retain the exact passages selected by an overview or the book sampler."""
from hashlib import sha256
from uuid import NAMESPACE_URL, uuid5

from .outline_primitives import (
    BIBLIOGRAPHY, MAX_WORK, SCHEMA, directory, encoded, fields, now, text, validate_state,
)
from .outline_references import pinned_reference
from .outline_view import EnrichedOutlineStore as OutlineStore
from .source import SourceDocument
from .source_spans import MAX_REGION, MAX_SOURCE, ordinary_source, select_span, span_text

MAX_PASSAGES = 48


def capture_text(path, expected, selection):
    original = ordinary_source(path, expected, limit=MAX_WORK)
    if str(original.path) != path:
        raise ValueError('The selected source path was redirected')
    if selection is None:
        if len(original.text.encode()) > MAX_SOURCE:
            raise ValueError('Select a chapter of at most 2 MiB to retain from this work')
        return original, None
    fields(selection, {'start', 'end'}, 'chapter selection')
    span = select_span(original, selection['start'], selection['end'])
    raw = span_text(original, span, MAX_SOURCE).encode()
    return SourceDocument.from_bytes(original.path, raw), {'kind': 'excerpt', 'original': original.revision, 'span': span}


def retain_passages(store, source, capture, title, passages, *, edition=None, locator=None):
    title = text(title, 'work title', 384)
    if not title.strip() or not isinstance(passages, list) or not 1 <= len(passages) <= MAX_PASSAGES:
        raise ValueError('Choose 1–48 passages and a work title')
    regions = []
    seen = set()
    total = 0
    for passage in passages:
        fields(passage, {'title', 'start', 'end'}, 'reading passage')
        label = text(passage['title'], 'passage title', 768)
        span = select_span(source, passage['start'], passage['end'])
        exact = span_text(source, span, MAX_REGION)
        key = encoded(span)
        if key in seen:
            raise ValueError('Duplicate reading passage')
        seen.add(key)
        total += len(exact.encode())
        regions.append(dict(title=label, level='concepts_results', span=span,
                            statement=None, collapsed=False, annotations=[]))
    if total > MAX_SOURCE:
        raise ValueError('Choose fewer passages from this chapter')

    locator = text(locator, 'source locator', 384, optional=True)
    edition = text(edition, 'source edition', 384, optional=True)
    identity = [str(store.root), str(source.path), source.revision, capture, title, edition, locator, sorted(key.decode() for key in seen)]
    store.id = str(uuid5(NAMESPACE_URL, 'mrw-reading\0' + sha256(encoded(identity)).hexdigest()))
    store.directory = store.base / store.id
    for region in regions:
        region['id'] = str(uuid5(NAMESPACE_URL, store.id + '\0' + encoded(region['span']).decode()))

    if (store.directory / 'outline.json').exists():
        saved = OutlineStore(str(store.base), str(store.root), store.id)
        saved.require_active()
        source = saved.source()
        store = saved
    else:
        bibliography = dict.fromkeys(BIBLIOGRAPHY)
        if capture and capture['kind'] == 'excerpt' and locator is None:
            scope = capture['span']
            locator = f"Original lines {scope['start_line']}–{scope['end_line']}"
        bibliography.update(title=title, edition=edition, locator=locator,
                            revision=capture['original'] if capture else None)
        state = dict(schema=SCHEMA, version=1, id=store.id, project_root=str(store.root), created_at=now(),
                     source=dict(path=str(source.path), revision=source.revision, authorship='unknown', bibliography=bibliography),
                     regions=regions, contexts=[], annotations=[], artifacts=[])
        if capture:
            state['capture'] = capture
        validate_state(state, store.root, store.id)
        directory(store.directory)
        store.retain(source.text.encode(), source=True)
        result = store.publish(state)
        if result.get('blocked'):
            raise ValueError('The passages could not be retained: ' + result['write_error'])

    # A changed reader association still leaves the originally cited text available.
    return [pinned_reference(store, source, entry['id'], entry['span']) for entry in regions]


def capture_action(request):
    source, capture = capture_text(request['path'], request['source_revision'], request['selection'])
    store = OutlineStore(request['store'], request['project_root'])
    return {'references': retain_passages(store, source, capture, request['title'], request['passages'])}
