"""Clowder's tagged HTML pages, mapped to the shared retained-source reader."""
from hashlib import sha256
import re
from urllib.parse import urljoin, urlsplit

from .kerodon_import import Page, compact_paragraphs, plain
from .source_api import source_span
from .source_plugins import CLOWDER_ALIAS, CLOWDER_ORIGIN, page_url, resource_limit
from .source_rendering import safe_tree, validate_xml
from .stacks_tex import display_tokens, find_unescaped


LICENSE = ('https://raw.githubusercontent.com/The-Clowder-Project/'
           'the-clowder-project/main/LICENCE.md')
TAG = re.compile(r'[A-Z0-9]{4}')
TAG_PATH = re.compile(r'/tag/([A-Z0-9]{4})\.html')
TITLE = re.compile(r'(.+?) \(([A-Z0-9]{4})\)(?:: (.+?))? — The Clowder Project')
DIAGRAM_PATH = re.compile(r'/static/(?:tikzcd-images/tikzcd|webcompile-images/webcompile)-[0-9]{1,12}\.svg')
SECTION = re.compile(r'tex-(?:part|chapter|section|subsection|subsubsection|paragraph)')
ENV = re.compile(r'env-[a-z][a-z-]*')
IGNORED = {'script', 'style', 'template', 'noscript', 'head'}


def elements(node):
    return (child for child in node['children'] if isinstance(child, dict))


def words(node):
    return ' '.join(plain(node).split())


def classes(node):
    return node['attrs'].get('class', '').split()


def complete(node):
    return node['end'] is not None and node['end'] > node['start']


def read_page(text, tag):
    page = Page(text.removeprefix('\ufeff'), coalesce_text=True)
    titles = [words(node) for node in page.nodes if node['name'] == 'title']
    title = TITLE.fullmatch(titles[0]) if len(titles) == 1 else None
    if title is None or title[2] != tag:
        raise ValueError('The Clowder page does not identify the requested tag')
    mains = [node for node in page.nodes
             if node['name'] == 'section' and node['attrs'].get('id') == 'main']
    if len(mains) != 1 or not complete(mains[0]):
        raise ValueError('The Clowder page has no unique complete mathematical body')
    bodies = [node for node in elements(mains[0]) if node['attrs'].get('id') == 'tag']
    if len(bodies) != 1 or not complete(bodies[0]) or bodies[0]['end'] > mains[0]['end']:
        raise ValueError('The Clowder tag body is missing or incomplete')
    return page, bodies[0], title[3] or title[1]


def source_url(base, href):
    if not href:
        return None
    if href.startswith('#'):
        return href
    try:
        url = urljoin(base, href)
        parsed = urlsplit(url)
    except ValueError:
        return None
    if parsed.scheme in ('http', 'https') and parsed.hostname and not parsed.username and not parsed.password:
        return url
    return None


def diagram_path(base, node):
    url = source_url(base, node['attrs'].get('src'))
    for origin in (CLOWDER_ORIGIN, CLOWDER_ALIAS):
        if url and url.startswith(origin + '/'):
            path = url[len(origin):]
            if DIAGRAM_PATH.fullmatch(path):
                return path
    return None


def acquire(item, host, spec):
    url = page_url(spec, item['itemId'])
    html = host.fetch('page.html', url)
    page, body, _ = read_page(html.decode('utf-8'), item['itemId'])
    host.fetch('LICENCE.md', LICENSE, 64 * 1024)
    diagrams = {}
    for node in page.nodes:
        if node['name'] == 'img' and body['start'] < node['start'] < body['end']:
            path = diagram_path(url, node)
            if path:
                diagrams[path] = None
    max_diagrams = resource_limit(spec) - len(host.resources)
    for path in list(diagrams)[:max_diagrams]:
        try:
            host.fetch(path[1:], CLOWDER_ORIGIN + path, 256 * 1024)
        except (OSError, ValueError):
            break  # The saved reader marks missing resources where they occur.
    captured = '\n'.join(name + ':' + sha256(resource['bytes']).hexdigest()
                         for name, resource in sorted(host.resources.items()))
    return dict(primary='page.html', revision=dict(kind='dated-snapshot', label=None, verified=False),
                canonicalUrl=url, identityKey=url + '@' + sha256(captured.encode()).hexdigest())


