import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from metadata import parse_metadata

ROOT = Path(__file__).parent
fixture = ROOT / 'fixtures' / 'bookfinder-isbn.html'
if not fixture.exists():
    fixture = ROOT.parents[2] / 'tests' / 'fixtures' / 'bookfinder-isbn.html'
HTML = fixture.read_text()
ISBN = '9782207188897'


class MetadataTests(unittest.TestCase):
    def test_exact_book_is_small_json_without_seller_or_tracking_data(self):
        data = parse_metadata(HTML, ISBN)
        self.assertEqual(data['authors'], ['Vidal, Frédéric'])
        self.assertEqual(data['publisher'], 'DENOEL')
        self.assertEqual(data['publishedDate'], '2026-12-02')
        self.assertEqual(data['pages'], '352')
        self.assertEqual(data['language'], 'fr')
        self.assertNotIn('description', data)
        self.assertNotIn('clickoutUrl', data)
        payload = json.dumps(data, ensure_ascii=False)
        self.assertLess(len(payload.encode()), 1000)
        self.assertNotIn('<html', payload)
        self.assertNotIn('En stock', payload)

    def test_unrelated_isbn_and_challenges_never_produce_a_record(self):
        self.assertIsNone(parse_metadata(HTML, '9782070360024'))
        self.assertIsNone(parse_metadata('<html>Challenge</html>', ISBN))

    def test_header_wins_over_seller_metadata_and_missing_isbn_offers_are_ignored(self):
        data = parse_metadata(HTML.replace('\\"publisher\\":\\"DENOEL\\"', '\\"publisher\\":\\"Wrong publisher\\"'), ISBN)
        self.assertEqual(data['publisher'], 'DENOEL')
        self.assertEqual(data['pages'], '352')

    def test_microdata_without_flight_preserves_available_fields(self):
        html = '<div itemscope itemtype="http://schema.org/Book"><meta itemprop="isbn" content="9782207188897"><meta itemprop="name" content="Test &amp; title"><meta itemprop="author" content="Last, First"></div>'
        data = parse_metadata(html, ISBN)
        self.assertEqual(data['title'], 'Test & title')
        self.assertEqual(data['authors'], ['Last, First'])
        self.assertNotIn('pages', data)


if __name__ == '__main__':
    unittest.main()
