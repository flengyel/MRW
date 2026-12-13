"""Recoverable reader-note handoff. Never creates, edits or deletes a vault file."""
from copy import deepcopy
from hashlib import sha256
from pathlib import Path
import base64
import json
import re
from urllib.parse import parse_qsl, urlencode, urlsplit, parse_qs, quote
from uuid import uuid4

from .local_files import read_bounded
from .outline_primitives import encoded, fields, identity, revision, text, note, now
from .outline_references import parse_reference, reference_action, matches_scope

MAX_NOTE = 4 * 1024 * 1024
EXCLUDED = {'.obsidian', '.trash', '.git', '.lake', 'node_modules', '.venv', '__pycache__'}


def obsidian_url(value):
    """Accept only opening a named existing note, never a writing/callback action."""
    text(value, 'Obsidian URL', 4096)
    if (not value.startswith('obsidian://open?') or re.search(r'[\s\x00-\x1f\x7f]', value)
            or re.search(r'%(?![0-9a-fA-F]{2})', value)):
        raise ValueError('Use Copy Obsidian URL for current file: obsidian://open?vault=…&file=…')
    parsed = urlsplit(value)
    pairs = parse_qsl(parsed.query, keep_blank_values=True, strict_parsing=True, errors='strict')
    params = dict(pairs)
    if (parsed.fragment or parsed.path or len(params) != len(pairs)
            or set(params) != {'vault', 'file'} or any(not v.strip() for v in params.values())
            or any(any(ord(c) < 32 or ord(c) == 127 for c in v) for v in params.values())):
        raise ValueError('Only Obsidian open with exactly one vault and file is supported; no write or callback parameters')
    file = params['file'].split('#', 1)[0]
    if any(c in params['vault'] for c in '/\\:#?') or any(c in params['file'] for c in '#?'):
        raise ValueError('Link a whole note using its vault name or ID; path-form vaults and heading/block selectors are unsupported')
    if (not file or file.startswith(('/', '\\')) or '\\' in file or ':' in file
            or any(p in ('', '.', '..') for p in file.split('/'))):
        raise ValueError('Obsidian file must name a note relative to its vault')
    return 'obsidian://open?' + urlencode(params, quote_via=quote)


def destination(value, *, read=False):
    fields(value, {'root', 'file', 'url', 'label'}, 'continuation destination')
    root, file = value['root'], value['file']
    text(root, 'notes root', 4096); text(file, 'note path', 4096)
    if (re.search(r'[\x00-\x1f\x7f]', root + file) or not Path(root).is_absolute() or str(Path(root)) != root or '\\' in root
            or not file or '\\' in file or ':' in file or Path(file).is_absolute()
            or any(p in ('', '.', '..') or p in EXCLUDED for p in file.split('/'))
            or Path(file).suffix.lower() not in ('.md', '.markdown')):
        raise ValueError('Choose a Markdown note inside the selected notes folder')
    text(value['label'], 'note label', 640)
    if not value['label'].strip() or len(value['label']) > 160:
        raise ValueError('Use a note label of at most 160 characters')
    if value['url'] is not None:
        url = obsidian_url(value['url'])
        if parse_qs(urlsplit(url).query)['file'][0] not in (file, file.removesuffix('.md')):
            raise ValueError('Obsidian address differs from the selected file')
    path = Path(root) / file
    if read:
        if Path(root).resolve(strict=True) != Path(root) or path.resolve(strict=True) != path:
            raise ValueError('Notes folder or file was redirected; select it again')
        raw = read_bounded(path, MAX_NOTE, 'continuation note')
        return raw, raw.decode('utf-8')
    return path


def find_annotation(store, annotation):
    identity(annotation)
    for region, items in [(None, store.state['annotations'])] + [(r['id'], r['annotations']) for r in store.state['regions']]:
        for item in items:
            if item['id'] == annotation:
                return region, item
    raise ValueError('The selected annotation was deleted; no continuation was attached')


def original_digest(item):
    return sha256(encoded(item)).hexdigest()