def _iter_math_spans(text):
    at = 0
    n = len(text)
    while at < n:
        if text[at] == '\\':
            if at + 1 < n and text[at + 1] in '([':
                closer = r'\)' if text[at + 1] == '(' else r'\]'
                end = find_unescaped(text, closer, at + 2)
                if end > at + 2:
                    yield at, end + 2
                    at = end + 2
                    continue
            at += 2
            continue
        if text[at] == '$':
            if at + 1 < n and text[at + 1] == '$':
                end = find_unescaped(text, '$$', at + 2)
                if end > at + 2:
                    yield at, end + 2
                    at = end + 2
                    continue
                at += 2
                continue
            end = find_unescaped(text, '$', at + 1)
            if end > at + 1 and '\n' not in text[at + 1:end]:
                yield at, end + 1
                at = end + 1
                continue
        at += 1


def math_tokens(text, warnings):
    offset = 0
    for start, end in _iter_math_spans(text):
        if offset < start:
            yield dict(kind='text', text=text[offset:start])
        tokens, warning = display_tokens(text[start:end], {})
        if warning:
            warnings.add(warning)
        yield from tokens
        offset = end
    if offset < len(text):
        yield dict(kind='text', text=text[offset:])


def render_svg(node, prefix):
    attributes = dict(node['attrs'])
    attributes.setdefault('fill', 'currentColor')
    svg = safe_tree(dict(node, attrs=attributes), 'svg', prefix=prefix)
    validate_xml(svg, 'svg')
    return dict(kind='svg', text=svg)


def published_diagram(node, url, resources, prefix, warnings):
    path = diagram_path(url, node)
    raw = resources.get(path[1:]) if path else None
    if raw is not None:
        try:
            svg = Page(raw.decode('utf-8'), coalesce_text=True)
            roots = list(elements(svg.root))
            if len(roots) != 1 or roots[0]['name'] != 'svg' or not complete(roots[0]):
                raise ValueError('Incomplete published SVG')
            return [render_svg(roots[0], prefix)]
        except ValueError:
            warnings.add('A published SVG could not be displayed')
    else:
        warnings.add('Some media is available on the original page')
    fallback = [dict(kind='raw', text='[Diagram unavailable in the saved reader]')]
    if path:
        fallback.append(dict(kind='link', url=CLOWDER_ORIGIN + path, label='Open published diagram'))
    return fallback


def projection(node, url, targets, resources, revision, warnings):
    if isinstance(node, str):
        return list(math_tokens(node, warnings))
    name, attrs = node['name'], node['attrs']
    if name in IGNORED:
        return []
    if name == 'span' and 'qed' in classes(node):
        return [dict(kind='text', text=' □')]
    if name == 'a':
        link = source_url(url, attrs.get('href'))
        label = words(node)
        if link and label:
            parsed = urlsplit(link)
            origin = parsed.scheme + '://' + parsed.netloc
            if origin in (CLOWDER_ORIGIN, CLOWDER_ALIAS) and not parsed.query and not parsed.fragment:
                item = TAG_PATH.fullmatch(parsed.path)
            else:
                item = None
            if item:
                tag = item[1]
                if attrs.get('data-tag', tag) != tag:
                    raise ValueError('A Clowder citation tag differs from its target')
                return [dict(kind='reference', tag=tag, label=label, retained=tag in targets)]
            return [dict(kind='link', url=link, label=label)]
    if name in ('img', 'svg', 'math'):
        prefix = 'mrw-' + sha256(f'{revision}:{node["start"]}'.encode()).hexdigest()[:20] + '-'
        if name == 'img':
            return published_diagram(node, url, resources, prefix, warnings)
        try:
            if name == 'svg':
                return [render_svg(node, prefix)]
            mathml = safe_tree(node, 'mathml', prefix=prefix)
            validate_xml(mathml, 'mathml')
            return [dict(kind='mathml', text=mathml)]
        except ValueError:
            warnings.add('Some embedded mathematics or diagrams could not be displayed')
            return [dict(kind='raw', text='[Embedded display unavailable in the saved reader]')]
    if name in ('iframe', 'object', 'canvas', 'video', 'audio', 'embed'):
        warnings.add('Some media is available on the original page')
        return [dict(kind='raw', text='[Media unavailable in the saved reader]')]

    def child_tokens(child):
        return projection(child, url, targets, resources, revision, warnings)

    anchor = [dict(kind='anchor', name=attrs['id'])] if 0 < len(attrs.get('id', '')) <= 512 else []
    # Clowder's numbered lists supply linked item numbers in their own markup.
    if name in ('ul', 'ol') and 'main-list' not in classes(node):
        items = [child_tokens(child) for child in elements(node) if child['name'] == 'li']
        return anchor + [dict(kind='list', ordered=name == 'ol', items=items)]
    children = [token for child in node['children'] for token in child_tokens(child)]
    inline = {'em': 'em', 'i': 'em', 'strong': 'strong', 'b': 'strong', 'code': 'code'}
    if name in inline:
        return anchor + [dict(kind=inline[name], children=children)]
    if name in ('div', 'article', 'ul', 'ol', 'li', 'p', 'br', 'blockquote') or re.fullmatch(r'h[1-6]', name):
        children.append(dict(kind='paragraph'))
    return anchor + children


