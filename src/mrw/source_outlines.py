"""Offline source-region views: quotations, reader work and supplied evidence.

This private view state uses Source/SourceOccurrence/VersionedSpan semantics.
It is not a proof graph, a FormalFact generator, a checker or a model client.
"""
from bisect import bisect_right
from copy import deepcopy
from hashlib import sha256
from pathlib import Path
import re
from uuid import uuid4, uuid5, NAMESPACE_URL

from .local_files import read_bounded
from .mutable_files import private_directory, save_mutable, sync_directory
from .outline_primitives import (
    BIBLIOGRAPHY,
    CONTEXT_KINDS,
    LEVELS,
    MAX_STATE,
    NOTE_KINDS,
    ORIGINS,
    SCHEMA,
    SPAN_FIELDS,
    directory,
    encoded,
    fields,
    goal_entries,
    identity,
    item_by_id,
    local_path,
    note,
    now,
    revision,
    text,
    validate_state,
)
from .outline_view import EnrichedOutlineStore as OutlineStore
from .private_persistence import persist_private_new
from .source import SourceDocument
from .source_lifecycle_state import status as _lifecycle_status
from .source_spans import (
    MAX_REGION,
    MAX_SOURCE,
    NUMBERED_TITLE,
    TEXT_FORMATS,
    host_point,
    line_table,
    logical_text,
    ordinary_source,
    passage_title,
    preceding_numbered_result,
    select_span,
    span_text,
)
from .workspace import strict_json


def mutate(store, change):
    value = deepcopy(store.state)
    kind = change.get('kind') if isinstance(change, dict) else None
    source = store.source()
    def selection():
        span = select_span(source, change['start'], change['end'])
        span_text(source, span)
        return span
    def region():
        item = item_by_id(value['regions'], change['region'])
        if item is None:
            raise ValueError('Select an existing passage')
        return item
    def existing(collection, key):
        item = item_by_id(value[collection], change[key])
        if item is None:
            raise ValueError('Selected association changed; reopen the saved source')
        return item
    if kind == 'add_region':
        fields(change, {'kind', 'start', 'end'}, 'region selection')
        span = select_span(source, change['start'], change['end'])
        title = passage_title(span_text(source, span)) or f'Passage {len(value["regions"]) + 1}'
        if title == 'Proof':
            result = preceding_numbered_result(source, span, value['regions'])
            if result:
                title = 'Proof of ' + result
        value['regions'].append(dict(id=str(uuid4()), title=title,
            level='argument', span=span, statement=None, collapsed=False, annotations=[]))
    elif kind == 'statement':
        fields(change, {'kind', 'region', 'statement_kind', 'start', 'end'}, 'statement selection')
        region()['statement'] = dict(kind=change['statement_kind'], span=selection())
    elif kind == 'replace_region':
        fields(change, {'kind', 'region', 'start', 'end'}, 'region replacement selection')
        region()['span'] = selection()
    elif kind == 'context':
        fields(change, {'kind', 'context_kind', 'label', 'start', 'end'}, 'context selection')
        value['contexts'].append(dict(id=str(uuid4()), kind=change['context_kind'], label=change['label'], span=selection()))
    elif kind == 'replace_context':
        fields(change, {'kind', 'context', 'start', 'end'}, 'context replacement selection')
        existing('contexts', 'context')['span'] = selection()
    elif kind == 'edit_context':
        fields(change, {'kind', 'context', 'context_kind', 'label'}, 'context description')
        existing('contexts', 'context').update(kind=change['context_kind'], label=change['label'])
    elif kind == 'remove_context':
        fields(change, {'kind', 'context'}, 'context removal')
        value['contexts'].remove(existing('contexts', 'context'))
    elif kind == 'evidence_association':
        fields(change, {'kind', 'artifact', 'region', 'selector'}, 'manual evidence association')
        artifact = existing('artifacts', 'artifact')
        # Revise only the manual region/snapshot choice, never the supplied
        # artifact's identity, kind, label, capture time or retained bytes.
        if artifact['kind'] == 'goal_context':
            entries = goal_entries(store.artifact(artifact))
            if type(change['selector']) is not int or not any(e['index'] == change['selector'] for e in entries):
                raise ValueError('Choose an available recorded tactic goal/context')
        elif change['selector'] is not None:
            raise ValueError('Only a recorded tactic goal/context has a snapshot selector')
        artifact.update(region=change['region'], selector=change['selector'])
    elif kind == 'remove_evidence_association':
        fields(change, {'kind', 'artifact'}, 'manual evidence association removal')
        # Keep the artifact and its supplied statement/goal/context explicitly
        # readable as an outline-level reference. This is not artifact deletion.
        existing('artifacts', 'artifact')['region'] = None
    elif kind == 'region':
        fields(change, {'kind', 'region', 'title', 'level', 'collapsed'}, 'region presentation')
        region().update(title=change['title'], level=change['level'], collapsed=change['collapsed'])
    elif kind == 'annotation':
        fields(change, {'kind', 'region', 'id', 'purpose', 'text', 'origin', 'author'}, 'annotation edit')
        target = value['annotations'] if change['region'] is None else region()['annotations']
        updated = dict(id=change['id'] or str(uuid4()), kind=change['purpose'], text=change['text'],
            provenance=dict(origin=change['origin'], author=change['author'] or None, at=now()))
        if change['id'] is None:
            target.append(updated)
        else:
            old = item_by_id(target, change['id'])
            if old is None:
                raise ValueError('Annotation identity changed; reopen it')
            target[target.index(old)] = updated
    elif kind == 'remove_annotation':
        fields(change, {'kind', 'region', 'id'}, 'annotation removal')
        target = value['annotations'] if change['region'] is None else region()['annotations']
        old = item_by_id(target, identity(change['id']))
        if old is None:
            raise ValueError('Annotation identity changed; reopen it')
        target.remove(old)
    elif kind == 'metadata':
        fields(change, {'kind', 'bibliography', 'authorship'}, 'source description')
        value['source']['bibliography'] = change['bibliography']
        value['source']['authorship'] = change['authorship']
    else:
        raise ValueError('Unknown saved source edit')
    store.check_spans(value)
    return store.publish(value)


