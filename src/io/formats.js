// Import / export: CSV, Excel/ODS, Calibre, Book Catalogue, ISBN list, JSON, SQLite, ebooks.
import Papa from 'papaparse'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { cleanIsbn, to13, isValidIsbn } from '../isbn'
import { EMPTY_BOOK, uid } from '../db'
import { tx } from '../i18n'

// ---------- Reading: flexible column matching ----------
const ALIASES = {
  id: ['book_uuid', 'uuid', 'id'],
  title: ['title', 'titre', 'book title', 'nom'],
  subtitle: ['subtitle', 'sous-titre', 'sous titre'],
  authors: ['author_details', 'authors', 'author', 'auteurs', 'auteur', 'author l-f', 'writer'],
  isbn: ['isbn13', 'isbn_13', 'isbn-13', 'isbn', 'isbn10', 'isbn_10', 'isbn-10', 'ean', 'identifiers'],
  publisher: ['publisher', 'éditeur', 'editeur', 'edition', 'maison d\'édition'],
  publishedDate: ['date_published', 'pubdate', 'published', 'published_date', 'publication date', 'date de publication', 'year published', 'original publication year', 'année', 'annee', 'date'],
  pages: ['pages', 'number of pages', 'nombre de pages', 'page count', 'nb pages'],
  series: ['series_details', 'series', 'série', 'serie', 'collection'],
  seriesNumber: ['series_index', 'series_number', 'series_num', 'tome', 'numéro', 'numero', 'volume'],
  genre: ['genre', 'tags', 'categories', 'category', 'catégorie', 'categorie', 'subjects'],
  language: ['language', 'languages', 'langue'],
  description: ['description', 'comments', 'résumé', 'resume', 'summary'],
  notes: ['notes', 'private notes', 'commentaire'],
  review: ['my review', 'review'],
  rating: ['rating', 'my rating', 'note', 'évaluation'],
  read: ['read', 'lu', 'exclusive shelf', 'statut'],
  readStart: ['read_start', 'date started', 'début lecture'],
  readEnd: ['read_end', 'date read', 'fin lecture'],
  shelves: ['bookshelf', 'bookshelves', 'shelves', 'étagères', 'etageres', 'étagère'],
  location: ['location', 'emplacement'],
  format: ['format', 'binding', 'reliure'],
  signed: ['signed', 'dédicacé', 'dedicace'],
  loanedTo: ['loaned_to', 'loaned to', 'prêté à', 'prete a'],
  price: ['list_price', 'price', 'prix'],
  anthology: ['anthology_titles', 'contents'],
  cover: ['cover', 'cover_url', 'thumbnail', 'couverture', 'image'],
  addedAt: ['date_added', 'added', 'timestamp', 'date added', 'ajouté le'],
}
const norm = (s) => String(s || '').trim().toLowerCase().replace(/^﻿/, '')

function headerMap(headers) {
  const map = {}
  const H = headers.map(norm)
  for (const [field, names] of Object.entries(ALIASES)) {
    for (const n of names) {
      const i = H.indexOf(n)
      if (i >= 0 && !Object.values(map).includes(headers[i])) { map[field] = headers[i]; break }
    }
  }
  return map
}

const truthy = (v) => /^(1|true|yes|oui|vrai|x|read|lu)$/i.test(String(v).trim())

function splitAuthors(v, lastFirst = false) {
  const s = String(v || '').trim()
  if (!s) return []
  // Book Catalogue: "Last, First|Last2, First2"; Calibre: "A & B"; others: "A; B"
  const parts = s.includes('|') ? s.split('|') : s.includes(' & ') ? s.split(' & ') : s.split(/;/)
  return parts.map((a) => {
    const t = a.trim()
    const m = t.match(/^([^,]+),\s*(.+)$/)
    return m && (lastFirst || s.includes('|')) ? `${m[2]} ${m[1]}` : t
  }).filter(Boolean)
}

// Dates: 2019/03/04, 2019-3-4, 2019-03-04T10:00:00+00:00 become 2019-03-04; anything else is kept as is.
function normDate(v) {
  if (v instanceof Date) return isNaN(v) ? '' : v.toISOString().slice(0, 10)
  const s = String(v ?? '').trim()
  const m = s.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})(?:[T\s].*)?$/)
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : s
}