def return_link(value, reference):
    text(value, 'passage return link', 16384)
    parsed = urlsplit(value)
    params = parse_qs(parsed.query, strict_parsing=True)
    if (parsed.scheme not in ('vscode', 'vscode-insiders') or parsed.netloc != 'flengyel.mrw'
            or parsed.path != '/outline' or parsed.fragment or set(params) != {'v', 'target'}
            or params['v'] != ['1'] or len(params['target']) != 1):
        raise ValueError('Use the exact MRW passage return link')
    token = params['target'][0]
    try:
        target = json.loads(base64.urlsafe_b64decode(token + '=' * (-len(token) % 4)))
    except (ValueError, UnicodeError) as exc:
        raise ValueError('Invalid passage return link') from exc
    if not isinstance(target, dict) or target.get('reference') != reference:
        raise ValueError('Return link differs from the retained passage')


def validate_record(record, store):
    fields(record, {'annotation', 'original', 'outline_revision', 'reference', 'destination', 'policy',
                    'presentation', 'body', 'research', 'return_link', 'baseline', 'phase', 'association',
                    'destination_revision', 'validation', 'at'}, 'annotation continuation')
    identity(record['annotation']); note(record['original'])
    if record['annotation'] != record['original']['id']:
        raise ValueError('Continuation annotation identity differs')
    revision(record['outline_revision']); revision(record['baseline'])
    ref = parse_reference(record['reference'])
    if not matches_scope(store, ref['scope']) or ref['outline'] != store.id or ref['source'] != store.state['source']['revision']:
        raise ValueError('Continuation source target differs')
    destination(record['destination'])
    if record['policy'] not in ('markdown', 'zettel') or record['presentation'] not in ('verbatim', 'quote') or record['phase'] not in ('pending', 'complete', 'unlinked'):
        raise ValueError('Invalid continuation state')
    for key in ('body', 'research'):
        text(record[key], key, 32768)
        if not record[key]: raise ValueError('Empty continuation text')
    expected = body_text(record['original']['text'], record['presentation'])
    if record['body'] != expected: raise ValueError('Transferred annotation text differs')
    return_link(record['return_link'], record['reference'])
    if record['return_link'] not in record['research']: raise ValueError('Missing return link')
    identity(record['association'])
    if record['phase'] != 'pending' and record['destination_revision'] is None:
        raise ValueError('Completed continuation has no verified destination revision')
    if record['destination_revision'] is not None: revision(record['destination_revision'])
    if record['phase'] != 'pending' and record['policy'] == 'zettel' and record['validation'] is None:
        raise ValueError('Completed Zettel has no validation record')
    if record['validation'] is not None:
        fields(record['validation'], {'tool', 'revision', 'section'}, 'destination validation')
        text(record['validation']['tool'], 'validator path', 4096)
        revision(record['validation']['revision'])
        text(record['validation']['section'], 'manual section', 1024)
    text(record['at'], 'continuation time', 128)


def body_text(original, presentation):
    if not original.strip(): raise ValueError('An empty annotation has no text to continue')
    # The original is retained exactly; quotation is an explicitly selected wrapper.
    value = original if presentation == 'verbatim' else '> ' + original.replace('\n', '\n> ')
    return '\n\n' + value + '\n\n'


