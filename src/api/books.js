// Book metadata: preferred source first, complemented by the other sources.
// Every record is cleaned (no empty or bogus field) and the cover is verified.
import { cfg, getSettings } from '../config'
import { cleanIsbn, to13, isValidIsbn } from '../isbn'
import { verifyCover } from '../covers'
import { tx } from '../i18n'
import { bookFinderByIsbn } from './bookfinder'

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

export const SOURCES = { google: 'Google Books', openlibrary: 'Open Library', bookfinder: 'BookFinder' }
export const sourceOrder = () => {
  const preferred = getSettings().metaSource
  const sources = Object.keys(SOURCES)
  return sources.includes(preferred) ? [preferred, ...sources.filter((s) => s !== preferred)] : sources
}

export const abeCoverByIsbn = (isbn) => { const c = cleanIsbn(isbn); return c.length === 13 && isValidIsbn(c) ? `https://pictures.abebooks.com/isbn/${c}.jpg` : '' }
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
  const covers = [d.cover?.medium, d.cover?.large].filter(Boolean)
  return clean({
    title: d.title, subtitle: d.subtitle, authors: (d.authors || []).map((a) => a.name),
    publisher: (d.publishers || [])[0]?.name, publishedDate: d.publish_date,
    pages: d.number_of_pages, isbn, genre: (d.subjects || [])[0]?.name,
    description: typeof d.notes === 'string' ? d.notes : d.notes?.value,
    cover: covers[0], covers, source: 'openlibrary', sourceId: d.key,
  })
}

const BY_ISBN = { google: googleByIsbn, openlibrary: openLibraryByIsbn, bookfinder: async (isbn) => clean(await bookFinderByIsbn(isbn)) }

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
  if (recs[0].sourceId) out.sourceId = recs[0].sourceId
  else delete out.sourceId
  const coverUrls = recs.flatMap((r) => r.covers || [r.cover])
  if (isbn) coverUrls.push(abeCoverByIsbn(isbn), olCoverByIsbn(isbn))
  out.cover = await firstValidCover(coverUrls)
  if (!out.cover) delete out.cover
  if (isbn) out.isbn = isbn
  return out
}

