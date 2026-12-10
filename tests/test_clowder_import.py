"""Clowder HTML fixtures exercise the source adapter without network access."""
from hashlib import sha256
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from mrw.clowder_adapter import LICENSE, parse
from mrw.editor_bridge import dispatch
from mrw.source import SourceDocument
from mrw.source_outlines import span_text
from mrw.source_plugins import Registry
from mrw.source_records import model_check, prepare


PAGE_URL = 'https://clowderproject.com/tag/02HX.html'
DIAGRAM_DIR = 'https://clowderproject.com/static/tikzcd-images/'
SVG = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40">
<defs><path id="mark" d="M0 0h10v10z"/></defs><use href="#mark" transform="translate(5 5)"/>
</svg>'''
SVG_URLS = [DIAGRAM_DIR + f'tikzcd-{index:06d}.svg' for index in range(1, 11)]
DIAGRAMS = '\n'.join(f'<div class="tikz-cd"><img src="../static/tikzcd-images/{url.rsplit("/", 1)[-1]}"></div>'
                     for url in SVG_URLS)
PAGE = r'''<!doctype html><html><head>
<title>Subsection 3.2 (02HX): A test subsection — The Clowder Project</title>
<script>doNotLoad()</script></head><body>
<section id="main"><div id="tag">
<h3 class="tex-subsection" id="sample:subsection">3.2 A test subsection</h3>
<p>Let $X$ be an object. A rate of 100% is ordinary HTML text.</p>
<div class="env-theorem-header">
<a class="environment-identifier" href="02HY.html">Theorem 3.2.1 ▶ A test statement</a>
</div>
<article class="env-theorem" id="02HY"><p>The identity satisfies \[\mathrm{id}_X\circ\mathrm{id}_X=\mathrm{id}_X.\]</p></article>
<div class="env-theorem-footer"></div><p></p>
<div class="env-proof-header">Proof of Theorem 3.2.1.</div>
<article class="env-proof"><p>Apply <a href="https://www.clowderproject.com/tag/02HY.html" data-tag="02HY">the statement</a>.</p>
<script>ignored()</script>
<p>See <a href="00XJ.html" data-tag="00XJ">the other published definition</a>.</p>
<p><a href="#sample:subsection">the local heading</a></p>
'''+DIAGRAMS+'''
<img src="https://example.invalid/foreign.svg" alt="external">
<span class="qed"><img src="../static/images/proof-end.svg"></span>
</article><div class="env-proof-footer"></div>
</div></section>
<p>Site settings and navigation outside the mathematical body.</p>
</body></html>'''

CONTENTS = '''<html><head><title>Section 3 (00ZU): A contents page — The Clowder Project</title></head>
<body><section id="main"><div id="tag"><h2 class="tex-section">3 A contents page</h2>
<ul id="tree"><li><a href="02HX.html" data-tag="02HX">3.2</a> A test subsection</li></ul>
</div></section></body></html>'''

ITEM = '''<html><head><title>Item 3 (00XP) — The Clowder Project</title></head>
<body><section id="main"><div id="tag"><ul>
<li><article class="env-proposition" id="00XL"><ol><li id="00XP">The chosen clause.</li>
<li id="00XQ">A neighbouring clause.</li></ol></article></li>
</ul></div></section></body></html>'''


def transport(url, limit):
    if url == PAGE_URL:
        return PAGE.encode()
    if url == LICENSE:
        return b'Test fixture for source licence acquisition.\n'
    if url in SVG_URLS:
        return SVG.encode()
    raise AssertionError('Unexpected Clowder request: ' + url)


def flatten(tokens):
    for token in tokens:
        yield token
        yield from flatten(token.get('children', []))
        for item in token.get('items', []):
            yield from flatten(item)


class ClowderTests(unittest.TestCase):
    def setUp(self):
        area = tempfile.TemporaryDirectory()
        self.addCleanup(area.cleanup)
        home = Path(area.name)
        self.project = home / 'project'
        self.project.mkdir()
        private = home / 'private'
        private.mkdir()
        key = sha256(str(self.project).encode()).hexdigest()
        self.request = dict(protocol=1, project_root=str(self.project), store=str(private / ('outlines-' + key)))
        self.spec, self.adapter = Registry().adapter('clowder')

    def acquire(self, download=transport):
        return prepare(dict(self.request, method='outline_source_prepare', source_id='clowder',
                            input='https://www.clowderproject.com/tag/02HX.html'), downloader=download)

    def retain(self, prepared):
        return dispatch(dict(self.request, method='outline_source_import', ticket=prepared['ticket'], section='whole'))

    def test_retains_published_roles_exact_passages_licence_and_ten_diagrams(self):
        urls = []
        def record(url, limit):
            urls.append(url)
            return transport(url, limit)
        prepared = self.acquire(record)
        self.assertEqual(urls, [PAGE_URL, LICENSE, *SVG_URLS])
        saved = self.retain(prepared)
        pub = saved['outline']['published']
        self.assertEqual(pub['citation'], PAGE_URL)
        self.assertEqual(pub['qualified_tag'], 'clowder:02HX')
        self.assertEqual(pub['revision_metadata'], dict(kind='dated-snapshot', label=None, verified=False))
        self.assertEqual([a['label'] for a in saved['outline']['artifacts']].count('LICENCE.md'), 1)
        parts = list(pub['parts'].values())
        self.assertEqual([(p['qualified_tag'], p['role']) for p in parts],
                         [('clowder:02HX', 'context'), ('clowder:02HY', 'statement'), ('clowder:02HY', 'proof')])
        self.assertIn('100%', repr(parts[0]['tokens']))
        self.assertIn('Theorem 3.2.1', parts[1]['title'])
        self.assertTrue(parts[1]['exact_text'].startswith('<div class="env-theorem-header">'))
        self.assertTrue(any(token['kind'] == 'math' and token['display'] for token in parts[1]['tokens']))
        tokens = list(flatten(parts[2]['tokens']))
        diagrams = [token['text'] for token in tokens if token['kind'] == 'svg']
        self.assertEqual(len(diagrams), 10)
        self.assertEqual(len(set(diagrams)), 10)
        self.assertTrue(all('fill="currentColor"' in diagram for diagram in diagrams))
        refs = [(t['qualified_tag'], t['retained']) for t in tokens if t['kind'] == 'reference']
        self.assertEqual(refs, [('clowder:02HY', True), ('clowder:00XJ', False)])
        self.assertIn('unavailable', repr(tokens))
        self.assertNotIn('ignored()', repr(tokens))
        self.assertTrue(any(t.get('text') == ' □' for t in tokens))
        self.assertEqual(pub['citations']['clowder:00XJ'], 'https://clowderproject.com/tag/00XJ.html')

        with patch.object(Registry, 'adapter', side_effect=AssertionError('offline requires no adapter')):
            pinned = dispatch(dict(self.request, method='outline_source_reference', id=saved['outline']['id'],
                                   revision=saved['revision'], tag='clowder:02HY'))
            reopened = dispatch(dict(self.request, method='outline_load', id=saved['outline']['id']))
        self.assertEqual(pinned['reference']['qualified_id'], 'clowder:02HY')
        self.assertEqual(pinned['document']['text'], PAGE)
        self.assertEqual(pinned['document']['source_revision'], prepared['preview']['sourceRevision'])
        self.assertEqual(reopened['outline']['published']['parts'], pub['parts'])

    def test_changed_diagram_creates_new_snapshot_and_inert_failure_keeps_the_rest(self):
        first = self.retain(self.acquire())
        def changed(url, limit):
            if url == SVG_URLS[0]:
                return b'<svg><script>unsafe()</script></svg>'
            return transport(url, limit)
        second = self.retain(self.acquire(changed))
        self.assertNotEqual(first['outline']['id'], second['outline']['id'])
        self.assertEqual(first['outline']['source']['revision'], second['outline']['source']['revision'])
        proof = next(p for p in second['outline']['published']['parts'].values() if p['role'] == 'proof')
        self.assertIn('SVG could not be displayed', proof['warning'])
        display = list(flatten(proof['tokens']))
        self.assertEqual(sum(t['kind'] == 'svg' for t in display), 9)
        self.assertNotIn('unsafe()', repr(display))
        self.assertTrue(any(t.get('url') == SVG_URLS[0] for t in display))
        reopened = dispatch(dict(self.request, method='outline_load', id=first['outline']['id']))
        self.assertEqual(reopened['outline']['published']['parts'], first['outline']['published']['parts'])

    def test_contents_and_list_item_have_exact_spans_and_qualified_links(self):
        for tag, raw in [('00ZU', CONTENTS), ('00XP', ITEM)]:
            with self.subTest(tag=tag):
                source = SourceDocument.from_bytes('/fixture.html', ('\ufeff'+raw.replace('\n','\r\n')).encode())
                item = self.adapter.normalize('clowder:' + tag)
                model = model_check(parse(source, item, {}, self.spec), source)
                self.assertEqual(len(model['parts']), 1)
                part = model['parts'][0]
                self.assertEqual(part['itemId'], tag)
                exact = span_text(source, part['span'])
                if tag == '00ZU':
                    self.assertEqual(part['title'], 'Contents')
                    self.assertTrue(exact.startswith('<ul id="tree">'))
                    self.assertTrue(any(t.get('tag') == '02HX' for t in flatten(part['tokens'])))
                else:
                    self.assertEqual(part['role'], 'statement')
                    self.assertEqual(exact, '<li id="00XP">The chosen clause.</li>')

    def test_rejects_mismatched_page_or_citation_before_publication(self):
        item = self.adapter.normalize('clowder:02HX')
        wrong = SourceDocument.from_bytes('/fixture.html', PAGE.replace('(02HX)', '(02HZ)').encode())
        with self.assertRaisesRegex(ValueError, 'requested tag'):
            parse(wrong, item, {}, self.spec)
        wrong = SourceDocument.from_bytes('/fixture.html', PAGE.replace('data-tag="00XJ"', 'data-tag="02HZ"').encode())
        with self.assertRaisesRegex(ValueError, 'differs from its target'):
            parse(wrong, item, {}, self.spec)