// Calibre writes series_index as "2.0": show "2".
const cleanIndex = (v) => String(v ?? '').trim().replace(/^(\d+)\.0+$/, '$1')

function parseSeries(v) {
  const s = String(v || '').split('|')[0].trim()
  const m = s.match(/^(.*?)\s*\(#?\s*([\d.,]+)\)\s*$/) || s.match(/^(.*?)\s*#\s*([\d.,]+)\s*$/)
  return m ? { series: m[1].trim(), seriesNumber: m[2] } : { series: s, seriesNumber: '' }
}

function findIsbn(v) {
  const s = String(v || '')
  const m = s.match(/isbn:([\dXx-]+)/)
  const c = cleanIsbn(m ? m[1] : s)
  return isValidIsbn(c) ? to13(c) : c
}

// opts.rating10: ratings are out of 10 (Calibre, 2 per star); opts.lastFirst: authors are "Last, First" (Book Catalogue).
export function rowToBook(row, map, opts = {}) {
  const g = (f) => (map[f] ? row[map[f]] : undefined)
  const b = { ...EMPTY_BOOK }
  if (g('id') && /^[0-9a-f-]{16,}$/i.test(g('id'))) b.id = String(g('id'))
  b.title = String(g('title') ?? '').trim()
  b.subtitle = String(g('subtitle') ?? '')
  b.authors = splitAuthors(g('authors'), opts.lastFirst)
  b.isbn = findIsbn(g('isbn'))
  b.publisher = String(g('publisher') ?? '')
  b.publishedDate = normDate(g('publishedDate'))
  b.pages = String(g('pages') ?? '').replace(/\D/g, '')
  const ser = parseSeries(g('series'))
  b.series = ser.series
  b.seriesNumber = cleanIndex(g('seriesNumber')) || cleanIndex(ser.seriesNumber)
  b.genre = String(g('genre') ?? '').split(/[,;|]/)[0].trim()
  b.language = String(g('language') ?? '')
  b.description = String(g('description') ?? '').replace(/<[^>]+>/g, '')
  b.notes = [g('notes'), g('review')].map((x) => String(x ?? '').trim()).filter(Boolean).join('\n\n')
  let r = parseFloat(String(g('rating') ?? '0').replace(',', '.')) || 0
  if (opts.rating10 || r > 5) r = r / 2
  b.rating = Math.round(r)
  const rd = g('read')
  b.read = rd === undefined ? false : truthy(rd) || norm(rd) === 'read'
  b.readStart = normDate(g('readStart'))
  b.readEnd = normDate(g('readEnd'))
  b.shelves = String(g('shelves') ?? '').split(/[;|,]/).map((s) => s.trim()).filter(Boolean)
  b.location = String(g('location') ?? '')
  b.format = String(g('format') ?? '')
  b.signed = truthy(g('signed') ?? '')
  b.loanedTo = String(g('loanedTo') ?? '')
  b.price = String(g('price') ?? '')
  b.anthology = String(g('anthology') ?? '').split('|').map((s) => s.trim()).filter(Boolean)
  // Calibre exports a local file path here: only keep addresses the app can load.
  b.cover = /^(https?:|data:)/i.test(String(g('cover') ?? '').trim()) ? String(g('cover')).trim() : ''
  const added = Date.parse(g('addedAt'))
  if (added) b.addedAt = added
  return b
}

export function rowsToBooks(rows, opts = {}) {
  if (!rows.length) return []
  const map = headerMap(Object.keys(rows[0]))
  const H = Object.keys(rows[0]).map(norm)
  // Calibre CSV (also written by the app): rating out of 10. Book Catalogue: "Last, First" authors.
  if (H.some((h) => ['identifiers', 'author_sort', 'pubdate'].includes(h))) opts = { ...opts, rating10: true }
  if (map.authors && norm(map.authors) === 'author_details') opts = { ...opts, lastFirst: true }
  if (!map.title && !map.isbn) throw new Error(tx("Columns \"title\" or \"isbn\" not found in the file."))
  return rows.map((r) => rowToBook(r, map, opts)).filter((b) => b.title || b.isbn)
}

export async function readCsv(file) {
  const text = await file.text()
  const res = Papa.parse(text, { header: true, skipEmptyLines: true })
  return rowsToBooks(res.data)
}

export async function readSheet(file) {
  const XLSX = await import('xlsx')
  const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true })
  const ws = wb.Sheets[wb.SheetNames[0]]
  return rowsToBooks(XLSX.utils.sheet_to_json(ws, { defval: '' }))
}

