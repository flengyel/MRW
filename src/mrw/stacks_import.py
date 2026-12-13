"""Explicit, bounded Stacks passage acquisition over the existing outline store.

GitHub's official repository ref pins every downloaded file to one commit.
Opening an imported outline, rendering, annotation and retained reference
following are entirely offline. No TeX, remote script or provider is executed.
"""
import base64
from datetime import datetime, timedelta
from hashlib import sha256
import http.client
from pathlib import Path
import re
from urllib.error import URLError
from urllib.request import build_opener, HTTPRedirectHandler, ProxyHandler, Request
from uuid import uuid4, uuid5, NAMESPACE_URL

from .artifact_context import reference_scopes
from .local_files import read_bounded
from .outline_primitives import BIBLIOGRAPHY, SCHEMA, directory, encoded, fields, identity, item_by_id, now, validate_state
from .outline_view import EnrichedOutlineStore as OutlineStore
from .private_persistence import persist_private_new
from .source import SourceDocument
from .source_api import source_span
from .source_spans import MAX_SOURCE, select_span, span_text
from .stacks_core import (
    ENVIRONMENT,
    ITEMS,
    LABEL,
    MANIFEST_SCHEMA,
    PACKET_LIMIT,
    PACKET_SCHEMA,
    PASSIVE_ENVS,
    PROOF_START,
    RAW,
    REF,
    REPOSITORY,
    _environments,
    _heading,
    _manifest,
    _result_extent,
    canonical_url,
    chapter_for,
    digest,
    enrich,
    extract,
    retained_math_macros,
    section_tag,
    tag_map,
)
from .stacks_tex import comment_mask, display_tokens, group, math_aliases, UnsupportedTex
from .workspace import strict_json


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, url):
        raise ValueError('Stacks acquisition redirect refused; no replacement endpoint was used')


def fetch(url, limit):
    """Fixed official endpoints, verified HTTPS, no credentials or redirects."""
    if url != REF and not re.fullmatch(
            re.escape(RAW) + r'[a-f0-9]{40}/(?:[a-z][a-z0-9-]{0,79}\.tex|tags/tags|COPYING)', url):
        raise ValueError('Unsupported Stacks acquisition endpoint')
    opener = build_opener(ProxyHandler({}), _NoRedirect())
    request = Request(url, headers={'User-Agent': 'MRW-Stacks-Importer/1', 'Accept-Encoding': 'identity'})
    try:
        with opener.open(request, timeout=15) as response:
            if response.status != 200 or response.headers.get('Content-Encoding', 'identity') != 'identity':
                raise ValueError('Unsupported Stacks download response')
            length = response.headers.get('Content-Length')
            if length and (not length.isdecimal() or int(length) > limit):
                raise ValueError('Stacks download exceeds its byte limit')
            raw = response.read(limit + 1)
    except (URLError, http.client.HTTPException, TimeoutError, OSError) as exc:
        detail = getattr(exc, 'reason', exc)
        raise ValueError('Stacks download failed; existing work is unchanged: ' + str(detail)) from exc
    if len(raw) > limit:
        raise ValueError('Stacks download exceeds its byte limit')
    return raw


