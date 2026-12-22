// Bulk actions for the library selection mode. Same data rules as the single-book screens:
// read/unread is written in the current user's personal data, deletions are tombstones (sync propagates them).
import { db, now, myData, touched } from './db'
import { me } from './profile'
import { isNative } from './platform'
import { getSettings } from './config'

export function hapticTick() {
  if (getSettings().haptics === false) return
  if (isNative()) import('@capacitor/haptics').then(({ Haptics, ImpactStyle }) => Haptics.impact({ style: ImpactStyle.Medium })).catch(() => {})
  else navigator.vibrate?.(20)
}

export async function setReadMany(libraryId, ids, read) {
  const uid = me()
  const day = new Date().toISOString().slice(0, 10)
  await db.transaction('rw', db.books, async () => {
    for (const cur of await db.books.bulkGet(ids)) {
      if (!cur || cur.deleted) continue
      const mine = myData(cur)
      const userData = { ...(cur.userData || {}), [uid]: { ...mine, read, readEnd: read && !mine.readEnd ? day : mine.readEnd, updatedAt: now() } }
      await db.books.update(cur.id, { userData })
    }
  })
  touched(libraryId)
}

export async function deleteMany(libraryId, ids) {
  await db.transaction('rw', db.books, db.files, async () => {
    for (const b of await db.books.bulkGet(ids)) {
      if (!b || b.deleted) continue
      await db.books.put({ id: b.id, libraryId: b.libraryId, deleted: true, updatedAt: now(), title: b.title })
    }
    await db.files.bulkDelete(ids)
  })
  touched(libraryId)
}

// Adds (add = true) or removes the shelves matching `match` (a predicate on the stored name) on every book.
export async function shelveMany(libraryId, ids, name, match, add) {
  await db.transaction('rw', db.books, async () => {
    for (const b of await db.books.bulkGet(ids)) {
      if (!b || b.deleted) continue
      const cur = b.shelves || []
      const next = add ? (cur.some(match) ? cur : [...cur, name]) : cur.filter((s) => !match(s))
      if (next.length !== cur.length || next.some((s, i) => s !== cur[i])) await db.books.update(b.id, { shelves: next, updatedAt: now() })
    }
  })
  touched(libraryId)
}

// Default shelves exist in both languages ("To read" / "À lire"): one canonical key per shelf, so a
// library shared between an English and a French device does not show the same shelf twice.
const ALIASES = { 'to read': 'To read', 'à lire': 'To read', 'a lire': 'To read', favourites: 'Favourites', favorites: 'Favourites', favoris: 'Favourites' }
export const shelfKey = (s) => { const k = String(s).trim().toLowerCase(); return ALIASES[k] || k }
