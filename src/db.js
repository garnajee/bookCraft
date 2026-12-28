import Dexie, { liveQuery } from 'dexie'
import { useEffect, useState } from 'react'
import { me, getProfile } from './profile'
import { tx } from './i18n'
import { isbnKey } from './isbn'

export const db = new Dexie('bibliotheque')
db.version(1).stores({
  libraries: 'id, name',
  books: 'id, libraryId, isbn, title, updatedAt',
  files: 'bookId',
})
db.version(2).stores({
  libraries: 'id, name',
  books: 'id, libraryId, isbn, title, updatedAt',
  files: 'bookId',
  notifications: 'id, createdAt',
  covers: 'key, lastUsed',
})
// Only adds an index; existing book contents and intentional copies are kept.
db.version(3).stores({ books: 'id, libraryId, isbn, title, updatedAt, [libraryId+isbn]' })

export const uid = () =>
  (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2))
export const now = () => Date.now()

// Shared book fields. Read / rating / reading dates are personal: see userData.
export const EMPTY_BOOK = {
  title: '', subtitle: '', authors: [], series: '', seriesNumber: '', isbn: '', publisher: '',
  publishedDate: '', pages: '', format: '', genre: '', language: '', location: '', price: '',
  description: '', notes: '', signed: false,
  loanedTo: '', loanDate: '', shelves: [], anthology: [], cover: '', hasEbook: false, ebookName: '',
}
const PERSONAL = ['read', 'rating', 'readStart', 'readEnd']