export async function readJson(file) {
  const j = JSON.parse(await file.text())
  if (Array.isArray(j)) return { books: rowsOrBooks(j) }
  if (j.app === 'bibliotheque' && j.libraries) return { backup: j }
  if (j.books) return { books: rowsOrBooks(j.books) }
  throw new Error(tx("JSON not recognised"))
}
const rowsOrBooks = (arr) => (arr[0] && 'authors' in arr[0] && Array.isArray(arr[0].authors) ? arr.filter((b) => !b.deleted).map((b) => ({ ...EMPTY_BOOK, ...b })) : rowsToBooks(arr))

// ---------- SQLite: Calibre database (metadata.db) or database exported by the app ----------
async function sqlite() {
  const initSqlJs = (await import('sql.js')).default
  const wasmUrl = (await import('sql.js/dist/sql-wasm.wasm?url')).default
  return initSqlJs({ locateFile: () => wasmUrl })
}

export async function readSqlite(file) {
  const SQL = await sqlite()
  const d = new SQL.Database(new Uint8Array(await file.arrayBuffer()))
  const tables = d.exec("SELECT name FROM sqlite_master WHERE type='table'")[0]?.values.flat() || []
  const all = (sql) => {
    const r = d.exec(sql)[0]
    return r ? r.values.map((v) => Object.fromEntries(r.columns.map((c, i) => [c, v[i]]))) : []
  }
  let books
  if (tables.includes('books_authors_link') && tables.includes('identifiers')) {
    // Calibre
    const rows = all(`SELECT b.id, b.title, b.pubdate, b.series_index, b.uuid,
      (SELECT group_concat(a.name, ' & ') FROM books_authors_link l JOIN authors a ON a.id=l.author WHERE l.book=b.id) AS authors,
      (SELECT val FROM identifiers i WHERE i.book=b.id AND i.type='isbn') AS isbn,
      (SELECT p.name FROM books_publishers_link l JOIN publishers p ON p.id=l.publisher WHERE l.book=b.id) AS publisher,
      (SELECT s.name FROM books_series_link l JOIN series s ON s.id=l.series WHERE l.book=b.id) AS series,
      (SELECT group_concat(t.name, ', ') FROM books_tags_link l JOIN tags t ON t.id=l.tag WHERE l.book=b.id) AS tags,
      (SELECT c.text FROM comments c WHERE c.book=b.id) AS comments,
      (SELECT r.rating FROM books_ratings_link l JOIN ratings r ON r.id=l.rating WHERE l.book=b.id) AS rating,
      (SELECT lg.lang_code FROM books_languages_link l JOIN languages lg ON lg.id=l.lang_code WHERE l.book=b.id) AS languages
      FROM books b`)
    books = rows.map((r) => ({ ...r, series: r.series || '', series_index: r.series ? r.series_index : '' }))
    books = rowsToBooks(books, { rating10: true }).map((b) => ({ ...b, id: undefined }))
  } else if (tables.includes('books')) {
    books = rowsToBooks(all('SELECT * FROM books'))
  } else throw new Error(tx("SQLite database not recognised (neither Calibre nor BookCraft)."))
  d.close()
  return books
}

