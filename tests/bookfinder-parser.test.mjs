import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { parseBookFinder } from '../src/api/bookfinder-parser.js'

const isbn = '9782207188897'
const title = "Le flic, le dictateur et le président: 10 ans au coeur de l'enquête Sarkozy-Kadhafi"
const html = readFileSync(new URL('./fixtures/bookfinder-isbn.html', import.meta.url), 'utf8')
const rsc = readFileSync(new URL('./fixtures/bookfinder-isbn.rsc', import.meta.url), 'utf8')
const expected = {
  title, authors: ['Vidal, Frédéric'], isbn, publisher: 'DENOEL', publishedDate: '2026-12-02',
  pages: '352', language: 'fr', format: 'Broché', source: 'bookfinder', sourceId: isbn,
  cover: `https://pictures.abebooks.com/isbn/${isbn}.jpg`, covers: [`https://pictures.abebooks.com/isbn/${isbn}.jpg`],
}
const records = () => rsc.trim().split('\n').map((line) => JSON.parse(line.slice(line.indexOf(':') + 1)))
const flight = (values) => values.map((value, i) => `${(i + 120).toString(16)}:${JSON.stringify(value)}\n`).join('')

test('accepts compact metadata JSON while rejecting unrelated or malformed records', () => {
  assert.deepEqual(parseBookFinder(JSON.stringify(expected), isbn), expected)
  assert.equal(parseBookFinder(JSON.stringify({ ...expected, isbn: '9782070360024' }), isbn), null)
  assert.equal(parseBookFinder(JSON.stringify({ ...expected, source: 'other' }), isbn), null)
  assert.equal(parseBookFinder('{broken', isbn), null)
  assert.equal(parseBookFinder(JSON.stringify({ isbn, source: 'bookfinder' }), isbn), null)
  assert.equal(parseBookFinder(JSON.stringify({ ...expected, untrustedField: 'ignored' }), isbn).untrustedField, undefined)
})

test('parses the supplied real HTML and streamed Flight without executing scripts', () => {
  assert.deepEqual(parseBookFinder(html, isbn), expected)
  assert.deepEqual(parseBookFinder(html.replace('</body>', '<script>globalThis.bookfinderExecuted = true</script></body>'), isbn), expected)
  assert.equal(globalThis.bookfinderExecuted, undefined)
})

test('parses the real RSC records independently of Next chunk identifiers', () => {
  assert.deepEqual(parseBookFinder(rsc, isbn), expected)
  assert.deepEqual(parseBookFinder(flight(records()), isbn), expected)
})

test('canonical metadata wins over conflicting seller data', () => {
  const data = records(), offer = data[1][3].searchResults.newOffers[0]
  Object.assign(offer, { authors: 'Xxx', publisher: 'Wrong publisher', publicationDateText: '2026-10-02T00:00:01Z' })
  assert.deepEqual(parseBookFinder(flight(data), isbn), expected)
})

test('pages come only from an offer with both the exact ISBN and canonical title', () => {
  const data = records(), offers = data[1][3].searchResults.newOffers
  offers[1].description = 'Kindle Edition. Pages 346. Available for download now.'
  offers[2].description = 'Paperback. Pages 999. In stock.'
  offers.unshift(offers.pop(), offers.pop(), { ...offers[0], isbn13: '9782070360024', description: 'Pages 777.' })
  assert.deepEqual(parseBookFinder(flight(data), isbn), expected)
  offers.splice(-1)
  const withoutExactTitle = parseBookFinder(flight(data), isbn)
  assert.equal(withoutExactTitle.pages, undefined)
  assert.equal(withoutExactTitle.description, undefined)
})

test('ignores marketing metadata and seller availability text as a summary', () => {
  assert.equal(parseBookFinder(html, isbn).description, undefined)
  assert.equal(parseBookFinder(rsc, isbn).description, undefined)
})

test('supports inert HTML microdata without embedded Flight and decodes entities', () => {
  const result = parseBookFinder(html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''), isbn)
  const { pages, ...withoutPages } = expected
  assert.deepEqual(result, withoutPages)
  assert.deepEqual(parseBookFinder(html, '2-207-18889-2'), expected)
})

test('rejects invalid ISBNs, unrelated editions, challenge pages and malformed data', () => {
  for (const payload of ['', '<html><body>Verify you are human</body></html>', 'a:{not JSON}\n', '0:null\n']) assert.equal(parseBookFinder(payload, isbn), null)
  assert.equal(parseBookFinder(html, '9782070360024'), null)
  assert.equal(parseBookFinder(html, '9782207188898'), null)
  assert.equal(parseBookFinder(null, isbn), null)
})

test('can use an exact ISBN offer when the RSC response lacks the header', () => {
  const offerOnly = flight([records()[1]])
  assert.deepEqual(parseBookFinder(offerOnly, isbn), expected)
})

test('never infers the book language from the interface language or accepts absurd pages', () => {
  const data = records(), offer = data[1][3].searchResults.newOffers[0]
  delete offer.language
  offer.description = 'Broché. Pages 99999. En stock.'
  const result = parseBookFinder(flight([data[1]]), isbn)
  assert.equal(result.language, undefined)
  assert.equal(result.pages, undefined)
})