def _bundled_note(value):
    fields(value, {'id', 'title'}, 'bundled note')
    identifier = text(value['id'], 'bundled note identifier', 128)
    if re.fullmatch(r'mrw:[a-z0-9]+(?:-[a-z0-9]+)*', identifier) is None:
        raise ValueError('Invalid bundled note identifier')
    title = text(value['title'], 'bundled note title', 256)
    if not title.strip() or not title.isprintable():
        raise ValueError('Invalid bundled note title')
    return identifier, title


def import_note(store, source, bundle=None):
    if source.path.suffix.lower() not in {'.md', '.markdown'}:
        raise ValueError('Choose an Obsidian .md or .markdown note')
    value, starts, lines = line_table(source)
    if not value.strip():
        raise ValueError('The selected note is empty')
    if bundle is not None:
        locator, title = bundle
        source_key = 'mrw-bundled-note\0' + locator
    else:
        locator, title = None, source.path.stem
        source_key = 'obsidian-note\0' + str(source.path)
    store.id = str(uuid5(NAMESPACE_URL, '\0'.join((str(store.root), source_key, source.revision))))
    store.directory = store.base / store.id
    if (store.directory / 'outline.json').exists():
        saved = OutlineStore(str(store.base), str(store.root), store.id)
        saved_source = saved.state['source']
        if saved_source['revision'] != source.revision or (bundle is None and saved_source['path'] != str(source.path)):
            raise ValueError('Saved document identity differs; no saved source was replaced')
        saved.require_active()
        return dict(**saved.view(), reused=True)
    regions = []
    offset = 0
    def point(at):
        line = bisect_right(starts, at) - 1
        return line + 1, at - starts[line]
    while offset < len(value):
        # A partial trailing UTF-8 character remains in value for the next span.
        part = value[offset:].encode('utf-8')[:MAX_REGION].decode('utf-8', errors='ignore')
        end = offset + len(part)
        if value[end - 1:end + 1] == '\r\n':
            end -= 1
            part = part[:-1]
        newline = part.rfind('\n')
        if end < len(value) and newline > len(part) // 2:
            end = offset + newline + 1
        a, b = point(offset), point(end)
        span = dict(source_revision=source.revision, start_line=a[0], start_col=a[1], end_line=b[0], end_col=b[1])
        span_text(source, span)
        regions.append(dict(id=str(uuid4()), title='Note', level='argument', span=span,
                            statement=None, collapsed=False, annotations=[]))
        offset = end
    if len(regions) > 1:
        for index, region in enumerate(regions, 1):
            region['title'] = f'Note — part {index}'
    bibliography = dict.fromkeys(BIBLIOGRAPHY)
    bibliography.update(title=title, locator=locator)
    store.state = dict(schema=SCHEMA, version=1, id=store.id, project_root=str(store.root), created_at=now(),
        source=dict(path=str(source.path), revision=source.revision, authorship='unknown', bibliography=bibliography),
        regions=regions, contexts=[], annotations=[], artifacts=[])
    validate_state(store.state, store.root, store.id)
    try:
        directory(store.directory)
        store.retain(source.text.encode('utf-8'), source=True)
    except (OSError, ValueError) as exc:
        return dict(blocked=True, write_error=str(exc))
    return dict(**store.publish(store.state), reused=False)