export function useLive(fn, deps = [], initial) {
  const [value, setValue] = useState(initial)
  useEffect(() => {
    const sub = liveQuery(fn).subscribe({ next: setValue, error: (e) => console.error(e) })
    return () => sub.unsubscribe()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return value
}

// --- Personal data per user (read, rating, dates) ---
// Everyone sees the others’ data but can only change their own.
export function myData(b, userId = me()) {
  const u = b?.userData?.[userId]
  return { read: !!u?.read, rating: u?.rating || 0, readStart: u?.readStart || '', readEnd: u?.readEnd || '' }
}
export function othersData(b, userId = me()) {
  return Object.entries(b?.userData || {}).filter(([id, u]) => id !== userId && (u.read || u.rating || u.readStart)).map(([id, u]) => ({ id, ...u }))
}
export function averageRating(b) {
  const r = Object.values(b?.userData || {}).map((u) => u.rating).filter((x) => x > 0)
  return r.length ? { avg: r.reduce((a, c) => a + c, 0) / r.length, count: r.length } : null
}
// Moves the old read/rating fields (import, previous version) into the user’s data.
function personalize(b) {
  const has = PERSONAL.some((k) => b[k])
  const out = { ...b }
  if (has && !out.userData?.[me()]) {
    out.userData = { ...(out.userData || {}), [me()]: { read: !!b.read, rating: b.rating || 0, readStart: b.readStart || '', readEnd: b.readEnd || '', updatedAt: now() } }
  }
  for (const k of PERSONAL) delete out[k]
  return out
}
export async function setMyData(book, patch) {
  const cur = await db.books.get(book.id)
  const userData = { ...(cur.userData || {}), [me()]: { ...myData(cur), ...patch, updatedAt: now() } }
  await db.books.update(book.id, { userData })
  touched(book.libraryId)
}

// --- Libraries ---
export function memberEntry(role = 'owner') {
  const p = getProfile()
  return { pseudo: p.pseudo || '', role, updatedAt: p.updatedAt || now() }
}
export async function ensureDefaultLibrary() {
  const count = await db.libraries.count()
  if (count === 0) {
    await db.libraries.put({
      id: uid(), name: tx("My library"), role: 'owner', color: '#3e7bfa', members: { [me()]: memberEntry('owner') },
      shelves: [tx("To read"), tx("Favourites")], followers: [], sync: null, createdAt: now(), updatedAt: now(),
    })
  }
  // One-time migration: read/rating move into personal data.
  if (!localStorage.getItem('biblio.migr.userdata')) {
    const all = await db.books.toArray()
    const changed = all.filter((b) => PERSONAL.some((k) => k in b)).map(personalize)
    if (changed.length) await db.books.bulkPut(changed)
    localStorage.setItem('biblio.migr.userdata', '1')
  }
}
export async function createLibrary(name) {
  const lib = { id: uid(), name, role: 'owner', color: pickColor(name), members: { [me()]: memberEntry('owner') }, shelves: [], followers: [], sync: null, createdAt: now(), updatedAt: now() }
  await db.libraries.put(lib)
  return lib
}
export async function updateLibrary(id, patch) {
  await db.libraries.update(id, { ...patch, updatedAt: now() })
  touched(id)
}
export async function deleteLibrary(id) {
  await db.transaction('rw', db.libraries, db.books, db.files, async () => {
    const ids = await db.books.where('libraryId').equals(id).primaryKeys()
    await db.files.bulkDelete(ids)
    await db.books.where('libraryId').equals(id).delete()
    await db.libraries.delete(id)
  })
}
const COLORS = ['#3e7bfa', '#f2994a', '#27ae60', '#eb5757', '#9b51e0', '#2d9cdb', '#e2b93b']
export const pickColor = (s) => COLORS[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length]

export function getCurrentLibraryId() { return localStorage.getItem('biblio.currentLib') }
export function setCurrentLibraryId(id) { localStorage.setItem('biblio.currentLib', id); window.dispatchEvent(new Event('currentlib')) }
export function useCurrentLibrary() {
  const [id, setId] = useState(getCurrentLibraryId())
  useEffect(() => {
    const h = () => setId(getCurrentLibraryId())
    window.addEventListener('currentlib', h)
    return () => window.removeEventListener('currentlib', h)
  }, [])
  const libs = useLive(() => db.libraries.toArray(), [], [])
  const lib = libs.find((l) => l.id === id) || libs[0]
  return { lib, libs }
}

// --- Books ---
async function assertWritable(libraryId) {
  const lib = libraryId && await db.libraries.get(libraryId)
  if (lib?.readOnly) throw new Error(tx('Read-only access'))
}
export async function saveBook(book) {
  const current = book.id && await db.books.get(book.id)
  await assertWritable(current?.libraryId || book.libraryId)
  const b = personalize({ ...EMPTY_BOOK, ...book, id: book.id || uid(), updatedAt: now(), deleted: false })
  if (!b.addedAt) b.addedAt = now()
  await db.books.put(b)
  touched(b.libraryId)
  return b
}
export async function addBooks(libraryId, list, { skipExistingIsbns = false } = {}) {
  const rows = await db.transaction('rw', db.libraries, db.books, async () => {
    await assertWritable(libraryId)
    let accepted = list
    if (skipExistingIsbns) {
      // The check and insert share a transaction: concurrent scans/tabs cannot
      // both accept the same ISBN. Deleted books do not block adding it again.
      const wanted = new Set(list.map((b) => isbnKey(b.isbn)).filter(Boolean))
      // Read small index keys rather than every cover/description in the library.
      const keys = wanted.size ? await db.books.where('[libraryId+isbn]')
        .between([libraryId, Dexie.minKey], [libraryId, Dexie.maxKey], true, true).uniqueKeys() : []
      const matches = keys.filter((key) => wanted.has(isbnKey(key[1])))
      const present = await Promise.all(matches.map(async (key) => {
        const live = await db.books.where('[libraryId+isbn]').equals(key).filter((b) => !b.deleted).first()
        return live ? isbnKey(key[1]) : ''
      }))
      const seen = new Set(present.filter(Boolean))
      accepted = list.filter((b) => {
        const key = isbnKey(b.isbn)
        if (!key) return true
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
    }
    const t = now()
    const saved = accepted.map((b, i) => personalize({ ...EMPTY_BOOK, ...b, id: b.id || uid(), libraryId, addedAt: b.addedAt || t + i, updatedAt: t + i, deleted: false }))
    if (saved.length) await db.books.bulkPut(saved)
    return saved
  })
  if (rows.length) touched(libraryId)
  return rows
}
export async function deleteBook(id) {
  const b = await db.books.get(id)
  if (!b) return
  await assertWritable(b.libraryId)
  // Tombstone: kept so the deletion propagates through sync.
  await db.books.put({ id: b.id, libraryId: b.libraryId, deleted: true, updatedAt: now(), title: b.title })
  await db.files.delete(id)
  touched(b.libraryId)
}
export const liveBooks = (libraryId) =>
  db.books.where('libraryId').equals(libraryId || '').filter((b) => !b.deleted).toArray()

// Signals a change: automatic sync listens for this event.
export function touched(libraryId) {
  window.dispatchEvent(new CustomEvent('library-changed', { detail: libraryId }))
}
