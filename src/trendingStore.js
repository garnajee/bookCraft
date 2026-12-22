// Trending lists: small pages (12 books), kept on the device so the page shows instantly,
// refreshed in the background, and prefetched before the person even opens the tab.
import { openLibraryTrending, googleBooksList, openLibraryNew, openLibrarySubject, gbDown, usesGoogle } from './api/books'
import { warmCovers } from './covers'

const LS = 'biblio.trending.'
const FRESH = 30 * 60e3 // under 30 min: no refresh
const MAX_AGE = 3 * 24 * 3600e3 // older lists are dropped
export const MAX_PAGES = 8
const mem = {}
const inflight = {}

// key: "ol:<period>:<lang>" or "gb:<new|popular>:<subject>:<lang>" (lang = fr, en… or empty for all languages):
// a language never shares a cache entry with another one.
export function fetchPage(key, page) {
  const [src, a, b, c] = key.split(':')
  if (src === 'ol') return openLibraryTrending(a, page, b)
  const isNew = a === 'new'
  const fallback = () => (isNew ? openLibraryNew(c, page) : openLibrarySubject(b, c, page))
  if (!usesGoogle(c) || gbDown()) return fallback() // exact language filter / no key / back-off: no doomed Google request
  return googleBooksList(b, isNew ? 'newest' : 'relevance', c, page).catch((e) => { if (e.gbDown) return fallback(); throw e })
}

export function getCached(key) {
  if (!mem[key]) {
    try { mem[key] = JSON.parse(localStorage.getItem(LS + key)) } catch { mem[key] = null }
  }
  const v = mem[key]
  if (v && Date.now() - v.at > MAX_AGE) return null
  return v
}
export const isFresh = (v) => v && Date.now() - v.at < FRESH

function save(key, v) {
  mem[key] = v
  try { localStorage.setItem(LS + key, JSON.stringify(v)) } catch { /* storage full: memory only */ }
}

const dedupe = (list) => {
  const seen = new Set()
  return list.filter((b) => { const k = b.isbn || `${b.title}|${(b.authors || [])[0]}`; if (seen.has(k)) return false; seen.add(k); return true })
}

// Fetches page 1 again and keeps the pages already loaded after it.
export function refresh(key) {
  inflight[key] ||= fetchPage(key, 1).then((first) => {
    const old = getCached(key)
    const v = { items: dedupe([...first, ...(old?.items || []).slice(first.length)]), page: old?.page || 1, more: first.length > 0, at: Date.now() }
    save(key, v)
    return v
  }).finally(() => { delete inflight[key] })
  return inflight[key]
}

export function loadMore(key) {
  const cur = getCached(key)
  if (!cur || !cur.more || cur.page >= MAX_PAGES) return Promise.resolve(cur)
  const id = `${key}#${cur.page + 1}`
  inflight[id] ||= fetchPage(key, cur.page + 1).then((next) => {
    const now = getCached(key) || cur
    const items = dedupe([...now.items, ...next])
    const v = { items, page: now.page + 1, more: items.length > now.items.length, at: now.at }
    save(key, v)
    return v
  }).finally(() => { delete inflight[id] })
  return inflight[id]
}

// Lists nobody opened for days (other subjects/languages) are removed from localStorage.
function pruneOld() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i)
      if (!k?.startsWith(LS)) continue
      let v = null
      try { v = JSON.parse(localStorage.getItem(k)) } catch { /* corrupted: removed */ }
      if (!v || Date.now() - v.at > MAX_AGE) localStorage.removeItem(k)
    }
  } catch { /* ignored */ }
}

// Background prefetch (when the app is idle): each list’s first page, one after the other.
export function prefetch(keys) {
  const run = async () => {
    pruneOld()
    for (const k of keys) {
      if (!navigator.onLine) return
      if (k.startsWith('gb:') && gbDown() && usesGoogle(k.split(':')[3])) continue // fallback lists load on demand only
      if (isFresh(getCached(k))) continue
      try {
        const v = await refresh(k)
        warmCovers(v.items.slice(0, 12).map((b) => b.cover).filter(Boolean)) // covers ready too
      } catch { /* next time */ }
    }
  }
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 1500))
  idle(() => run())
}