def entries(page, body, tag, title):
    children = list(elements(body))
    headings = [node for node in children if any(SECTION.fullmatch(c) for c in classes(node))]
    if len(headings) > 1 or any(not complete(node) for node in headings):
        raise ValueError('The Clowder section has an ambiguous or incomplete heading')
    if any(isinstance(child, str) and child.strip() for child in body['children']):
        raise ValueError('The Clowder page has text outside its tagged passage structure')
    if not headings:
        focused = [node for node in page.nodes if node['attrs'].get('id') == tag
                   and body['start'] < node['start'] < body['end']]
        if len(focused) != 1 or not complete(focused[0]) or focused[0]['end'] > body['end']:
            raise ValueError('The requested Clowder result or item is missing or ambiguous')
        if focused[0]['name'] == 'li':
            return [(focused[0], tag, 'statement', title, focused[0]['start'])]
        if focused[0]['name'] != 'article' or focused[0] not in children:
            raise ValueError('Choose a Clowder section, result or numbered item tag')

    result = []
    statement = None
    header = None
    seen = set()
    for node in children:
        css = classes(node)
        env = next((c for c in css if ENV.fullmatch(c)), None)
        if node in headings or node['name'] in IGNORED or 'current-tag' in css:
            continue
        if node['name'] == 'div' and env and env.endswith('-header'):
            header = node
            continue
        if node['name'] == 'div' and env and env.endswith('-footer'):
            continue
        if node['name'] != 'article' and not words(node) and not list(elements(node)):
            continue
        if not complete(node) or node['end'] > body['end']:
            raise ValueError('An exact Clowder passage boundary is incomplete')
        start = node['start']
        if node['name'] == 'article':
            if not env:
                raise ValueError('A Clowder result has no recognized published role')
            if header and env + '-header' in classes(header) and complete(header):
                label = words(header).replace(' ▶ ', ' — ')
                start = header['start']
            else:
                label = env.removeprefix('env-').capitalize()
            if env == 'env-proof':
                if statement is None:
                    raise ValueError('A Clowder proof has no preceding result on this page')
                result.append((node, statement, 'proof', label, start))
                statement = None
            else:
                key = node['attrs'].get('id', '')
                if not TAG.fullmatch(key) or key in seen:
                    raise ValueError('A Clowder result tag is missing or duplicated')
                seen.add(key)
                statement = key
                result.append((node, key, 'statement', label, start))
        else:
            if node['attrs'].get('id') == 'tree':
                label = 'Contents'
            else:
                label = 'Context'
            result.append((node, tag, 'context', label, start))
            statement = None
        header = None
    return result


def parse(source, item, resources, spec):
    tag = item['itemId']
    url = page_url(spec, tag)
    page, body, title = read_page(source.text, tag)
    spans = entries(page, body, tag, title)
    targets = {key for _, key, role, _, _ in spans if role == 'statement'}
    parts = []
    for node, key, role, label, start in spans:
        warnings = set()
        tokens = compact_paragraphs(projection(node, url, targets, resources, source.revision, warnings))
        if not any(token['kind'] != 'anchor' for token in tokens):
            continue
        parts.append(dict(key=str(len(parts)), itemId=key, anchor=node['attrs'].get('id'),
                          role=role, title=label, span=source_span(source, start, node['end']),
                          tokens=tokens, warning='; '.join(sorted(warnings)) or None))
    if not parts:
        raise ValueError('The Clowder page has no readable tagged passages')
    return dict(displayVersion=1, title=title, format='html', parts=parts,
                choices=[dict(id='whole', title='Whole tagged page', first=0, last=len(parts))],
                default='whole')
