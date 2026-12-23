"""Read BookFinder's data, without executing embedded scripts or returning its HTML."""
from html import unescape
from html.parser import HTMLParser
import json
import re
import unicodedata


def plain(value):
    return re.sub(r'\s+', ' ', unescape(re.sub(r'<[^>]+>', '', str(value or '')))).strip()


def norm(value):
    text = unicodedata.normalize('NFKD', plain(value)).lower().replace('œ', 'oe')
    text = ''.join(c for c in text if not unicodedata.combining(c))
    return ' '.join(''.join(c if c.isalnum() else ' ' for c in text).split())


def language(value):
    return {'fr': 'fr', 'french': 'fr', 'francais': 'fr', 'fre': 'fr', 'fra': 'fr',
            'en': 'en', 'english': 'en', 'anglais': 'en', 'eng': 'en',
            'de': 'de', 'german': 'de', 'allemand': 'de', 'deutsch': 'de',
            'es': 'es', 'spanish': 'es', 'espagnol': 'es', 'espanol': 'es',
            'it': 'it', 'italian': 'it', 'italien': 'it', 'italiano': 'it',
            'nl': 'nl', 'dutch': 'nl', 'neerlandais': 'nl', 'pt': 'pt', 'portuguese': 'pt'}.get(norm(value), '')


class Tree(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = {'tag': 'root', 'attrs': {}, 'children': []}
        self.stack = [self.root]
        self.skip = None

    def handle_starttag(self, tag, attrs):
        if self.skip:
            return
        if tag in ('script', 'style'):
            self.skip = tag
            return
        node = {'tag': tag, 'attrs': dict(attrs), 'children': []}
        self.stack[-1]['children'].append(node)
        if tag not in ('area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr') and len(self.stack) < 100:
            self.stack.append(node)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        self.handle_endtag(tag)

    def handle_endtag(self, tag):
        if self.skip:
            if self.skip == tag:
                self.skip = None
            return
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i]['tag'] == tag:
                del self.stack[i:]
                break

    def handle_data(self, data):
        if not self.skip:
            self.stack[-1]['children'].append(data)


def nodes(root):
    stack = [root]
    while stack:
        item = stack.pop()
        if isinstance(item, dict):
            yield item
            stack.extend(reversed(item.get('children', [])))


def text(node):
    if isinstance(node, str):
        return node
    return ''.join(text(child) for child in node.get('children', []))


def records(payload):
    parts = []
    for script in re.finditer(r'<script\b[^>]*>(.*?)</script\s*>', payload, re.S | re.I):
        match = re.search(r'\bself\.__next_f\.push\((.*)\)\s*;?\s*$', script[1], re.S)
        if match:
            try:
                data = json.loads(match[1])
                if len(data) > 1 and data[0] == 1 and isinstance(data[1], str):
                    parts.append(data[1])
            except (ValueError, TypeError):
                pass
    for line in ''.join(parts).splitlines():
        match = re.match(r'^[0-9a-f]+:([\[{].*)$', line, re.I)
        if match:
            try:
                yield json.loads(match[1])
            except ValueError:
                pass


def parse_metadata(payload, isbn):
    tree = Tree()
    tree.feed(payload)
    all_nodes = list(nodes(tree.root))
    books = [node for node in all_nodes if re.fullmatch(r'https?://schema.org/Book', node['attrs'].get('itemtype', ''))]
    rec = None
    fields = {'isbn': 'isbn', 'name': 'title', 'publisher': 'publisher', 'datepublished': 'publishedDate',
              'numberofpages': 'pages', 'bookformat': 'format', 'inlanguage': 'language', 'description': 'description'}
    for book in books:
        candidate, authors = {}, []
        for node in nodes(book):
            key = (node['attrs'].get('itemprop') or '').lower()
            value = plain(node['attrs'].get('content', text(node)))
            if key == 'author' and value:
                authors.append(value)
            elif key in fields and value:
                candidate.setdefault(fields[key], value)
        if re.sub(r'[^0-9]', '', candidate.get('isbn', '')) == isbn:
            rec = candidate
            if authors:
                rec['authors'] = list(dict.fromkeys(authors))
            break
    if books and not rec:
        return None
    offers = []
    for record in records(payload):
        stack = [record]
        while stack:
            item = stack.pop()
            if isinstance(item, list):
                stack.extend(item)
            elif isinstance(item, dict):
                results = item.get('searchResults')
                if isinstance(results, dict):
                    for key in ('newOffers', 'usedOffers', 'allOffers'):
                        if isinstance(results.get(key), list):
                            offers.extend(results[key])
                stack.extend(value for value in item.values() if isinstance(value, (dict, list)))
    exact = [offer for offer in offers if isinstance(offer, dict) and offer.get('isbn13') == isbn and plain(offer.get('title'))]
    if not rec and exact:
        rec = {'isbn': isbn, 'title': plain(exact[0]['title'])}
    if not rec or not rec.get('title'):
        return None
    section = next((node for node in all_nodes if node['tag'] == 'section' and any(child['tag'] == 'h1' and norm(text(child)) == norm(rec['title']) for child in nodes(node))), tree.root)
    for row in nodes(section):
        children = row['children']
        labels = [child for child in children if isinstance(child, dict)]
        if row['tag'] not in ('div', 'p', 'li', 'dd') or not labels or labels[0]['tag'] != 'span':
            continue
        label = labels[0]
        key = norm(text(label))
        value = plain(''.join(text(child) for child in children[children.index(label) + 1:]))
        if not value:
            continue
        if key in ('editeur', 'publisher'):
            date = re.search(r'(?:,\s*)?(\d{4}(?:-\d{2}(?:-\d{2})?)?)\s*$', value)
            rec.setdefault('publisher', value[:date.start()].rstrip(', ') if date else value)
            if date:
                rec.setdefault('publishedDate', date[1])
        elif key in ('edition', 'binding', 'format'):
            rec.setdefault('format', value)
        elif key in ('langue', 'language'):
            rec.setdefault('language', language(value))
    rec['language'] = language(rec.get('language', ''))
    for offer in exact:
        if norm(offer['title']) != norm(rec['title']):
            continue
        for key, value in (('publisher', plain(offer.get('publisher'))), ('format', plain(offer.get('bindingText'))),
                           ('language', language(offer.get('language')))):
            if not rec.get(key) and value:
                rec[key] = value
        if not rec.get('publishedDate'):
            date = re.match(r'^\d{4}-\d{2}-\d{2}', str(offer.get('publicationDateText', '')))
            year = str(offer.get('publicationYear', ''))
            rec['publishedDate'] = date[0] if date else year if re.fullmatch(r'\d{4}', year) else ''
        if not rec.get('authors') and plain(offer.get('authors')):
            rec['authors'] = [plain(offer['authors'])]
        if not rec.get('pages'):
            description = plain(offer.get('description'))
            pages = re.search(r'\bpages?\s*[:.]?\s*(\d{1,5})\b', description, re.I) or re.search(r'\b(\d{1,5})\s*(?:pages?|pp?\.)\b', description, re.I)
            if pages and 0 < int(pages[1]) < 20000:
                rec['pages'] = pages[1]
    if rec.get('pages') and not (str(rec['pages']).isdigit() and 0 < int(rec['pages']) < 20000):
        rec.pop('pages')
    cover = f'https://pictures.abebooks.com/isbn/{isbn}.jpg'
    rec.update(isbn=isbn, source='bookfinder', sourceId=isbn, cover=cover, covers=[cover])
    return {key: value for key, value in rec.items() if value}
