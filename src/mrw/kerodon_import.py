"""Explicit one-page Kerodon snapshots; no downloaded HTML or scripts execute.

The exact official response is retained with SHA-256 and UTC acquisition time.
It is not described as a Git-pinned TeX source. Only published mathematical page
content is projected into the existing inert source reader; navigation/comments
and scripts are not mathematical content. All later reading is offline.
"""
import base64
from datetime import datetime, timedelta
from hashlib import sha256
from html import unescape
from html.parser import HTMLParser
import http.client
from pathlib import Path
import re
from urllib.error import URLError
from urllib.request import build_opener, HTTPRedirectHandler, ProxyHandler, Request
from uuid import uuid4, uuid5, NAMESPACE_URL

from .artifact_context import reference_scopes
from .kerodon_core import (
    LIMIT,
    MANIFEST,
    PACKET,
    Page,
    SOURCE_ID,
    _manifest,
    compact_paragraphs,
    digest,
    enrich,
    extract,
    plain,
    recipe,
)
from .local_files import read_bounded
from .outline_primitives import BIBLIOGRAPHY, SCHEMA, directory, encoded, fields, identity, now, validate_state
from .outline_view import EnrichedOutlineStore as OutlineStore
from .private_persistence import persist_private_new
from .published_sources import local_tag, citation, qualified_tag, qualify_view
from .source import SourceDocument
from .source_api import source_span
from .source_spans import span_text
from .stacks_tex import display_tokens
from .workspace import strict_json


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise ValueError('Kerodon acquisition redirect refused')


def fetch(url, limit):
    if not re.fullmatch(r'https://kerodon\.net/tag/[A-Z0-9]{4}', url):
        raise ValueError('Unsupported Kerodon acquisition endpoint')
    request = Request(url, headers={'User-Agent': 'MRW-Kerodon-Importer/1', 'Accept-Encoding': 'identity'})
    try:
        with build_opener(ProxyHandler({}), _NoRedirect()).open(request, timeout=20) as response:
            if response.status != 200 or response.headers.get('Content-Encoding', 'identity') != 'identity':
                raise ValueError('Unsupported Kerodon response')
            if response.headers.get_content_type() not in ('text/html', 'application/xhtml+xml'):
                raise ValueError('Kerodon did not return an HTML page')
            size = response.headers.get('Content-Length')
            if size and (not size.isdecimal() or int(size) > limit):
                raise ValueError('Kerodon page exceeds its byte limit')
            raw = response.read(limit + 1)
    except (URLError, http.client.HTTPException, TimeoutError, OSError) as exc:
        detail = getattr(exc, 'reason', exc)
        raise ValueError('Kerodon download failed: ' + str(detail)) from exc
    if len(raw) > limit:
        raise ValueError('Kerodon page exceeds its byte limit')
    return raw