def outline_action(request):
    method = request['method']
    if method == 'outline_inspect_artifact':
        path = local_path(request['path'])
        raw = read_bounded(path, MAX_SOURCE, 'supporting artifact')
        text(raw.decode('utf-8'), 'supporting artifact', MAX_SOURCE)
        return {'path': str(path.resolve()), 'revision': sha256(raw).hexdigest(),
                'entries': [{k: e[k] for k in ('index', 'label')} for e in goal_entries(raw)]}
    store = OutlineStore(request['store'], request['project_root'], request.get('id'))
    if method in ('outline_list', 'outline_trash_list'):
        if not store.base.exists():
            return {'outlines': []}
        result = []
        for entry in sorted(store.base.iterdir()):
            if re.fullmatch(r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}', entry.name) is None:
                continue
            try:
                saved = OutlineStore(str(store.base), str(store.root), entry.name)
            except FileNotFoundError:
                # An interrupted create may retain a source without publishing
                # its view pointer. It is not an existing editable outline.
                continue
            lifecycle = _lifecycle_status(saved)[0]
            if (lifecycle['state'] == 'trash') != (method == 'outline_trash_list'):
                continue
            if len(result) >= 100:
                raise ValueError('Saved source list exceeds its 100-source limit')
            result.append(dict(id=entry.name, lifecycle=lifecycle, outline_revision=saved.revision, title=saved.state['source']['bibliography']['title'],
                               path=saved.state['source']['path'], revision=saved.state['source']['revision'],
                               locator=saved.state['source']['bibliography']['locator'],
                               upstream_revision=saved.state['source']['bibliography']['revision'],
                               authors=saved.state['source']['bibliography']['authors'],
                               passage_titles=[r['title'] for r in saved.state['regions']],
                               annotation_count=len(saved.state['annotations']) + sum(
                                   len(r['annotations']) for r in saved.state['regions'])))
        return {'outlines': result}
    if method == 'outline_import_note':
        bundle = _bundled_note(request['bundle']) if 'bundle' in request else None
        return import_note(store, ordinary_source(request['path'], request['source_revision']), bundle)
    if method == 'outline_create':
        source = ordinary_source(request['path'], request['source_revision'])
        store.id = str(uuid4()); store.directory = store.base / store.id
        store.state = dict(schema=SCHEMA, version=1, id=store.id, project_root=str(store.root), created_at=now(),
            source=dict(path=str(source.path), revision=source.revision, authorship='unknown',
                bibliography={k: None for k in BIBLIOGRAPHY}),
            regions=[], contexts=[], annotations=[], artifacts=[])
        try:
            directory(store.directory)
            store.retain(source.text.encode('utf-8'), source=True)
        except (OSError, ValueError) as exc:
            return {'blocked': True, 'write_error': str(exc)}
        return store.publish(store.state)
    if method == 'outline_load':
        return store.view()
    store.expect(request['revision'])
    if method == 'outline_mutate':
        return mutate(store, request['change'])
    if method == 'outline_attach':
        path = local_path(request['path'])
        raw = read_bounded(path, MAX_SOURCE, 'supporting artifact')
        text(raw.decode('utf-8'), 'supporting artifact', MAX_SOURCE)
        if sha256(raw).hexdigest() != revision(request['artifact_revision']):
            raise ValueError('Supplied artifact changed since selection')
        value = deepcopy(store.state)
        artifact = dict(id=str(uuid4()), path=str(path.resolve()), revision=request['artifact_revision'], kind=request['kind'],
            label=request['label'], region=request['region'], selector=request['selector'], captured_at=now())
        if artifact['kind'] == 'goal_context' and not any(e['index'] == artifact['selector'] for e in goal_entries(raw)):
            raise ValueError('Choose an available recorded tactic goal/context')
        value['artifacts'].append(artifact)
        validate_state(value, store.root, store.id)
        try:
            store.retain(raw)
        except (OSError, ValueError) as exc:
            return {'blocked': True, 'write_error': str(exc)}
        return store.publish(value)
    if method == 'outline_document':
        if request['artifact'] is None:
            source = store.source()
            return {'text': source.text, 'source_revision': source.revision}
        artifact = item_by_id(store.state['artifacts'], request['artifact'])
        if artifact is None:
            raise ValueError('Unknown retained artifact')
        return {'text': store.artifact(artifact).decode('utf-8'), 'source_revision': artifact['revision']}
    if method == 'outline_navigation':
        source = store.source()
        if request['context'] is not None:
            selected = item_by_id(store.state['contexts'], request['context'])
            if selected is None:
                raise ValueError('Unknown context selection')
            span = selected['span']
        else:
            region = item_by_id(store.state['regions'], request['region'])
            if region is None:
                raise ValueError('Unknown passage')
            span = region['statement']['span'] if request['statement'] and region['statement'] else region['span']
        span_text(source, span)
        if store.state.get('acquisition'):
            return {'retained': True, 'text': source.text, 'source_revision': source.revision,
                    'start': host_point(source, span, 'start'), 'end': host_point(source, span, 'end')}
        current = ordinary_source(str(source.path), source.revision)
        if str(current.path) != store.state['source']['path']:
            raise ValueError('Original source path was redirected')
        normalized = logical_text(source).replace('\r\n', '\n').replace('\r', '\n')
        return {'path': str(source.path), 'source_revision': source.revision,
                'text_revision': sha256(normalized.encode('utf-8')).hexdigest(),
                'start': host_point(source, span, 'start'), 'end': host_point(source, span, 'end')}
    raise ValueError('Unknown saved source action')