def change_continuation(store, value, request):
    """Mutate the in-memory association record; caller publishes it once."""
    fields(request, {'operation', 'annotation', 'outline_revision', 'data'} | ({'association'} if 'association' in request else set()), 'continuation operation')
    operation, data = request['operation'], request['data']
    store.expect(request['outline_revision'])
    region, original = find_annotation(store, request['annotation'])
    records = value.setdefault('continuations', [])
    matches = [r for r in records if r['annotation'] == original['id']]
    selected = request.get('association')
    if selected is not None:
        identity(selected)
        record = next((r for r in matches if r['association'] == selected), None)
        if record is None: raise ValueError('The selected annotation association is missing; refresh the reader')
    elif len(matches) == 1:
        record = matches[0]
    elif operation != 'prepare' and matches:
        raise ValueError('Choose which annotation association to manage')
    else:
        record = None
    if operation == 'prepare':
        fields(data, {'destination', 'policy', 'presentation', 'return_link', 'destination_revision'}, 'continuation preparation')
        raw, content = destination(data['destination'], read=True)
        if any(r['phase'] != 'unlinked' and r['destination']['root'] == data['destination']['root']
               and r['destination']['file'] == data['destination']['file'] for r in matches):
            raise ValueError('This annotation already has an association with this note; manage that association')
        if sha256(raw).hexdigest() != revision(data['destination_revision']): raise ValueError('Destination changed while preparing the transfer')
        reference = reference_action(dict(method='outline_reference', store=str(store.base), project_root=str(store.root), id=store.id, revision=store.revision, region=region))['reference']
        return_link(data['return_link'], reference)
        p = original['provenance']; b = store.state['source']['bibliography']
        attribution = f"{p['author'] or 'Unknown author'}; {p['origin']}; recorded {p['at']}"
        bibliography = ' · '.join(str(b[k]) for k in ('authors', 'title', 'locator', 'revision') if b[k]) or 'Retained source'
        research = ('\n\nSource reader annotation: ' + attribution + '.\n'
            + 'This attribution identifies the source annotation; the linked note may develop it independently.\n'
            + 'Source: ' + bibliography + '.\n'
            + f'Retained source SHA-256: `{store.state["source"]["revision"]}`.\n'
            + f'[Return to the exact retained passage]({data["return_link"]})\n\n')
        record = dict(annotation=original['id'], original=deepcopy(original), outline_revision=store.revision,
            reference=reference, destination=data['destination'], policy=data['policy'], presentation=data['presentation'],
            body=body_text(original['text'], data['presentation']), research=research, return_link=data['return_link'],
            baseline=sha256(content.replace('\r\n','\n').encode()).hexdigest(), phase='pending',
            association=str(uuid4()), destination_revision=None, validation=None, at=now())
        records.append(record)
    elif record is None:
        raise ValueError('No continuation is pending for this annotation')
    elif operation == 'cancel':
        if record['phase'] != 'pending': raise ValueError('Only a pending association can be cancelled')
        fields(data, set(), 'cancel continuation')
        records.remove(record)  # External text is deliberately untouched.
    elif operation == 'complete':
        fields(data, {'destination_revision', 'validation'}, 'continuation verification')
        if record['phase'] != 'pending': raise ValueError('This note is already continued; open its destination')
        reference_action(dict(method='outline_follow_reference',store=str(store.base),project_root=str(store.root),reference=record['reference']))
        raw, content = destination(record['destination'], read=True)
        if sha256(raw).hexdigest() != revision(data['destination_revision']): raise ValueError('Destination changed during verification; verify again')
        # The saved destination is an independent work. Its text may paraphrase
        # or combine sources; source snapshots and provenance remain in this record.
        if record['policy'] == 'zettel' and data['validation'] is None: raise ValueError('Validate the completed Zettel with its configured validator first')
        record.update(phase='complete', destination_revision=data['destination_revision'], validation=data['validation'])
        if record['destination']['url'] is not None:
            value['links'].append(dict(id=record['association'], reference=record['reference'], url=record['destination']['url'], label=record['destination']['label']))
    elif operation == 'relink':
        fields(data, {'destination', 'destination_revision'}, 'continuation relink')
        raw, _ = destination(data['destination'], read=True)
        if sha256(raw).hexdigest() != revision(data['destination_revision']): raise ValueError('Destination changed during relinking')
        if record['phase'] not in ('complete', 'unlinked'): raise ValueError('Finish or cancel the pending transfer before relinking')
        value['links'] = [i for i in value['links'] if i['id'] != record['association']]
        record['destination'] = data['destination']
        record['destination_revision'] = data['destination_revision']
        record['phase'] = 'complete'
        if data['destination']['url'] is not None:
            value['links'].append(dict(id=record['association'],reference=record['reference'],url=data['destination']['url'],label=data['destination']['label']))
    elif operation == 'unlink':
        fields(data, set(), 'unlink continuation')
        if record['phase'] != 'complete': raise ValueError('Cancel a pending transfer instead')
        value['links'] = [i for i in value['links'] if i['id'] != record['association']]
        # Keep the destination and source snapshot for explicit recovery. Neither
        # removing this association nor linking it owns the external file.
        record['phase'] = 'unlinked'
    else:
        raise ValueError('Unknown continuation operation')
    for item in records: validate_record(item, store)
    if len(records) > 256 or len(value['links']) > 64: raise ValueError('Too many note continuations or associations')
    return record
