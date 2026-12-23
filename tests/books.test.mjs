import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'vite'

const ISBN = '9782207188897'
const values = new Map()
const originalFetch = globalThis.fetch
const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
let server, books, fixture
const settings = (prefs) => values.set('biblio.settings', JSON.stringify({ googleBooksKey: 'test-key', ...prefs }))

before(async () => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key) => values.get(key) || null, setItem: (key, value) => values.set(key, value) } })
  settings({})
  fixture = await readFile(new URL('./fixtures/bookfinder-isbn.html', import.meta.url), 'utf8')
  server = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  books = await server.ssrLoadModule('/src/api/books.js')
})
after(async () => {
  await server?.close()
  globalThis.fetch = originalFetch
  if (originalStorage === undefined) delete globalThis.localStorage
  else Object.defineProperty(globalThis, 'localStorage', originalStorage)
})

test('all three preferred-source settings retain both fallback sources', () => {
  assert.equal(books.SOURCES.bookfinder, 'BookFinder')
  for (const preferred of Object.keys(books.SOURCES)) {
    settings({ metaSource: preferred })
    assert.equal(books.sourceOrder()[0], preferred)
    assert.deepEqual(new Set(books.sourceOrder()), new Set(Object.keys(books.SOURCES)))
  }
  settings({ metaSource: 'obsolete-provider' })
  assert.equal(books.sourceOrder()[0], 'google')
})

test('BookFinder priority still allows free-text search and preserves deduplication', async () => {
  settings({ metaSource: 'bookfinder' })
  globalThis.fetch = async (url) => new Response(JSON.stringify(String(url).includes('googleapis')
    ? { items: [{ id: 'gb', volumeInfo: { title: 'Google result', industryIdentifiers: [{ type: 'ISBN_13', identifier: ISBN }] } }] }
    : { docs: [{ key: '/works/test', title: 'Open Library result', isbn: [ISBN] }] }), { status: 200 })
  const found = await books.searchBooks('a book')
  assert.equal(found.length, 1)
  assert.equal(found[0].source, 'google')
})

test('ISBN candidates include the real BookFinder record and cache it for background refinement', async () => {
  settings({ metaSource: 'bookfinder', lang: 'fr-FR', bookfinderProxy: '/bookfinder-proxy' })
  const requests = []
  globalThis.fetch = async (url) => {
    requests.push(String(url))
    if (String(url).startsWith('/bookfinder-proxy/')) return new Response(fixture)
    return new Response('{}')
  }
  const result = await books.candidatesByIsbn(ISBN)
  assert.equal(result.bookfinder.title, "Le flic, le dictateur et le président: 10 ans au coeur de l'enquête Sarkozy-Kadhafi")
  assert.deepEqual(result.bookfinder.authors, ['Vidal, Frédéric'])
  assert.equal(result.bookfinder.pages, '352')
  assert.equal(result.bookfinder.language, 'fr')
  assert.equal(result.bookfinder.description, undefined)
  assert.equal(result.bookfinder.cover, `https://pictures.abebooks.com/isbn/${ISBN}.jpg`)
  const fast = await books.lookupIsbnFast('2207188892')
  assert.equal(fast.source, 'bookfinder')
  assert.equal(fast.isbn, ISBN)
  assert.equal(requests.filter((url) => url.startsWith('/bookfinder-proxy/')).length, 1)
  assert.match(requests.find((url) => url.startsWith('/bookfinder-proxy/')), /language=FR/)
})

test('changing the BookFinder relay immediately clears the previous relay backoff', async () => {
  settings({ metaSource: 'bookfinder', lang: 'fr-FR', bookfinderProxy: '/unavailable-relay' })
  const requests = []
  globalThis.fetch = async (url) => {
    requests.push(String(url))
    if (String(url).startsWith('/unavailable-relay/')) return new Response('', { status: 202 })
    if (String(url).startsWith('/new-relay/')) return new Response(fixture)
    return new Response('{}')
  }
  assert.equal((await books.candidatesByIsbn(ISBN)).bookfinder, null)
  settings({ metaSource: 'bookfinder', lang: 'fr-FR', bookfinderProxy: '/new-relay' })
  assert.equal((await books.candidatesByIsbn(ISBN)).bookfinder.source, 'bookfinder')
  assert.equal(requests.filter((url) => url.startsWith('/new-relay/')).length, 1)
})

test('a slow preferred provider does not delay a successful fallback until its response', async () => {
  settings({ metaSource: 'bookfinder', lang: 'en-US', bookfinderProxy: '/bookfinder-proxy' })
  let release
  const delayed = new Promise((resolve) => { release = resolve })
  let completed = false
  globalThis.fetch = async (url) => {
    if (String(url).startsWith('/bookfinder-proxy/')) {
      await delayed
      completed = true
      return new Response('', { status: 202 })
    }
    if (String(url).includes('googleapis')) return new Response(JSON.stringify({ items: [{ id: 'fast', volumeInfo: { title: 'Available immediately', industryIdentifiers: [{ type: 'ISBN_13', identifier: ISBN }] } }] }))
    return new Response('{}')
  }
  try {
    const result = await books.lookupIsbnFast(ISBN)
    assert.equal(result.source, 'google')
    assert.equal(result.title, 'Available immediately')
    assert.equal(completed, false)
  } finally { release(); await new Promise((resolve) => setTimeout(resolve, 0)) }
})