// Fast scanning: after the first usable answer, other sources have at most 400 ms to
// complete it. Available fields still follow the preferred order. A stalled provider never
// holds up another provider's result; covers are verified by the display and refineBook().
export async function lookupIsbnFast(raw) {
  const isbn = to13(cleanIsbn(raw))
  if (!isValidIsbn(isbn)) throw new Error(tx("Invalid ISBN"))
  const order = sourceOrder()
  const cands = {}
  const jobs = Object.fromEntries(Object.keys(BY_ISBN).map((s) => [s, BY_ISBN[s](isbn).then((r) => { cands[s] = r }).catch(() => { cands[s] = null })]))
  const firstUsable = Promise.any(order.map(async (s) => {
    await jobs[s]
    if (!cands[s]) throw new Error('No record')
    return cands[s]
  })).catch(() => null)
  await Promise.race([jobs[order[0]], firstUsable])
  if (!order.some((s) => cands[s])) await firstUsable
  if (order.some((s) => cands[s])) await Promise.race([Promise.all(Object.values(jobs)), new Promise((r) => setTimeout(r, 400))])
  const recs = order.map((s) => cands[s]).filter(Boolean)
  if (!recs.length) return null
  const out = {}
  for (const r of [...recs].reverse()) for (const [k, v] of Object.entries(r)) out[k] = v
  out.source = recs[0].source
  out.sourceId = recs[0].sourceId
  out.covers = [...new Set([...recs.flatMap((r) => r.covers || [r.cover]), abeCoverByIsbn(isbn), olCoverByIsbn(isbn)].filter(Boolean))]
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
  // BookFinder complements records after an ISBN is known; it has no free-text API here.
  const res = { google: [], openlibrary: [], bookfinder: [] }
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

export function fromOpenLibraryDoc(d, lang3 = '') {
  // With a language filter the matching edition carries the title, ISBN and cover of that language.
  const ed = lang3 ? (d.editions?.docs || []).find((e) => (e.language || []).includes(lang3)) : null
  const isbns = ed ? ed.isbn || [] : d.isbn || []
  const isbn = isbns.find((i) => i.length === 13) || isbns[0] || (ed ? '' : d.availability?.isbn || d.editions?.docs?.[0]?.availability?.isbn) || ''
  const covers = [ed?.cover_i ? olCoverById(ed.cover_i) : '', isbn ? abeCoverByIsbn(isbn) : '', isbn ? olCoverByIsbn(isbn) : '', d.cover_i ? olCoverById(d.cover_i) : ''].filter(Boolean)
  return clean({
    title: ed?.title || d.title, authors: d.author_name || [], publishedDate: d.first_publish_year,
    publisher: ed?.publisher?.[0] || (d.publisher || [])[0], pages: d.number_of_pages_median,
    language: lang3 ? { fre: 'fr', eng: 'en', spa: 'es', ger: 'de', ita: 'it' }[lang3] : '',
    isbn, cover: covers[0], covers, source: 'openlibrary', sourceId: d.key,
  })
}

// --- Trending (paginated to load while scrolling) ---
// Language of the lists: 2-letter code ('' = all languages). Open Library filters on its 3-letter code.
const OL_LANG = { fr: 'fre', en: 'eng', es: 'spa', de: 'ger', it: 'ita' }
export const TREND_LANGS = Object.keys(OL_LANG)
// Google's langRestrict is only a hint (a French query still returns mostly English books), so Google lists are
// used for English / all languages only; every other language comes from Open Library, whose language filter is exact.
export const usesGoogle = (lang) => !lang || lang === 'en'
const OL_FIELDS = 'key,title,author_name,first_publish_year,isbn,cover_i,publisher,number_of_pages_median,language,editions'
const OL_ED_FIELDS = 'key,title,language,cover_i,isbn,publisher'
// Search sort used for each period when a language is chosen (/trending/*.json has no language filter).
const OL_SORT = { daily: 'trending_score_hourly_sum', weekly: 'currently_reading', monthly: 'want_to_read', yearly: 'already_read' }
const olSearch = async (q, sort, lang, page, limit) => {
  const u = `https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&sort=${sort}&limit=${limit}&page=${page}&fields=${OL_FIELDS}&editions.fields=${OL_ED_FIELDS}`
  const j = await getJson(u)
  return (j.docs || []).map((d) => fromOpenLibraryDoc(d, OL_LANG[lang])).filter(Boolean)
}
const sameLang = (b, lang) => !lang || (b.language || '').slice(0, 2) === lang

export async function openLibraryTrending(period = 'daily', page = 1, lang = '', limit = 12) {
  if (OL_LANG[lang] && lang !== 'en') return olSearch(`language:${OL_LANG[lang]}`, OL_SORT[period] || OL_SORT.daily, lang, page, limit)
  const j = await getJson(`https://openlibrary.org/trending/${period}.json?limit=${limit}&page=${page}`)
  // English: the real trending list, keeping the works that exist in English (the work's language list).
  return (j.works || []).filter((d) => !lang || (d.language || []).includes('eng')).map((d) => fromOpenLibraryDoc(d)).filter(Boolean)
}
export async function googleBooksList(subject, order = 'newest', lang = '', page = 1, limit = 20) {
  const q = subject ? `subject:${subject}` : 'fiction'
  const j = await gbJson(`${GB}?q=${encodeURIComponent(q)}&orderBy=${order}&maxResults=${limit}&startIndex=${(page - 1) * limit}&printType=books&fields=${encodeURIComponent(GB_FIELDS)}${lang ? `&langRestrict=${lang}` : ''}`)
  return (j.items || []).map(fromGoogle).filter((b) => b?.cover && sameLang(b, lang))
}

// Fallbacks for the Google lists (no key, quota reached) and the only source for non-English languages.
export async function openLibraryNew(lang = '', page = 1, limit = 12) {
  const y = new Date().getFullYear()
  const q = `first_publish_year:[${y - 1} TO ${y}]${OL_LANG[lang] ? ` language:${OL_LANG[lang]}` : ''}`
  return (await olSearch(q, 'readinglog', lang, page, limit)).filter((b) => b.cover)
}
export async function openLibrarySubject(subject, lang = '', page = 1, limit = 12) {
  const sub = (subject || 'fiction').toLowerCase()
  const q = `subject:"${sub}"${OL_LANG[lang] ? ` language:${OL_LANG[lang]}` : ''}`
  return (await olSearch(q, 'readinglog', lang, page, limit)).filter((b) => b.cover)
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
