"""Index explicitly selected books and sample their versioned statements."""
from hashlib import sha256
from pathlib import Path
from secrets import randbelow
import os
import stat

from .outline_references import matches_scope, parse_reference
from .reading_captures import MAX_PASSAGES, capture_text, retain_passages
from .reading_catalog import ReadingCatalog, digest
from .source import SourceDocument
from .outline_primitives import fields, local_path, revision, text
from .outline_view import EnrichedOutlineStore as OutlineStore
from .source_spans import select_span, span_text

ENTRY_LIMIT = 4096
ENTRY_BYTES = 32768
KINDS = {'definition', 'theorem'}
PDF_LIMIT = 256 * 1024 * 1024


def _kind(value):
    if not isinstance(value, str) or value not in KINDS:
        raise ValueError('Choose definitions or theorems')
    return value


def _label(value, name, limit=384):
    value = text(value, name, limit)
    if not value.strip():
        raise ValueError('Enter a ' + name)
    return value


def validate_books(rows):
    if not isinstance(rows, dict) or len(rows) > 128:
        raise ValueError('At most 128 indexed work revisions per project')
    count = 0
    for key, book in rows.items():
        revision(key)
        fields(book, {'path', 'title', 'edition', 'revision', 'entries'}, 'indexed work')
        local_path(book['path'])
        _label(book['title'], 'work title')
        text(book['edition'], 'edition', 384)
        revision(book['revision'])
        if key != _book_id(book) or not isinstance(book['entries'], dict):
            raise ValueError('Indexed work identity differs')
        count += len(book['entries'])
        if count > ENTRY_LIMIT:
            raise ValueError('At most 4,096 entries per project')
        for ident, entry in book['entries'].items():
            revision(ident)
            fields(entry, {'kind', 'label', 'reference', 'page'}, 'book entry')
            _kind(entry['kind'])
            _label(entry['label'], 'entry title', 768)
            if not parse_reference(entry['reference'])['span']:
                raise ValueError('An indexed entry requires a pinned passage')
            if entry['page'] is not None:
                _label(entry['page'], 'page', 128)


def _book_id(book):
    return digest([book['path'], book['edition'], book['revision']])


def _work(path, title, edition, original):
    return dict(path=str(path), title=_label(title, 'work title'), edition=text(edition, 'edition', 384),
                revision=revision(original), entries={})


def _summary(book_id, book):
    counts = {kind: 0 for kind in sorted(KINDS)}
    for entry in book['entries'].values():
        counts[entry['kind']] += 1
    return dict(id=book_id, counts=counts, **{key: value for key, value in book.items() if key != 'entries'})


def _absolute(point, selection):
    if selection is None:
        return point
    a, b = selection['start']
    return [point[0] + a, point[1] + (b if point[0] == 0 else 0)]


def _entry(owner, entry):
    ref = parse_reference(entry['reference'])
    store = owner.outline_store()
    if not matches_scope(store, ref['scope']):
        raise ValueError('This book entry belongs to a different private source scope')
    store = OutlineStore(str(store.base), str(store.root), ref['outline'])
    source = store.source()
    return span_text(source, ref['span'], ENTRY_BYTES), store.state.get('capture')


def _item(owner, book_id, ident):
    book = owner.rows.get(revision(book_id))
    if book is None or (entry := book['entries'].get(revision(ident))) is None:
        raise ValueError('Choose an available book entry')
    statement, capture = _entry(owner, entry)
    span = parse_reference(entry['reference'])['span']
    first, last = span['start_line'], span['end_line']
    if capture and capture['kind'] == 'excerpt':
        first += capture['span']['start_line'] - 1
        last += capture['span']['start_line'] - 1
    locator = 'Page ' + entry['page'] if entry['page'] is not None else f'Lines {first}–{last}'
    return dict(book=_summary(book_id, book), id=ident, entry_revision=digest(entry), locator=locator,
                statement=statement, origin='transcription' if entry['page'] is not None else 'extracted', **entry)


def _index(owner, request):
    source, capture = capture_text(request['path'], request['source_revision'], request['selection'])
    work = _work(source.path, request['title'], request['edition'], request['source_revision'])
    book_id = _book_id(work)
    book = owner.rows.setdefault(book_id, work)
    rows = request['entries']
    if not isinstance(rows, list) or not 1 <= len(rows) <= 1024:
        raise ValueError('Choose a chapter with 1–1,024 named definitions or theorems')
    pending = {}
    for row in rows:
        fields(row, {'kind', 'title', 'start', 'end'}, 'extracted entry')
        span = select_span(source, row['start'], row['end'])
        span_text(source, span, ENTRY_BYTES)
        kind = _kind(row['kind'])
        label = _label(row['title'], 'entry title', 768)
        ident = digest([_absolute(row['start'], request['selection']), _absolute(row['end'], request['selection'])])
        if ident not in book['entries']:
            pending[ident] = (kind, label, {key: row[key] for key in ('title', 'start', 'end')})
    count = sum(len(row['entries']) for row in owner.rows.values())
    if count + len(pending) > ENTRY_LIMIT or len(owner.rows) > 128:
        raise ValueError('The book index has reached its 4,096-entry or 128-revision limit')
    ids = list(pending)
    for start in range(0, len(ids), MAX_PASSAGES):
        batch = ids[start:start + MAX_PASSAGES]
        refs = retain_passages(owner.outline_store(), source, capture, book['title'],
                               [pending[ident][2] for ident in batch], edition=book['edition'] or None)
        for ident, ref in zip(batch, refs, strict=True):
            kind, label, _ = pending[ident]
            book['entries'][ident] = dict(kind=kind, label=label, reference=ref, page=None)
    owner.save()
    return dict(book=_summary(book_id, book), added=len(pending))