def unpack(packet):
    fields(packet, {'schema', 'version', 'commit', 'tag', 'retrieved_at', 'files'}, 'Stacks acquisition')
    if packet['schema'] != PACKET_SCHEMA or type(packet['version']) is not int or packet['version'] != 1:
        raise ValueError('Unsupported Stacks acquisition version')
    if not isinstance(packet['commit'], str) or re.fullmatch(r'[a-f0-9]{40}', packet['commit']) is None:
        raise ValueError('Invalid pinned Stacks Git revision')
    if section_tag(packet['tag']) != packet['tag']:
        raise ValueError('Noncanonical Stacks tag')
    if not isinstance(packet['retrieved_at'], str) or len(packet['retrieved_at']) > 64:
        raise ValueError('Invalid Stacks retrieval time')
    try:
        if datetime.fromisoformat(packet['retrieved_at']).utcoffset() != timedelta(0):
            raise ValueError('Retrieval time must identify UTC')
    except ValueError as exc:
        raise ValueError('Invalid Stacks UTC retrieval time') from exc
    if not isinstance(packet['files'], dict) or len(packet['files']) != 4 or 'tags/tags' not in packet['files']:
        raise ValueError('Missing matching Stacks tag map')
    files = {}
    for name, value in packet['files'].items():
        if not isinstance(value, str) or len(value) > (PACKET_LIMIT * 4 // 3 + 8):
            raise ValueError('Stacks acquisition exceeds its byte limit')
        try:
            files[name] = base64.b64decode(value, validate=True)
        except (ValueError, TypeError) as exc:
            raise ValueError('Invalid Stacks exact-byte payload') from exc
    if sum(len(raw) for raw in files.values()) > PACKET_LIMIT:
        raise ValueError('Combined Stacks acquisition exceeds 2 MiB; no import committed')
    mapping, _ = tag_map(files['tags/tags'])
    chapter, _ = chapter_for(mapping, packet['tag'])
    filename = chapter + '.tex'
    if set(files) != {filename, 'tags/tags', 'COPYING', 'preamble.tex'}:
        raise ValueError('Source and metadata filenames do not match the pinned Stacks tag')
    for raw in files.values():
        if b'\0' in raw:
            raise ValueError('NUL is unsupported in a Stacks text source')
        raw.decode('utf-8')
    return files, filename


def preparation_directory(store):
    from .artifact_context import CURRENT
    access = CURRENT.get()
    runtime = access.manager.runtime if access is not None else store.base.parent / 'artifact-runtime'
    target = runtime / 'stacks-preparations'
    if target.resolve() != target:
        raise ValueError('Redirected Stacks preparation directory')
    directory(target)
    return target


def prepare(request, downloader=None):
    downloader = downloader or fetch
    tag = section_tag(request['input'])
    commit_reply = strict_json(downloader(REF, 128 * 1024))
    obj = commit_reply.get('object', {})
    commit = obj.get('sha')
    if obj.get('type') != 'commit' or not isinstance(commit, str) or not re.fullmatch(r'[a-f0-9]{40}', commit):
        raise ValueError('Official Stacks master ref did not identify a Git commit')
    data = {'tags/tags': downloader(RAW + commit + '/tags/tags', MAX_SOURCE)}
    mapping, _ = tag_map(data['tags/tags'])
    chapter, _ = chapter_for(mapping, tag)
    for name in [chapter + '.tex', 'COPYING', 'preamble.tex']:
        data[name] = downloader(RAW + commit + '/' + name, MAX_SOURCE)
    packet = dict(schema=PACKET_SCHEMA, version=1, commit=commit, tag=tag, retrieved_at=now(),
                  files={name: base64.b64encode(raw).decode('ascii') for name, raw in data.items()})
    files, filename = unpack(packet)
    source = SourceDocument.from_bytes('/' + filename, files[filename])
    section = extract(source, files['tags/tags'], tag)
    store = OutlineStore(request['store'], request['project_root'])
    ticket = str(uuid4())
    persist_private_new(preparation_directory(store) / (ticket + '.json'),
                        encoded(dict(scope=reference_scopes(store)[0], project=str(store.root), packet_hash=digest(encoded(packet)))))
    return dict(ticket=ticket, packet=packet, section=section,
                source_revision=source.revision, files={name: digest(raw) for name, raw in files.items()})


def commit_import(request):
    store = OutlineStore(request['store'], request['project_root'])
    ticket = identity(request['ticket'])
    packet = request['packet']
    saved = strict_json(read_bounded(preparation_directory(store) / (ticket + '.json'), 4096, 'Stacks preparation'))
    if saved != dict(scope=reference_scopes(store)[0], project=str(store.root), packet_hash=digest(encoded(packet))):
        raise ValueError('Stacks preparation changed or belongs to another workspace; import again explicitly')
    files, filename = unpack(packet)
    source = SourceDocument.from_bytes('/' + filename, files[filename])
    section = extract(source, files['tags/tags'], packet['tag'])
    store.id = str(uuid5(NAMESPACE_URL, str(store.root) + '\0' + canonical_url(packet['tag']) + '@' + packet['commit']))
    store.directory = store.base / store.id
    if store.directory.resolve() != store.directory:
        raise ValueError('Redirected Stacks import directory; no source was published')
    if (store.directory / 'outline.json').exists():
        existing = OutlineStore(str(store.base), str(store.root), store.id)
        existing.require_active()
        manifest, _ = _manifest(existing)
        if (manifest['commit'] != packet['commit'] or manifest['tag'] != packet['tag']
                or manifest['files'] != {name: dict(sha256=digest(raw), artifact=manifest['files'][name]['artifact'])
                                         for name, raw in files.items()}):
            raise ValueError('Existing Stacks import differs; no annotations or records were replaced')
        result = existing.view()
        result['reused'] = True
        return result
    artifacts = []
    def artifact(name, raw):
        key = str(uuid5(NAMESPACE_URL, store.id + ':' + name))
        artifacts.append(dict(id=key, path=str(store.blob(digest(raw))), revision=digest(raw),
                              kind='supporting_artifact', label=name, region=None, selector=None,
                              captured_at=packet['retrieved_at']))
        return key
    file_records = {}
    for name, raw in files.items():
        file_records[name] = dict(sha256=digest(raw), artifact=None if name == filename else artifact(name, raw))
    parts, regions = [], []
    for index, part in enumerate(section['parts']):
        key = str(uuid5(NAMESPACE_URL, store.id + ':part:' + str(index)))
        parts.append(dict(**part, region=key))
        regions.append(dict(id=key, title=part['title'],
            level='orientation' if part['role'] == 'context' else 'concepts_results' if part['role'] == 'statement' else 'argument',
            span=part['span'], statement=None, collapsed=False, annotations=[]))
    manifest = dict(schema=MANIFEST_SCHEMA, version=1, commit=packet['commit'],
                    retrieved_at=packet['retrieved_at'], source_file=filename,
                    source_revision=source.revision, files=file_records,
                    **{k: v for k, v in section.items() if k not in ('parts', 'references', 'span')},
                    parts=parts)
    manifest_raw = encoded(manifest)
    acquisition = dict(kind='stacks-section', artifact=artifact('Stacks import provenance', manifest_raw))
    bibliography = {key: None for key in BIBLIOGRAPHY}
    bibliography.update(title=section['title'], authors='The Stacks Project Authors',
                        revision='Git ' + packet['commit'],
                        locator=section['chapter'] + ' · section ' + str(section['section_number']) + ' · ' + section['tag'],
                        reference=canonical_url(section['tag']))
    state = dict(schema=SCHEMA, version=2, id=store.id, project_root=str(store.root), created_at=now(),
        source=dict(path=str(store.blob(source.revision, source=True)), revision=source.revision,
                    authorship='unknown', bibliography=bibliography),
        regions=regions, contexts=[], annotations=[], artifacts=artifacts, acquisition=acquisition)
    validate_state(state, store.root, store.id)
    if len(encoded(state)) > 512 * 1024:
        raise ValueError('Stacks outline exceeds the existing state limit')
    for part in parts:
        span_text(source, part['span'])
    allowed = {store.blob(source.revision, source=True).name, 'outline.json',
               *('artifact-' + a['revision'] + '.bin' for a in artifacts)}
    if store.directory.exists() and any(p.name not in allowed for p in store.directory.iterdir()):
        raise ValueError('Existing import directory contains unrelated material; nothing was replaced')
    try:
        directory(store.directory)
        store.retain(files[filename], source=True)
        for name, raw in files.items():
            if name != filename:
                store.retain(raw)
        store.retain(manifest_raw)
        # This final atomic mutable publication alone exposes the complete outline.
        # All retained dependencies and all structural ranges exist beforehand.
        result = store.publish(state)
    except (OSError, ValueError) as exc:
        return {'blocked': True, 'write_error': str(exc)}
    result['reused'] = False
    return result


def retained_reference(request):
    store = OutlineStore(request['store'], request['project_root'], request['id'])
    store.expect(request['revision'])
    if store.state.get('acquisition', {}).get('kind') != 'stacks-section':
        raise ValueError('This outline is not an imported Stacks section')
    manifest, _ = _manifest(store)
    target = next((p for p in manifest['parts'] if p['tag'] == section_tag(request['tag']) and p['role'] == 'statement'), None)
    if target is None:
        raise ValueError('This reference is outside the retained section; use its canonical Stacks citation explicitly')
    from .outline_references import pinned_reference, reference_action
    reference = pinned_reference(store, store.source(), target['region'], target['span'])
    return reference_action(dict(method='outline_follow_reference', store=str(store.base),
                                 project_root=str(store.root), reference=reference))


def stacks_action(request):
    method = request['method']
    if method == 'outline_stacks_prepare':
        return prepare(request)
    if method == 'outline_stacks_import':
        return commit_import(request)
    if method == 'outline_stacks_reference':
        return retained_reference(request)
    raise ValueError('Unknown Stacks source action')
