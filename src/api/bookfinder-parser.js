import { cleanIsbn, isValidIsbn, to13 } from '../isbn.js'

// BookFinder embeds ordinary React Flight JSON records in HTML. Read the data only:
// no scripts are executed, and no Next build/chunk identifier is assumed here.
const ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', ccedil: 'ç', ocirc: 'ô', ugrave: 'ù', oelig: 'œ' }
function decode(s) {
  return String(s ?? '').replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (whole, entity) => {
    if (entity[0] !== '#') return ENTITIES[entity.toLowerCase()] ?? whole
    const n = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1))
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : whole
  })
}
const plain = (s) => decode(String(s ?? '').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '').replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim()
const norm = (s) => plain(s).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/œ/g, 'oe').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const isbn13 = (s) => { const c = cleanIsbn(s); return isValidIsbn(c) ? to13(c) : '' }
const language = (s) => ({ fr: 'fr', fra: 'fr', fre: 'fr', french: 'fr', francais: 'fr', en: 'en', eng: 'en', english: 'en', anglais: 'en', de: 'de', deu: 'de', ger: 'de', german: 'de', deutsch: 'de', allemand: 'de', es: 'es', spa: 'es', spanish: 'es', espanol: 'es', espagnol: 'es', it: 'it', ita: 'it', italian: 'it', italiano: 'it', italien: 'it', nl: 'nl', dut: 'nl', nld: 'nl', dutch: 'nl', neerlandais: 'nl', pt: 'pt', por: 'pt', portuguese: 'pt', portugais: 'pt' }[norm(s)] || '')

function attributes(s) {
  const out = {}
  for (const m of s.matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) out[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? '')
  return out
}

