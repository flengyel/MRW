"""Selected work revisions, sample corrections and isolated feed acquisition."""
from hashlib import sha256
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from mrw.book_sampler import book_action
from mrw.editor_bridge import dispatch
from mrw.math_news import fetch_feed, parse_feed

FIXTURES = Path(__file__).resolve().parents[1] / 'vscode/test/fixtures/reading-work'


class ReadingCompanions(unittest.TestCase):
    def setUp(self):
        test_root = Path(__file__).resolve().parents[1] / '.codex-work/reading-companions-tests'
        test_root.mkdir(parents=True, exist_ok=True)
        temporary = tempfile.TemporaryDirectory(dir=test_root)
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name)
        self.project = self.base / 'project'
        self.project.mkdir()
        self.private = self.base / 'private'
        self.private.mkdir()
        self.root = str(self.project)
        self.key = sha256(self.root.encode()).hexdigest()
        self.epoch = None

    def request(self, family, method, **fields):
        request = dict(protocol=1, method=method, project_root=self.root,
                       store=str(self.private / (family + '-' + self.key)), **fields)
        if self.epoch is not None:
            request.update(artifact_home=str(self.private), artifact_epoch=self.epoch)
        return request

    def books(self, method, draw=None, **fields):
        request = self.request('books', 'book_' + method, **fields)
        return dispatch(request) if draw is None else book_action(request, draw)

    def index(self, filename, edition, statement, kind='definition'):
        file = self.project / filename
        file.write_text(statement + '\n', encoding='utf-8')
        return self.books('index', path=str(file), source_revision=sha256(file.read_bytes()).hexdigest(),
                          title=filename, edition=edition, selection=None,
                          entries=[dict(kind=kind, title=statement.split('.')[0], start=[0, 0], end=[1, 0])])

    def feeds(self, method, **fields):
        return dispatch(self.request('feeds', 'feed_' + method, **fields))

    def test_uniform_draw_filters_reindex_and_exact_revisions(self):
        a = self.index('One.md', 'First edition', 'Definition 1. Compact means finite subcovers.')
        b = self.index('Two.tex', 'First printing', 'Theorem 1. Compact Hausdorff spaces have unique limits.', 'theorem')
        first, second = a['book']['id'], b['book']['id']
        pdf = self.project / 'Three.pdf'
        pdf.write_bytes(b'%PDF-1.4\nPDF content of the selected edition\n')
        packet = dict(path=str(pdf), title='The third book', edition='Second edition', page='42',
                      label='Definition 3', kind='definition', statement='A compact space is assumed Hausdorff here.')
        c = self.books('pdf_add', **packet)
        third = c['book']['id']
        self.assertEqual(self.books('pdf_add', **packet)['added'], 0)
        eligible = []
        for i in range(3):
            result = self.books('draw', books=[second, first, third, first], kind='both', draw=lambda n: i % n)
            self.assertEqual(result['eligible'], 3)
            eligible.append(result['item']['book']['id'])
        self.assertEqual(set(eligible), {first, second, third})
        self.assertEqual(self.books('draw', books=[first, second, third], kind='definition')['eligible'], 2)
        theorem = self.books('draw', books=[first, second, third], kind='theorem')['item']
        self.assertEqual(theorem['book']['id'], second)
        retained = self.books('draw', books=[third], kind='both')['item']
        self.assertEqual((retained['origin'], retained['locator']), ('transcription', 'Page 42'))
        self.assertEqual(self.books('open_pdf', book=third, id=retained['id'])['path'], str(pdf))
        pdf.write_bytes(pdf.read_bytes() + b'New bytes')
        with self.assertRaisesRegex(ValueError, 'recorded edition'):
            self.books('open_pdf', book=third, id=retained['id'])
        self.assertEqual(self.books('entry', book=third, id=retained['id'])['statement'], packet['statement'])

        correction = self.books('correct', book=second, id=theorem['id'],
                                entry_revision=theorem['entry_revision'], kind='definition',
                                boundary=dict(path=str(self.project / 'Two.tex'), selection=None, start=[0, 11], end=[0, 46]))
        self.assertEqual(correction['kind'], 'definition')
        self.assertTrue(correction['statement'].startswith('Compact'))
        with self.assertRaisesRegex(ValueError, 'entry changed'):
            self.books('correct', book=second, id=theorem['id'], entry_revision=theorem['entry_revision'],
                       kind='theorem', boundary=None)
        self.assertEqual(self.index('Two.tex', 'First printing',
                                   'Theorem 1. Compact Hausdorff spaces have unique limits.', 'theorem')['added'], 0)
        newer = self.index('Two.tex', 'First printing', 'Theorem 1. A different source revision.', 'theorem')['book']['id']
        self.assertNotEqual(newer, second)
        self.assertEqual(self.books('draw', books=[second], kind='theorem')['eligible'], 0)
        self.assertEqual(self.books('draw', books=[second, newer], kind='theorem')['eligible'], 1)
        self.assertEqual(self.books('entry', book=second, id=theorem['id'])['statement'], correction['statement'])
        old = dispatch(self.request('outlines', 'outline_assistance_context', reference=theorem['reference']))['context']
        self.assertIn('unique limits', old['text'])

    def test_moving_private_records_preserves_samples_headlines_and_citations(self):
        def control(method, **fields):
            return dispatch(dict(protocol=1, method='artifact_' + method,
                                 artifact_home=str(self.private), **fields))

        self.epoch = control('status')['epoch']
        work = self.index('One.md', 'Edition 1', 'Definition 1. Compact means finite subcovers.')['book']['id']
        item = self.books('draw', books=[work], kind='definition')['item']
        feed = self.feeds('add', url='https://fixture.invalid/journal.rss')['id']
        xml = (FIXTURES / 'journal.rss').read_text(encoding='utf-8')
        self.feeds('replace', id=feed, previous=None, xml=xml)

        destination = str(self.base / 'moved')
        moved = dict(destination=destination, roots=[self.root])
        manifest = control('plan', **moved)['source_manifest']
        result = control('move', manifest=manifest, **moved)
        self.assertTrue(result['committed'])
        self.assertFalse(result['cleanup_pending'])
        self.epoch = result['epoch']
        self.assertEqual(self.books('draw', books=[work], kind='definition')['item'], item)
        followed = dispatch(self.request('outlines', 'outline_follow_reference', reference=item['reference']))
        self.assertIn('finite subcovers', followed['document']['text'])
        self.assertEqual(len(self.feeds('items', id=feed)['entries']), 2)
        corrected = self.books('correct', book=work, id=item['id'], entry_revision=item['entry_revision'],
                               kind='theorem', boundary=None)
        self.assertEqual(corrected['reference'], item['reference'])
        self.assertEqual(control('status')['epoch'], self.epoch)

    def test_rss_atom_refresh_failure_offline_and_event_date(self):
        rss, atom = (FIXTURES / 'journal.rss').read_bytes(), (FIXTURES / 'seminar.atom').read_bytes()
        urls = ['https://fixture.invalid/journal.rss', 'https://fixture.invalid/seminar.atom']
        ids = [self.feeds('add', url=url)['id'] for url in urls]

        def download(url, limit):
            self.assertIn(url, urls)
            self.assertEqual(limit, 1024 * 1024)
            return rss if url == urls[0] else atom

        def refresh(i, body=None):
            listed = next(item for item in self.feeds('list')['feeds'] if item['id'] == ids[i])
            xml = fetch_feed({'url': urls[i]}, download)['xml'] if body is None else body
            return self.feeds('replace', id=ids[i], previous=listed['revision'], xml=xml)

        self.assertEqual(refresh(0)['count'], 2)
        self.assertEqual(refresh(1)['count'], 1)
        previous = self.feeds('items', id=ids[0])
        self.assertEqual(refresh(0)['count'], 2)
        self.assertEqual(self.feeds('items', id=ids[0]), previous)
        corrected = rss.decode().replace('How to use a quotient map', 'Using the quotient map').replace('/articles/quotient', '/articles/revision')
        self.assertEqual(refresh(0, corrected)['count'], 2)
        with self.assertRaises(ValueError):
            refresh(1, '<broken')
        with patch('mrw.source_plugins.Acquisition.fetch', side_effect=AssertionError('Offline read made a request')):
            journal, calendar = [self.feeds('items', id=ident) for ident in ids]
        self.assertIn('Using the quotient map', {item['title'] for item in journal['entries']})
        self.assertEqual(calendar['entries'][0]['published'], '2026-12-02T12:00:00Z')
        self.assertEqual(calendar['entries'][0]['event'], '2027-01-07T15:00:00-05:00')
        with self.assertRaisesRegex(ValueError, 'refreshed elsewhere'):
            self.feeds('replace', id=ids[0], previous=previous['revision'], xml=rss.decode())
        for invalid in (b'<!DOCTYPE rss [<!ENTITY x "xx">]><rss/>', b'<unknown/>'):
            with self.assertRaises(ValueError):
                parse_feed(invalid, urls[0])
        with self.assertRaisesRegex(ValueError, 'HTTPS'):
            self.feeds('add', url='http://fixture.invalid/private')
