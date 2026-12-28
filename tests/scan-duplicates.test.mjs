import 'fake-indexeddb/auto'
import test, { before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import Dexie from 'dexie'

const values = new Map()
const originals = Object.fromEntries(['localStorage', 'window', 'document'].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]))
const servers = []
let first, second, changes, migrated
const ISBN = '9782207188897', ISBN10 = '2207188892'
const scanOptions = { skipExistingIsbns: true }
const book = (isbn = ISBN) => ({ title: 'Scanned book', isbn })

before(async () => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key) => values.get(key) || null, setItem: (key, value) => values.set(key, value),
  } })
  globalThis.window = new EventTarget()
  globalThis.document = { documentElement: {} }
  window.addEventListener('library-changed', () => { changes++ })
  const legacy = new Dexie('bibliotheque')
  legacy.version(2).stores({ libraries: 'id, name', books: 'id, libraryId, isbn, title, updatedAt', files: 'bookId', notifications: 'id, createdAt', covers: 'key, lastUsed' })
  await legacy.books.put({ id: 'migrated', libraryId: 'legacy', isbn: '2-207-18889-2', title: 'Existing book', notes: 'Keep my notes' })
  legacy.close()
  // Two independent application modules open separate connections to the same
  // IndexedDB. A mock transaction would not catch the original concurrency bug.
  for (let i = 0; i < 2; i++) servers.push(await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' }))
  first = await servers[0].ssrLoadModule('/src/db.js')
  second = await servers[1].ssrLoadModule('/src/db.js')
  await Promise.all([first.db.open(), second.db.open()])
  migrated = await first.db.books.get('migrated')
})

test('adding the ISBN index preserves books from the previous database version', () => {
  assert.equal(first.db.verno, 3)
  assert.deepEqual(migrated, { id: 'migrated', libraryId: 'legacy', isbn: '2-207-18889-2', title: 'Existing book', notes: 'Keep my notes' })
  assert.ok(first.db.books.schema.indexes.some((index) => index.name === '[libraryId+isbn]'))
})
beforeEach(async () => {
  await first.db.books.clear()
  await first.db.libraries.clear()
  await first.db.libraries.bulkPut([{ id: 'one', role: 'owner' }, { id: 'two', role: 'owner' }])
  changes = 0
})
after(async () => {
  first?.db.close(); second?.db.close()
  if (first) await first.db.delete()
  await Promise.all(servers.map((server) => server.close()))
  for (const [key, descriptor] of Object.entries(originals)) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else delete globalThis[key]
  }
})

test('simultaneous batch scans through separate connections insert and count a book only once', async () => {
  const saved = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? first : second).addBooks('one', [book()], scanOptions)))
  assert.equal(saved.flat().length, 1)
  assert.equal(await first.db.books.count(), 1)
  assert.equal(changes, 1)
})

test('ISBN-10, ISBN-13 and formatted legacy ISBNs refer to the same existing book', async () => {
  await first.db.books.put({ id: 'legacy', libraryId: 'one', isbn: '2-207-18889-2', title: 'Existing metadata', notes: 'Keep my notes' })
  for (const isbn of [ISBN, ISBN10, '978-2-207-18889-7', ' 978 2207188897 ']) {
    assert.deepEqual(await first.addBooks('one', [book(isbn)], scanOptions), [])
  }
  assert.equal(await first.db.books.count(), 1)
  assert.equal((await first.db.books.get('legacy')).notes, 'Keep my notes')
  assert.equal(changes, 0)
})

test('duplicates inside one batch are skipped and different ISBNs are still added', async () => {
  const saved = await first.addBooks('one', [book(), book(ISBN10), book('9782070612758'), book()], scanOptions)
  assert.equal(saved.length, 2)
  assert.equal(await first.db.books.count(), 2)
})

test('different books can be scanned concurrently and counts only include successful additions', async () => {
  const saved = await Promise.all([first.addBooks('one', [book()], scanOptions), second.addBooks('one', [book('9782070612758')], scanOptions)])
  assert.equal(saved.flat().length, 2)
  assert.equal(await first.db.books.count(), 2)
})

test('duplicate detection is scoped to the current library', async () => {
  assert.equal((await first.addBooks('one', [book()], scanOptions)).length, 1)
  assert.equal((await second.addBooks('two', [book(ISBN10)], scanOptions)).length, 1)
  assert.equal(await first.db.books.count(), 2)
})

test('a deleted book can be scanned again without removing its sync tombstone', async () => {
  await first.db.books.put({ id: 'deleted', libraryId: 'one', isbn: ISBN, deleted: true })
  const saved = await first.addBooks('one', [book()], scanOptions)
  assert.equal(saved.length, 1)
  assert.equal((await first.db.books.get('deleted')).deleted, true)
})

test('intentional extra copies and records without an ISBN keep their existing behavior', async () => {
  await first.addBooks('one', [book()])
  assert.equal((await first.addBooks('one', [book()])).length, 1)
  assert.equal((await first.addBooks('one', [book(''), book('')], scanOptions)).length, 2)
})

test('batch scans still respect read-only access and never send a change signal when refused', async () => {
  await first.db.libraries.update('one', { readOnly: true })
  await assert.rejects(() => first.addBooks('one', [book()], scanOptions), /Read-only/)
  assert.equal(await first.db.books.count(), 0)
  assert.equal(changes, 0)
})