// Small inert tree for the microdata fallback (also works in Node without DOMParser).
function htmlTree(html) {
  const root = { tag: 'root', attrs: {}, children: [] }, stack = [root]
  const input = html.replace(/<!--[^]*?-->/g, '').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
  const tags = /<(\/?)([a-z][\w:-]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi
  let end = 0
  for (const m of input.matchAll(tags)) {
    if (m.index > end) stack.at(-1).children.push(decode(input.slice(end, m.index)))
    end = m.index + m[0].length
    const tag = m[2].toLowerCase()
    if (m[1]) {
      for (let i = stack.length - 1; i > 0; i--) if (stack[i].tag === tag) { stack.length = i; break }
      continue
    }
    const node = { tag, attrs: attributes(m[3]), children: [] }
    stack.at(-1).children.push(node)
    if (!/^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/.test(tag) && !/\/\s*$/.test(m[3]) && stack.length < 100) stack.push(node)
  }
  return root
}

function reactNodes(value, depth = 0) {
  if (depth > 80 || value == null) return []
  if (!Array.isArray(value)) return typeof value === 'string' || typeof value === 'number' ? (String(value).startsWith('$') ? [] : [String(value)]) : []
  if (value[0] !== '$' || typeof value[1] !== 'string' || !value[3] || typeof value[3] !== 'object') return value.flatMap((v) => reactNodes(v, depth + 1))
  const props = value[3]
  const attrs = Object.fromEntries(Object.entries(props).filter(([k, v]) => k !== 'children' && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')).map(([k, v]) => [k.toLowerCase(), v]))
  const children = reactNodes(props.children, depth + 1)
  if (typeof props.dangerouslySetInnerHTML?.__html === 'string') children.push(plain(props.dangerouslySetInnerHTML.__html))
  return [{ tag: value[1].toLowerCase(), attrs, children }]
}

function nodes(root) {
  const out = [], stack = [root]
  while (stack.length) {
    const node = stack.pop()
    if (!node || typeof node !== 'object') continue
    out.push(node)
    if (node.children) for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i])
  }
  return out
}
function text(node, depth = 0) {
  if (depth > 80) return ''
  if (typeof node === 'string') return node
  return (node?.children || []).map((n) => text(n, depth + 1)).join('')
}
const valueOf = (node) => plain(node.attrs.content ?? text(node))
const isBook = (node) => /(?:^|\s)https?:\/\/schema\.org\/Book(?:\s|$)/i.test(node.attrs.itemtype || '')

function microdata(book) {
  const rec = {}, authors = []
  const fields = { isbn: 'isbn', name: 'title', publisher: 'publisher', datepublished: 'publishedDate', numberofpages: 'pages', bookformat: 'format', inlanguage: 'language', description: 'description' }
  for (const node of nodes(book)) {
    const prop = String(node.attrs.itemprop || '').toLowerCase()
    if (prop === 'author') { const v = valueOf(node); if (v) authors.push(v) }
    else if (Object.hasOwn(fields, prop)) { const v = valueOf(node); if (v && !rec[fields[prop]]) rec[fields[prop]] = v }
  }
  if (authors.length) rec.authors = [...new Set(authors)]
  return rec
}

function headerFields(root, title) {
  const all = nodes(root)
  // The actual page places its metadata in the section containing the book heading.
  const section = all.find((n) => n.tag === 'section' && nodes(n).some((c) => c.tag === 'h1' && norm(text(c)) === norm(title)))
  const rec = {}
  for (const row of nodes(section || root)) {
    if (!['div', 'p', 'li', 'dd'].includes(row.tag)) continue
    const children = row.children.filter((c) => c && typeof c === 'object')
    const label = children[0]
    if (!label || label.tag !== 'span') continue
    const key = norm(text(label)), value = plain(row.children.slice(row.children.indexOf(label) + 1).map((c) => text(c)).join(''))
    if (!value) continue
    if (['editeur', 'publisher', 'verlag', 'editorial', 'editore'].includes(key)) {
      const date = value.match(/(?:,\s*)?(\d{4}(?:-\d{2}(?:-\d{2})?)?)\s*$/)
      rec.publisher ||= date ? value.slice(0, date.index).replace(/[,\s]+$/, '') : value
      if (date) rec.publishedDate ||= date[1]
    } else if (['edition', 'binding', 'format', 'einband', 'reliure'].includes(key)) rec.format ||= value
    else if (['langue', 'language', 'sprache', 'idioma', 'lingua'].includes(key)) rec.language ||= language(value)
  }
  return rec
}

function flightRecords(input) {
  let flight = input
  if (/^\s*</.test(input)) {
    const parts = []
    for (const script of input.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)) {
      const push = script[1].match(/\bself\.__next_f\.push\(([\s\S]*)\)\s*;?\s*$/)
      if (!push) continue
      try { const data = JSON.parse(push[1]); if (data[0] === 1 && typeof data[1] === 'string') parts.push(data[1]) } catch { /* not a data chunk */ }
    }
    flight = parts.join('')
  }
  const records = []
  for (const line of flight.split('\n')) {
    const match = line.match(/^[\da-f]+:([\[{"][\s\S]*)$/i)
    if (!match) continue
    try { records.push(JSON.parse(match[1])) } catch { /* module references, text chunks and partial records are not metadata */ }
  }
  return records
}

export function parseBookFinder(payload, rawIsbn) {
  const isbn = isbn13(rawIsbn)
  if (!isbn || typeof payload !== 'string' || !payload.trim()) return null
  if (payload.trimStart().startsWith('{')) {
    try {
      const data = JSON.parse(payload)
      if (data?.isbn !== isbn || data.source !== 'bookfinder' || typeof data.title !== 'string' || !data.title.trim()) return null
      const out = {}
      for (const key of ['title', 'subtitle', 'publisher', 'publishedDate', 'pages', 'format', 'language', 'genre', 'description']) {
        if (typeof data[key] === 'string' || typeof data[key] === 'number') out[key] = plain(data[key])
      }
      if (Array.isArray(data.authors)) out.authors = [...new Set(data.authors.filter((a) => typeof a === 'string').map(plain).filter(Boolean))]
      const cover = `https://pictures.abebooks.com/isbn/${isbn}.jpg`
      return { ...out, isbn, source: 'bookfinder', sourceId: isbn, cover, covers: [cover] }
    } catch { return null }
  }
  const roots = [], offers = []
  for (const record of flightRecords(payload)) {
    const children = reactNodes(record)
    if (children.length) roots.push({ tag: 'root', attrs: {}, children })
    const stack = [record]
    while (stack.length) {
      const item = stack.pop()
      if (!item || typeof item !== 'object') continue
      if (item.searchResults && typeof item.searchResults === 'object') {
        for (const key of ['newOffers', 'usedOffers', 'rentalOffers', 'allOffers']) if (Array.isArray(item.searchResults[key])) offers.push(...item.searchResults[key])
      }
      for (const v of Object.values(item)) if (v && typeof v === 'object') stack.push(v)
    }
  }
  if (/^\s*</.test(payload)) roots.push(htmlTree(payload))
  let rec = null, header = null, hasBook = false
  for (const root of roots) {
    for (const book of nodes(root).filter(isBook)) {
      hasBook = true
      const candidate = microdata(book)
      if (isbn13(candidate.isbn) !== isbn) continue
      if (!rec) { rec = candidate; header = root }
    }
  }
  if (hasBook && !rec) return null
  const exact = offers.filter((offer) => offer && isbn13(offer.isbn13) === isbn && plain(offer.title))
  if (!rec) {
    if (!exact.length) return null
    rec = { isbn, title: plain(exact[0].title) }
  }
  if (!rec.title) return null
  if (header) rec = { ...headerFields(header, rec.title), ...rec }
  if (rec.language) rec.language = language(rec.language)
  const matching = exact.filter((offer) => norm(offer.title) === norm(rec.title))
  for (const offer of matching) {
    rec.publisher ||= plain(offer.publisher)
    rec.publishedDate ||= plain(offer.publicationDateText).match(/^\d{4}-\d{2}-\d{2}/)?.[0] || (/^\d{4}$/.test(String(offer.publicationYear)) ? String(offer.publicationYear) : '')
    rec.format ||= plain(offer.bindingText)
    rec.language ||= language(offer.language)
    if (!rec.authors?.length && plain(offer.authors)) rec.authors = [plain(offer.authors)]
    if (!rec.pages) {
      const pages = plain(offer.description).match(/\bpages?\s*[:.]?\s*(\d{1,5})\b/i) || plain(offer.description).match(/\b(\d{1,5})\s*(?:pages?|pp?\.)\b/i)
      if (pages && Number(pages[1]) > 0 && Number(pages[1]) < 20000) rec.pages = pages[1]
    }
  }
  if (rec.language) rec.language = language(rec.language)
  if (rec.pages && !(Number(rec.pages) > 0 && Number(rec.pages) < 20000)) delete rec.pages
  const cover = `https://pictures.abebooks.com/isbn/${isbn}.jpg`
  return Object.fromEntries(Object.entries({ ...rec, isbn, cover, covers: [cover], source: 'bookfinder', sourceId: isbn }).filter(([, value]) => value != null && value !== ''))
}
