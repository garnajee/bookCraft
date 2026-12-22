// Book metadata: Google Books first (configurable), Open Library as a complement.
// Every record is cleaned (no empty or bogus field) and the cover is verified.
import { cfg, getSettings } from '../config'
import { cleanIsbn, to13, isValidIsbn } from '../isbn'
import { verifyCover } from '../covers'
import { tx } from '../i18n'

const GB = 'https://www.googleapis.com/books/v1/volumes'
const GB_FIELDS = 'totalItems,items(id,volumeInfo(title,subtitle,authors,publisher,publishedDate,description,industryIdentifiers,pageCount,categories,language,imageLinks))'
// Google Books with the API key (keyless requests are always refused by Google: error 429).
const keyParam = () => (cfg('googleBooksKey') ? `&key=${encodeURIComponent(cfg('googleBooksKey'))}` : '')
// Back-off: after a 429/403 Google is not called again for a while (until tomorrow when it is the daily quota).
const BLOCK = 'biblio.gbblock'
const blockedUntil = () => { try { return Number(localStorage.getItem(BLOCK)) || 0 } catch { return 0 } }
export const gbDown = () => !cfg('googleBooksKey') || Date.now() < blockedUntil()
function gbBlock(daily) {
  const d = new Date()
  const until = daily ? new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 5).getTime() : Date.now() + 5 * 60e3
  try { localStorage.setItem(BLOCK, String(until)) } catch { /* memory loss only */ }
}
async function gbJson(url) {
  if (gbDown()) throw Object.assign(new Error('Google Books unavailable'), { gbDown: true })
  const r = await fetch(url + keyParam())
  if (!r.ok) {
    if (r.status === 429 || r.status === 403) {
      const t = await r.text().catch(() => '')
      gbBlock(/quota|dailyLimit|perDay/i.test(t))
      throw Object.assign(new Error(`HTTP ${r.status}`), { gbDown: true })
    }
    throw new Error(`HTTP ${r.status}`)
  }
  return r.json()
}

export const SOURCES = { google: 'Google Books', openlibrary: 'Open Library' }
export const sourceOrder = () => (getSettings().metaSource === 'openlibrary' ? ['openlibrary', 'google'] : ['google', 'openlibrary'])

export const olCoverByIsbn = (isbn, size = 'M') => `https://covers.openlibrary.org/b/isbn/${cleanIsbn(isbn)}-${size}.jpg?default=false`
export const olCoverById = (id, size = 'M') => `https://covers.openlibrary.org/b/id/${id}-${size}.jpg?default=false`

function gbCover(info) {
  const l = info.imageLinks || {}
  const u = l.thumbnail || l.smallThumbnail || ''
  return u.replace(/^http:/, 'https:').replace('&edge=curl', '')
}

const stripHtml = (s) => String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'")

// Cleaning: drop any empty field, “undefined”, absurd number or invalid date.
export function clean(rec) {
  if (!rec) return null
  const out = {}
  const str = (v) => (v == null ? '' : String(v).trim()).replace(/^(undefined|null|n\/a|unknown|inconnu)$/i, '')
  for (const [k, v] of Object.entries(rec)) {
    if (Array.isArray(v)) {
      const a = [...new Set(v.map(str).filter(Boolean))]
      if (a.length) out[k] = a
    } else if (typeof v === 'string' || typeof v === 'number') {
      const s = str(v)
      if (s) out[k] = s
    } else if (v != null) out[k] = v
  }
  if (out.pages && !(Number(out.pages) > 0 && Number(out.pages) < 20000)) delete out.pages
  if (out.publishedDate && !/\d{4}/.test(out.publishedDate)) delete out.publishedDate
  if (out.isbn) { const c = cleanIsbn(out.isbn); if (isValidIsbn(c)) out.isbn = to13(c); else delete out.isbn }
  if (out.description && out.description.length < 15) delete out.description
  if (out.language) out.language = out.language.slice(0, 3).toLowerCase()
  return out.title || out.isbn ? out : null
}

export function fromGoogle(item) {
  const v = item.volumeInfo || {}
  const ids = v.industryIdentifiers || []
  const isbn = (ids.find((i) => i.type === 'ISBN_13') || ids.find((i) => i.type === 'ISBN_10') || {}).identifier || ''
  const cover = gbCover(v)
  return clean({
    title: v.title, subtitle: v.subtitle, authors: v.authors || [], publisher: v.publisher,
    publishedDate: v.publishedDate, pages: v.pageCount, isbn,
    description: stripHtml(v.description), genre: (v.categories || [])[0], language: v.language,
    cover, covers: cover ? [cover, cover.replace('zoom=1', 'zoom=0')] : [], source: 'google', sourceId: item.id,
  })
}

