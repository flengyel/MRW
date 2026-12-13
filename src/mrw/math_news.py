"""Read bounded RSS 2.0 and Atom feeds chosen by the reader."""
from hashlib import sha256
import re
from urllib.parse import urljoin, urlsplit, urlunsplit
from xml.etree import ElementTree as ET

from .reading_catalog import ReadingCatalog, digest
from .outline_primitives import fields, revision, text
from .source_plugins import Acquisition

LIMIT = 1024 * 1024
MAX_FEEDS = 16
MAX_ITEMS = 150
ATOM = '{http://www.w3.org/2005/Atom}'
BASE = '{http://www.w3.org/XML/1998/namespace}base'
EVENTS = ('{http://purl.org/rss/1.0/modules/event/}startdate', '{http://www.w3.org/2002/12/cal/ical#}dtstart',
          '{https://schema.org/}startDate', '{http://schema.org/}startDate')


def _url(value, *, feed=False):
    value = text(value, 'feed address' if feed else 'article link', 2048)
    if any(ord(char) < 33 or ord(char) == 127 for char in value) or '\\' in value:
        raise ValueError('Choose a plain HTTP(S) address without spaces or control characters')
    url = urlsplit(value)
    if (url.scheme not in (('https',) if feed else ('http', 'https')) or not url.hostname
            or url.username is not None or url.password is not None or (feed and url.fragment)):
        raise ValueError('Choose an HTTPS feed address without credentials or a fragment' if feed else 'Invalid article link')
    url.port  # Validate a supplied port.
    return urlunsplit((url.scheme, url.netloc.lower(), url.path or '/', url.query, url.fragment))


def _value(element, name, limit=512):
    node = element.find(name)
    if node is None:
        return None
    value = ' '.join(''.join(node.itertext()).split())
    # Untrusted titles and timestamps are documentary text, not markup.
    value = ''.join(char for char in value if char.isprintable())
    return value.encode()[:limit].decode('utf-8', errors='ignore') or None


def _link(element, base, atom):
    base = urljoin(base, element.attrib.get(BASE, ''))
    if atom:
        link = next((item for item in element.findall(ATOM + 'link') if item.get('rel', 'alternate') == 'alternate'), None)
        raw = link.get('href') if link is not None else None
        if link is not None:
            base = urljoin(base, link.get(BASE, ''))
    else:
        link = element.find('link')
        raw = link.text.strip() if link is not None and link.text else None
        if link is not None:
            base = urljoin(base, link.get(BASE, ''))
    try:
        return _url(urljoin(base, raw)) if raw else None
    except ValueError:
        return None


def parse_feed(raw, url):
    if not isinstance(raw, bytes) or not 0 < len(raw) <= LIMIT:
        raise ValueError('Feed exceeds the 1 MiB refresh limit or is empty')
    xml = raw.decode('utf-8-sig')
    if '\0' in xml or re.search(r'<!\s*(?:DOCTYPE|ENTITY)\b', xml, re.IGNORECASE):
        raise ValueError('Feeds require UTF-8 XML without a DTD')
    try:
        root = ET.fromstring(xml)
    except ET.ParseError as error:
        raise ValueError('Cannot read feed XML: ' + str(error)) from error
    atom = root.tag == ATOM + 'feed'
    channel = root if atom else root.find('channel') if root.tag == 'rss' else None
    if channel is None:
        raise ValueError('Choose an RSS 2.0 or Atom feed')
    base = urljoin(url, root.get(BASE, ''))
    if channel is not root:
        base = urljoin(base, channel.get(BASE, ''))
    prefix = ATOM if atom else ''
    title = _value(channel, prefix + 'title') or urlsplit(url).hostname
    entries = {}
    for entry in channel.findall(ATOM + 'entry' if atom else 'item'):
        heading = _value(entry, prefix + 'title')
        link = _link(entry, base, atom)
        if not heading or not link:
            continue
        node = entry.find(ATOM + 'id' if atom else 'guid')
        entry_id = ''.join(node.itertext()).strip() if node is not None else None
        if entry_id and (len(entry_id.encode()) > 2048 or not entry_id.isprintable()):
            continue
        entry_id = entry_id or None
        key = digest(['id', entry_id] if entry_id is not None else ['link', link])
        if len(entries) >= MAX_ITEMS and key not in entries:
            continue
        event = next((value for field in EVENTS if (value := _value(entry, field, 160))), None)
        entries[key] = dict(title=heading, link=link, entry_id=entry_id,
                            published=_value(entry, ATOM + 'published' if atom else 'pubDate', 160),
                            updated=_value(entry, ATOM + 'updated', 160) if atom else None, event=event)
    return dict(title=title, revision=sha256(raw).hexdigest(), entries=entries)


def validate_feeds(rows):
    if not isinstance(rows, dict) or len(rows) > MAX_FEEDS:
        raise ValueError('At most 16 feeds per workspace')
    for key, feed in rows.items():
        fields(feed, {'url', 'title', 'revision', 'entries'}, 'registered feed')
        if key != digest(_url(feed['url'], feed=True)):
            raise ValueError('Feed identity differs')
        text(feed['title'], 'feed title', 512)
        if feed['revision'] is not None:
            revision(feed['revision'])
        entries = feed['entries']
        if not isinstance(entries, dict) or len(entries) > MAX_ITEMS or (entries and feed['revision'] is None):
            raise ValueError('Invalid retained feed entries')
        for ident, row in entries.items():
            fields(row, {'title', 'link', 'entry_id', 'published', 'updated', 'event'}, 'feed item')
            text(row['title'], 'item title', 512)
            link = _url(row['link'])
            entry_id = text(row['entry_id'], 'entry ID', 2048, optional=True)
            if link != row['link'] or ident != digest(['id', entry_id] if entry_id is not None else ['link', link]):
                raise ValueError('Feed entry identity differs')
            for date in ('published', 'updated', 'event'):
                text(row[date], date + ' date', 160, optional=True)


def fetch_feed(request, downloader=None):
    url = _url(request['url'], feed=True)
    origin = 'https://' + urlsplit(url).netloc
    acquired = Acquisition({'origins': [origin]}, downloader)
    return {'xml': acquired.fetch('feed.xml', url, LIMIT).decode('utf-8')}


def feed_action(request):
    owner = ReadingCatalog(request['store'], request['project_root'], 'feeds', validate_feeds)
    method = request['method']
    if method == 'feed_list':
        return {'feeds': [dict(id=key, title=feed['title'], url=feed['url'], revision=feed['revision'],
                               count=len(feed['entries'])) for key, feed in owner.rows.items()]}
    if method == 'feed_add':
        url = _url(request['url'], feed=True)
        ident = digest(url)
        owner.rows.setdefault(ident, dict(url=url, title=urlsplit(url).hostname[:512], revision=None, entries={}))
        owner.save()
        return {'id': ident}
    ident = revision(request['id'])
    feed = owner.rows.get(ident)
    if feed is None:
        raise ValueError('Choose a registered feed')
    if method == 'feed_remove':
        del owner.rows[ident]
        owner.save()
        return {'removed': True}
    if method == 'feed_replace':
        if request['previous'] != feed['revision']:
            raise ValueError('This feed was refreshed elsewhere. Refresh it again.')
        updated = parse_feed(text(request['xml'], 'feed XML', LIMIT).encode(), feed['url'])
        feed.update(updated)
        owner.save()
        return {'count': len(feed['entries'])}
    if method == 'feed_items':
        return dict(title=feed['title'], entries=list(feed['entries'].values()), revision=feed['revision'])
    raise ValueError('Unknown feed reader action')