def pdf_revision(value):
    file = local_path(value)
    if file.suffix.lower() != '.pdf' or file.resolve(strict=True) != file:
        raise ValueError('Choose a regular PDF file on the workspace host')
    fd = os.open(file, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(fd, 'rb') as stream:
        first = os.fstat(stream.fileno())
        if not stat.S_ISREG(first.st_mode) or first.st_size > PDF_LIMIT:
            raise ValueError('Choose a PDF of at most 256 MiB')
        if not stream.read(8).startswith(b'%PDF-'):
            raise ValueError('The selected file does not begin with a PDF header')
        stream.seek(0)
        checksum = sha256()
        size = 0
        while block := stream.read(1024 * 1024):
            size += len(block)
            if size > PDF_LIMIT:
                raise ValueError('The PDF grew while hashing')
            checksum.update(block)
        last = os.fstat(stream.fileno())
        current = file.stat(follow_symlinks=False)
        identity = (first.st_dev, first.st_ino, first.st_size, first.st_mtime_ns, first.st_ctime_ns)
        if size != first.st_size or any(identity != (s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns)
                                       for s in (last, current)):
            raise ValueError('The PDF changed while hashing. Choose its saved edition again.')
        return file, checksum.hexdigest()


def _pdf(owner, request):
    file, original = pdf_revision(request['path'])
    work = _work(file, request['title'], _label(request['edition'], 'edition'), original)
    book_id = _book_id(work)
    book = owner.rows.setdefault(book_id, work)
    statement = _label(request['statement'], 'reader transcription', ENTRY_BYTES)
    page = _label(request['page'], 'page', 128)
    label = _label(request['label'], 'entry title', 768)
    kind = _kind(request['kind'])
    ident = digest([page, statement])
    if ident in book['entries']:
        return dict(book=_summary(book_id, book), added=0)
    if len(owner.rows) > 128 or sum(len(row['entries']) for row in owner.rows.values()) >= ENTRY_LIMIT:
        raise ValueError('The book index has reached its 4,096-entry or 128-revision limit')
    source = SourceDocument.from_bytes(file, statement.encode())
    lines = statement.replace('\r\n', '\n').replace('\r', '\n').split('\n')
    end = [len(lines) - 1, len(lines[-1].encode('utf-16-le')) // 2]
    capture = dict(kind='transcription', original=original, span=None)
    ref, = retain_passages(owner.outline_store(), source, capture, book['title'],
                          [dict(title=label, start=[0, 0], end=end)], edition=book['edition'], locator='Page ' + page)
    book['entries'][ident] = dict(kind=kind, label=label, reference=ref, page=page)
    owner.save()
    return dict(book=_summary(book_id, book), added=1)


def _correct(owner, request):
    book_id, ident = request['book'], request['id']
    current = _item(owner, book_id, ident)
    if request['entry_revision'] != current['entry_revision']:
        raise ValueError('The entry changed. Reopen it before correcting it.')
    book = owner.rows[book_id]
    entry = book['entries'][ident]
    kind = _kind(request['kind'])
    boundary = request['boundary']
    if boundary is not None:
        if entry['page'] is not None:
            raise ValueError('Add a new transcription to capture a different PDF passage')
        fields(boundary, {'path', 'selection', 'start', 'end'}, 'corrected passage')
        source, capture = capture_text(boundary['path'], book['revision'], boundary['selection'])
        if str(source.path) != book['path']:
            raise ValueError('Select a boundary in the original book revision')
        span_text(source, select_span(source, boundary['start'], boundary['end']), ENTRY_BYTES)
        entry['reference'], = retain_passages(owner.outline_store(), source, capture, book['title'],
                                               [dict(title=entry['label'], start=boundary['start'], end=boundary['end'])],
                                               edition=book['edition'] or None)
    entry['kind'] = kind
    owner.save()
    return _item(owner, book_id, ident)


def book_action(request, draw=randbelow):
    owner = ReadingCatalog(request['store'], request['project_root'], 'books', validate_books)
    method = request['method']
    if method == 'book_index':
        return _index(owner, request)
    if method == 'book_pdf_add':
        return _pdf(owner, request)
    if method == 'book_correct':
        return _correct(owner, request)
    if method == 'book_list':
        return {'books': [_summary(key, book) for key, book in owner.rows.items()]}
    if method == 'book_entries':
        book = owner.rows.get(revision(request['book']))
        if book is None:
            raise ValueError('Choose an indexed work revision')
        return {'entries': [dict(id=key, label=entry['label'], kind=entry['kind'], page=entry['page'])
                            for key, entry in book['entries'].items()]}
    if method == 'book_draw':
        books = request['books']
        if not isinstance(books, list) or not books or len(books) > 128:
            raise ValueError('Choose at least one indexed work')
        kind = None if request['kind'] == 'both' else _kind(request['kind'])
        selected = {revision(key) for key in books}
        if not selected <= owner.rows.keys():
            raise ValueError('An indexed revision is unavailable')
        eligible = [(key, ident) for key in sorted(selected) for ident, entry in owner.rows[key]['entries'].items()
                    if kind is None or entry['kind'] == kind]
        if not eligible:
            return {'eligible': 0, 'item': None}
        return dict(eligible=len(eligible), item=_item(owner, *eligible[draw(len(eligible))]))
    item = _item(owner, request['book'], request['id'])
    if method == 'book_open_pdf':
        if item['page'] is None:
            raise ValueError('This entry comes from a text document')
        path, current = pdf_revision(item['book']['path'])
        if current != item['book']['revision']:
            raise ValueError('The PDF differs from the recorded edition. The retained transcription is still available.')
        return dict(path=str(path), locator=item['locator'])
    if method == 'book_entry':
        return item
    raise ValueError('Unknown book sampler action')