// Time limit + one retry: a slow server (Open Library can take 30 s) never blocks the screen forever.
async function getJson(url, { timeout = 12000, retries = 1 } = {}) {
  for (let attempt = 0; ; attempt++) {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), timeout)
    try {
      const r = await fetch(url, { signal: ctl.signal })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return await r.json()
    } catch (e) {
      if (attempt >= retries) throw e.name === 'AbortError' ? new Error(tx("The server is too slow to respond")) : e
    } finally {
      clearTimeout(timer)
    }
  }
}

async function googleByIsbn(isbn) {
  const j = await gbJson(`${GB}?q=isbn:${isbn}&fields=${encodeURIComponent(GB_FIELDS)}`)
  return j.items?.length ? fromGoogle(j.items[0]) : null
}

async function openLibraryByIsbn(isbn) {
  const j = await getJson(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`)
  const d = j[`ISBN:${isbn}`]
  if (!d) return null
  const covers = [d.cover?.medium, d.cover?.large, olCoverByIsbn(isbn)].filter(Boolean)
  return clean({
    title: d.title, subtitle: d.subtitle, authors: (d.authors || []).map((a) => a.name),
    publisher: (d.publishers || [])[0]?.name, publishedDate: d.publish_date,
    pages: d.number_of_pages, isbn, genre: (d.subjects || [])[0]?.name,
    description: typeof d.notes === 'string' ? d.notes : d.notes?.value,
    cover: covers[0], covers, source: 'openlibrary', sourceId: d.key,
  })
}

const BY_ISBN = { google: googleByIsbn, openlibrary: openLibraryByIsbn }

// Raw record from each source, so the person can choose.
export async function candidatesByIsbn(raw) {
  const isbn = to13(cleanIsbn(raw))
  if (!isValidIsbn(isbn)) throw new Error(tx("Invalid ISBN"))
  const out = {}
  await Promise.all(Object.keys(BY_ISBN).map(async (s) => {
    try { out[s] = await BY_ISBN[s](isbn) } catch { out[s] = null }
  }))
  return out
}

// First cover that really displays, in source order.
export async function firstValidCover(urls) {
  for (const u of [...new Set(urls.filter(Boolean))]) if (await verifyCover(u)) return u
  return ''
}

// Merge: each field comes from the first source (in the chosen order) that provides it.
export async function mergeCandidates(cands, order = sourceOrder(), isbn = '') {
  const recs = order.map((s) => cands[s]).filter(Boolean)
  if (!recs.length) return null
  const out = {}
  for (const r of [...recs].reverse()) for (const [k, v] of Object.entries(r)) if (k !== 'covers') out[k] = v
  out.source = recs[0].source
  const coverUrls = recs.flatMap((r) => r.covers || [r.cover])
  if (isbn) coverUrls.push(olCoverByIsbn(isbn))
  out.cover = await firstValidCover(coverUrls)
  if (!out.cover) delete out.cover
  if (isbn) out.isbn = isbn
  return out
}

// Fast version for scanning: the record shows as soon as the preferred source answers
// (the other one has 400 ms to complete it); the cover is verified afterwards by the display and by refineBook().
export async function lookupIsbnFast(raw) {
  const isbn = to13(cleanIsbn(raw))
  if (!isValidIsbn(isbn)) throw new Error(tx("Invalid ISBN"))
  const order = sourceOrder()
  const cands = {}
  const jobs = Object.fromEntries(Object.keys(BY_ISBN).map((s) => [s, BY_ISBN[s](isbn).then((r) => { cands[s] = r }).catch(() => { cands[s] = null })]))
  await jobs[order[0]]
  if (!cands[order[0]]) await jobs[order[1]]
  else await Promise.race([jobs[order[1]], new Promise((r) => setTimeout(r, 400))])
  const recs = order.map((s) => cands[s]).filter(Boolean)
  if (!recs.length) return null
  const out = {}
  for (const r of [...recs].reverse()) for (const [k, v] of Object.entries(r)) out[k] = v
  out.covers = [...new Set([...recs.flatMap((r) => r.covers || [r.cover]), olCoverByIsbn(isbn)].filter(Boolean))]
  out.cover = out.covers[0]
  out.isbn = isbn
  return out
}

export async function lookupIsbn(raw) {
  const isbn = to13(cleanIsbn(raw))
  const cands = await candidatesByIsbn(isbn)
  return mergeCandidates(cands, sourceOrder(), isbn)
}

export async function searchBooks(q, { lang } = {}) {
  const order = sourceOrder()
  const res = { google: [], openlibrary: [] }
  await Promise.all([
    (async () => {
      try {
        const j = await gbJson(`${GB}?q=${encodeURIComponent(q)}&maxResults=30&printType=books&fields=${encodeURIComponent(GB_FIELDS)}${lang ? `&langRestrict=${lang}` : ''}`)
        res.google = (j.items || []).map(fromGoogle).filter(Boolean)
      } catch (e) { console.warn('Google Books', e) }
    })(),
    (async () => {
      try {
        const j = await getJson(`https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=20&fields=key,title,author_name,first_publish_year,isbn,cover_i,publisher,number_of_pages_median`)
        res.openlibrary = (j.docs || []).map(fromOpenLibraryDoc).filter(Boolean)
      } catch (e) { console.warn('Open Library', e) }
    })(),
  ])
  const seen = new Set()
  return order.flatMap((s) => res[s]).filter((b) => {
    const k = b.isbn || `${b.title}|${(b.authors || [])[0]}`.toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

export function fromOpenLibraryDoc(d) {
  const isbn = (d.isbn || []).find((i) => i.length === 13) || (d.isbn || [])[0] || d.availability?.isbn || d.editions?.docs?.[0]?.availability?.isbn || ''
  const covers = [d.cover_i ? olCoverById(d.cover_i) : '', isbn ? olCoverByIsbn(isbn) : ''].filter(Boolean)
  return clean({
    title: d.title, authors: d.author_name || [], publishedDate: d.first_publish_year,
    publisher: (d.publisher || [])[0], pages: d.number_of_pages_median,
    isbn, cover: covers[0], covers, source: 'openlibrary', sourceId: d.key,
  })
}

// --- Trending (paginated to load while scrolling) ---
export async function openLibraryTrending(period = 'daily', page = 1, limit = 12) {
  const j = await getJson(`https://openlibrary.org/trending/${period}.json?limit=${limit}&page=${page}`)
  return (j.works || []).map(fromOpenLibraryDoc).filter(Boolean)
}
export async function googleBooksList(subject, order = 'newest', lang = '', page = 1, limit = 12) {
  const q = subject ? `subject:${subject}` : 'fiction'
  const j = await gbJson(`${GB}?q=${encodeURIComponent(q)}&orderBy=${order}&maxResults=${limit}&startIndex=${(page - 1) * limit}&printType=books&fields=${encodeURIComponent(GB_FIELDS)}${lang ? `&langRestrict=${lang}` : ''}`)
  return (j.items || []).map(fromGoogle).filter((b) => b?.cover)
}

// Fallbacks for the Google lists (no key, quota reached): Open Library, same shape.
const OL_LANG = { fr: 'fre', en: 'eng', es: 'spa', de: 'ger', it: 'ita' }
export async function openLibraryNew(lang = '', page = 1, limit = 12) {
  const y = new Date().getFullYear()
  const q = `first_publish_year:[${y - 1} TO ${y}]${OL_LANG[lang] ? ` language:${OL_LANG[lang]}` : ''}`
  const j = await getJson(`https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&sort=new&limit=${limit}&page=${page}&fields=key,title,author_name,first_publish_year,isbn,cover_i,publisher,number_of_pages_median`)
  return (j.docs || []).map(fromOpenLibraryDoc).filter((b) => b?.cover)
}
export async function openLibrarySubject(subject, lang = '', page = 1, limit = 12) {
  const sub = (subject || 'fiction').toLowerCase()
  if (!OL_LANG[lang]) {
    const j = await getJson(`https://openlibrary.org/subjects/${encodeURIComponent(sub.replace(/\s+/g, '_'))}.json?limit=${limit}&offset=${(page - 1) * limit}`)
    return (j.works || []).map((w) => fromOpenLibraryDoc({ key: w.key, title: w.title, author_name: (w.authors || []).map((a) => a.name), first_publish_year: w.first_publish_year, cover_i: w.cover_id })).filter((b) => b?.cover)
  }
  const q = `subject:"${sub}" language:${OL_LANG[lang]}`
  const j = await getJson(`https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&limit=${limit}&page=${page}&fields=key,title,author_name,first_publish_year,isbn,cover_i,publisher,number_of_pages_median`)
  return (j.docs || []).map(fromOpenLibraryDoc).filter((b) => b?.cover)
}

// After a fast add: full background check (missing fields, cover that really displays).
export async function refineBook(id) {
  const { db } = await import('../db')
  const b = await db.books.get(id)
  if (!b?.isbn) return
  try {
    const full = await lookupIsbn(b.isbn)
    if (!full) return
    const patch = {}
    for (const [k, v] of Object.entries(full)) {
      if (k === 'cover' || k === 'covers' || k === 'source' || k === 'sourceId') continue
      if (v && (!b[k] || (Array.isArray(b[k]) && !b[k].length))) patch[k] = v
    }
    if (!b.cover?.startsWith('data:') && (await firstValidCover([b.cover])) !== b.cover) patch.cover = full.cover || ''
    if (b.covers) patch.covers = undefined
    if (Object.keys(patch).length) await db.books.update(id, patch)
  } catch { /* offline: keep the fast record */ }
}