// ---------- EPUB: metadata and cover ----------
export async function readEbook(file) {
  const name = file.name.replace(/\.[^.]+$/, '')
  const base = { ...EMPTY_BOOK, title: name.replace(/[_]+/g, ' '), hasEbook: true, ebookName: file.name, format: 'Ebook' }
  if (!/\.epub$/i.test(file.name)) return base
  try {
    const JSZip = (await import('jszip')).default
    const zip = await JSZip.loadAsync(file)
    const container = await zip.file('META-INF/container.xml')?.async('string')
    const opfPath = container?.match(/full-path="([^"]+)"/)?.[1]
    const opf = opfPath && (await zip.file(opfPath)?.async('string'))
    if (!opf) return base
    const x = new DOMParser().parseFromString(opf, 'application/xml')
    const dc = (tag) => [...x.getElementsByTagNameNS('http://purl.org/dc/elements/1.1/', tag)].map((n) => n.textContent.trim())
    const ids = dc('identifier').map(cleanIsbn).filter(isValidIsbn)
    const b = {
      ...base,
      title: dc('title')[0] || base.title, authors: dc('creator'), publisher: dc('publisher')[0] || '',
      publishedDate: (dc('date')[0] || '').slice(0, 10), language: dc('language')[0] || '',
      description: (dc('description')[0] || '').replace(/<[^>]+>/g, ''), genre: dc('subject')[0] || '',
      isbn: ids[0] ? to13(ids[0]) : '',
    }
    const coverId = x.querySelector('meta[name="cover"]')?.getAttribute('content')
    const items = [...x.getElementsByTagName('item')]
    const item = items.find((i) => i.getAttribute('id') === coverId) || items.find((i) => /cover-image/.test(i.getAttribute('properties') || '')) || items.find((i) => /cover/i.test(i.getAttribute('href') || '') && /image/.test(i.getAttribute('media-type') || ''))
    if (item) {
      const dir = opfPath.includes('/') ? opfPath.replace(/[^/]+$/, '') : ''
      const img = zip.file(decodeURIComponent(dir + item.getAttribute('href')))
      // A cover that cannot be read must not lose the rest of the metadata.
      try { if (img) b.cover = await shrinkImage(new Blob([await img.async('uint8array')], { type: item.getAttribute('media-type') })) } catch (e) { console.warn('EPUB cover', e) }
    }
    return b
  } catch (e) {
    console.warn('EPUB', e)
    return base
  }
}

// Shrinks an image into a compressed thumbnail (AVIF/WebP/JPEG) data URL, to store and sync it.
export async function shrinkImage(blob, max = 300) {
  const { compressImage } = await import('../covers')
  const small = await compressImage(blob, max)
  return new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(small) })
}

// ---------- Writing ----------
const COLS = [
  ['id', 'id'], ['title', 'title'], ['subtitle', 'subtitle'], ['authors', 'authors'], ['series', 'series'], ['seriesNumber', 'series_number'],
  ['isbn', 'isbn'], ['publisher', 'publisher'], ['publishedDate', 'published_date'], ['pages', 'pages'], ['format', 'format'],
  ['genre', 'genre'], ['language', 'language'], ['location', 'location'], ['price', 'price'], ['rating', 'rating'], ['read', 'read'],
  ['readStart', 'read_start'], ['readEnd', 'read_end'], ['signed', 'signed'], ['loanedTo', 'loaned_to'], ['shelves', 'shelves'],
  ['description', 'description'], ['notes', 'notes'], ['cover', 'cover'], ['addedAt', 'date_added'],
]
export function booksToRows(books) {
  return books.map((b) => Object.fromEntries(COLS.map(([k, col]) => {
    let v = b[k]
    if (k === 'authors') v = (v || []).join('; ')
    else if (k === 'shelves') v = (v || []).join('; ')
    else if (k === 'read' || k === 'signed') v = v ? 1 : 0
    else if (k === 'addedAt') v = v ? new Date(v).toISOString().slice(0, 10) : ''
    else if (k === 'cover' && String(v || '').startsWith('data:')) v = ''
    return [col, v ?? '']
  })))
}