def unpack(packet):
    fields(packet, {'schema', 'version', 'source_id', 'tag', 'retrieved_at', 'page'}, 'Kerodon acquisition')
    if packet['schema'] != PACKET or type(packet['version']) is not int or packet['version'] != 1 or packet['source_id'] != SOURCE_ID:
        raise ValueError('Unsupported Kerodon acquisition identity')
    if local_tag(SOURCE_ID, packet['tag']) != packet['tag']:
        raise ValueError('Noncanonical Kerodon tag')
    when = packet['retrieved_at']
    if not isinstance(when, str) or len(when) > 64 or datetime.fromisoformat(when).utcoffset() != timedelta(0):
        raise ValueError('Invalid Kerodon UTC acquisition time')
    if not isinstance(packet['page'], str) or len(packet['page']) > (LIMIT * 4 // 3 + 8):
        raise ValueError('Kerodon page exceeds its byte limit')
    raw = base64.b64decode(packet['page'], validate=True)
    if len(raw) > LIMIT or b'\0' in raw:
        raise ValueError('Unsupported Kerodon exact-byte payload')
    raw.decode('utf-8')
    return raw


def preparation_directory(store):
    from .artifact_context import CURRENT
    access = CURRENT.get()
    runtime = access.manager.runtime if access is not None else store.base.parent / 'artifact-runtime'
    target = runtime / 'kerodon-preparations'
    if target.resolve() != target:
        raise ValueError('Redirected Kerodon preparation directory')
    directory(target)
    return target


def prepare(request, downloader=None):
    tag = local_tag(SOURCE_ID, request['input'])
    raw = (downloader or fetch)(citation(SOURCE_ID, tag), LIMIT)
    packet = dict(schema=PACKET, version=1, source_id=SOURCE_ID, tag=tag, retrieved_at=now(),
                  page=base64.b64encode(raw).decode('ascii'))
    raw = unpack(packet)
    source = SourceDocument.from_bytes('/kerodon-' + tag + '.html', raw)
    section = extract(source, tag)
    store = OutlineStore(request['store'], request['project_root'])
    ticket = str(uuid4())
    persist_private_new(preparation_directory(store) / (ticket + '.json'), encoded(dict(
        scope=reference_scopes(store)[0], project=str(store.root), packet_hash=digest(encoded(packet)))))
    return dict(ticket=ticket, packet=packet, section=section, source_revision=source.revision)


def commit_import(request):
    store = OutlineStore(request['store'], request['project_root'])
    ticket, packet = identity(request['ticket']), request['packet']
    saved = strict_json(read_bounded(preparation_directory(store) / (ticket + '.json'), 4096, 'Kerodon preparation'))
    if saved != dict(scope=reference_scopes(store)[0], project=str(store.root), packet_hash=digest(encoded(packet))):
        raise ValueError('Kerodon preparation changed or belongs to another workspace')
    raw = unpack(packet)
    source = SourceDocument.from_bytes('/kerodon-' + packet['tag'] + '.html', raw)
    section = extract(source, packet['tag'])
    store.id = str(uuid5(NAMESPACE_URL, str(store.root) + '\0' + qualified_tag(SOURCE_ID, packet['tag']) + '@' + source.revision))
    store.directory = store.base / store.id
    if store.directory.resolve() != store.directory:
        raise ValueError('Redirected Kerodon import directory')
    if (store.directory / 'outline.json').exists():
        existing = OutlineStore(str(store.base), str(store.root), store.id)
        existing.require_active()
        _manifest(existing)
        result = existing.view(); result['reused'] = True
        return result
    parts, regions = [], []
    for index, part in enumerate(section['parts']):
        key = str(uuid5(NAMESPACE_URL, store.id + ':part:' + str(index)))
        parts.append(dict(**part, region=key))
        regions.append(dict(id=key, title=part['title'], level='orientation' if part['role'] == 'context' else
                            'argument' if part['role'] == 'proof' else 'concepts_results', span=part['span'],
                            statement=None, collapsed=False, annotations=[]))
    manifest = dict(schema=MANIFEST, version=1, source_id=SOURCE_ID, tag=packet['tag'],
                    retrieved_at=packet['retrieved_at'], source_revision=source.revision, parts=parts)
    retained = encoded(manifest); key = str(uuid5(NAMESPACE_URL, store.id + ':provenance'))
    artifact = dict(id=key, path=str(store.blob(digest(retained))), revision=digest(retained),
                    kind='supporting_artifact', label='Kerodon page provenance', region=None, selector=None,
                    captured_at=packet['retrieved_at'])
    bibliography = {k: None for k in BIBLIOGRAPHY}
    bibliography.update(title=section['title'], authors='Jacob Lurie', reference=citation(SOURCE_ID, packet['tag']),
                        locator=qualified_tag(SOURCE_ID, packet['tag']) + ' · section ' + section['section_number'],
                        revision='Page SHA-256 ' + source.revision)
    state = dict(schema=SCHEMA, version=2, id=store.id, project_root=str(store.root), created_at=now(),
        source=dict(path=str(store.blob(source.revision, source=True)), revision=source.revision,
                    authorship='unknown', bibliography=bibliography), regions=regions, contexts=[], annotations=[],
        artifacts=[artifact], acquisition=dict(kind='kerodon-section', artifact=key))
    validate_state(state, store.root, store.id)
    if len(encoded(state)) > 512 * 1024:
        raise ValueError('Kerodon saved source exceeds the existing state limit')
    for part in parts:
        span_text(source, part['span'])
    allowed = {store.blob(source.revision, source=True).name, 'outline.json', 'artifact-' + artifact['revision'] + '.bin'}
    if store.directory.exists() and any(p.name not in allowed for p in store.directory.iterdir()):
        raise ValueError('Existing import directory contains unrelated material')
    try:
        directory(store.directory); store.retain(raw, source=True); store.retain(retained)
        result = store.publish(state)
    except (OSError, ValueError) as exc:
        return {'blocked': True, 'write_error': str(exc)}
    result['reused'] = False
    return result


def retained_reference(request):
    store = OutlineStore(request['store'], request['project_root'], request['id']); store.expect(request['revision'])
    manifest, _ = _manifest(store)
    tag = local_tag(SOURCE_ID, request['tag'])
    target = next((p for p in manifest['parts'] if p['tag'] == tag and p['role'] == 'statement'), None)
    if target is None:
        raise ValueError('This Kerodon citation is outside the retained page; open its canonical citation explicitly')
    from .outline_references import pinned_reference, reference_action
    reference = pinned_reference(store, store.source(), target['region'], target['span'])
    return reference_action(dict(method='outline_follow_reference', store=str(store.base), project_root=str(store.root), reference=reference))


def kerodon_action(request):
    return {'outline_kerodon_prepare': prepare, 'outline_kerodon_import': commit_import,
            'outline_kerodon_reference': retained_reference}[request['method']](request)