// Export format of the original Book Catalogue (columns estimated from its public CSV export).
export function booksToBookCatalogue(books) {
  return books.map((b, i) => ({
    _id: i + 1,
    author_details: (b.authors || []).map((a) => { const p = a.trim().split(' '); return p.length > 1 ? `${p.slice(-1)[0]}, ${p.slice(0, -1).join(' ')}` : a }).join('|'),
    title: b.title, isbn: b.isbn, publisher: b.publisher, date_published: b.publishedDate, rating: b.rating,
    bookshelf: (b.shelves || []).join(';'), read: b.read ? 1 : 0,
    series_details: b.series ? `${b.series}${b.seriesNumber ? ` (${b.seriesNumber})` : ''}` : '',
    pages: b.pages, notes: b.notes, list_price: b.price, anthology: b.anthology?.length ? 1 : 0, location: b.location,
    read_start: b.readStart, read_end: b.readEnd, format: b.format, signed: b.signed ? 1 : 0, loaned_to: b.loanedTo,
    anthology_titles: (b.anthology || []).join('|'), description: b.description, genre: b.genre, language: b.language,
    date_added: b.addedAt ? new Date(b.addedAt).toISOString().slice(0, 19).replace('T', ' ') : '', book_uuid: b.id,
  }))
}

export function booksToCalibre(books) {
  return books.map((b) => ({
    title: b.title, authors: (b.authors || []).join(' & '), isbn: b.isbn, publisher: b.publisher, pubdate: b.publishedDate,
    series: b.series, series_index: b.seriesNumber, tags: [b.genre, ...(b.shelves || [])].filter(Boolean).join(', '),
    comments: b.description, rating: b.rating ? b.rating * 2 : '', languages: b.language, identifiers: b.isbn ? `isbn:${b.isbn}` : '',
  }))
}

// Website: blob URL + <a download>. Android app: system "save as" picker through the FileSaver plugin,
// streamed in small base64 chunks (bounded memory, any size). The result is announced with an 'app-toast' event.
const FileSaver = registerPlugin('FileSaver')
const CHUNK = 3 * 1024 * 1024 // multiple of 3: every chunk is valid base64 on its own
const toast = (message) => window.dispatchEvent(new CustomEvent('app-toast', { detail: message }))
const blobToB64 = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader()
  r.onload = () => resolve(String(r.result).slice(String(r.result).indexOf(',') + 1))
  r.onerror = () => reject(r.error)
  r.readAsDataURL(blob)
})

async function saveNative(name, blob, type) {
  let opened = false
  try {
    const { cancelled } = await FileSaver.open({ name, mime: blob.type || type })
    if (cancelled) return
    opened = true
    for (let i = 0; i < blob.size; i += CHUNK) await FileSaver.write({ data: await blobToB64(blob.slice(i, i + CHUNK)) })
    await FileSaver.close()
    toast(tx("Saved"))
  } catch (e) {
    if (opened) await FileSaver.close({ abort: true }).catch(() => {})
    toast(tx("Could not save the file: {0}", [e?.message || e]))
  }
}

export function download(name, data, type = 'text/plain') {
  const blob = data instanceof Blob ? data : new Blob([data], { type })
  if (Capacitor.isNativePlatform()) return saveNative(name, blob, type)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.appendChild(a)
  a.click()
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove() }, 1000)
}

export const toCsv = (rows) => '﻿' + Papa.unparse(rows)

export async function toSheet(rows, bookType = 'xlsx') {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Books')
  const out = XLSX.write(wb, { bookType, type: 'array' })
  return new Blob([out], { type: bookType === 'ods' ? 'application/vnd.oasis.opendocument.spreadsheet' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

export async function toSqlite(books) {
  const SQL = await sqlite()
  const d = new SQL.Database()
  const rows = booksToRows(books)
  const cols = Object.keys(rows[0] || Object.fromEntries(COLS.map(([, c]) => [c, ''])))
  d.run(`CREATE TABLE books (${cols.map((c) => `"${c}" TEXT`).join(', ')})`)
  const st = d.prepare(`INSERT INTO books VALUES (${cols.map(() => '?').join(',')})`)
  for (const r of rows) st.run(cols.map((c) => String(r[c] ?? '')))
  st.free()
  const out = d.export()
  d.close()
  return new Blob([out], { type: 'application/x-sqlite3' })
}

export async function ebooksZip(books, getFile) {
  const JSZip = (await import('jszip')).default
  const zip = new JSZip()
  for (const b of books) {
    const f = await getFile(b.id)
    if (f?.blob) zip.file(f.name || `${b.title}.epub`, f.blob)
  }
  return zip.generateAsync({ type: 'blob' })
}

export const newId = uid
