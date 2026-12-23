// Cover cache: every image is verified (no 404 error, no empty image), reduced,
// recompressed (AVIF if the browser can encode it, otherwise WebP, otherwise JPEG) and kept in a
// size-limited store: the least recently seen images are deleted first.
import { db } from './db'
import { cfg, getSettings } from './config'
import { isNative, nativeGetBlob } from './platform'

const MAX_W = 300
const MISS_TTL = 7 * 24 * 3600 * 1000
export const cacheLimitBytes = () => (Number(getSettings().coverCacheMB) || 40) * 1024 * 1024

const objectUrls = new Map() // original url -> blob: URL (memory)
const inflight = new Map()

let typeP
function encodeType() {
  typeP ||= (async () => {
    const c = document.createElement('canvas')
    c.width = c.height = 2
    for (const t of ['image/avif', 'image/webp']) {
      const b = await new Promise((r) => c.toBlob(r, t, 0.5))
      if (b?.type === t) return t
    }
    return 'image/jpeg'
  })()
  return typeP
}
export const coverFormat = () => encodeType().then((t) => t.split('/')[1].toUpperCase())

// Hosts without CORS (Google Books): Docker server relay if present.
function proxied(url) {
  const proxy = cfg('imgProxy')
  if (!proxy) return null
  const u = new URL(url)
  if (!/^(books\.google\.[a-z.]+|books\.googleusercontent\.com|pictures\.abebooks\.com|covers\.openlibrary\.org|archive\.org|[a-z0-9-]+\.archive\.org)$/.test(u.host)) return null
  return `${proxy.replace(/\/$/, '')}/${u.host}${u.pathname}${u.search}`
}

class Missing extends Error {}

async function download(url) {
  try {
    const r = await fetch(url, { mode: 'cors', credentials: 'omit' })
    if (r.status === 404 || r.status === 410) throw new Missing()
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    return await r.blob()
  } catch (e) {
    if (e instanceof Missing) throw e
    if (isNative()) { const b = await nativeGetBlob(url); if (!b) throw new Missing(); return b }
    const p = proxied(url)
    if (p) {
      const r = await fetch(p)
      if (r.status === 404) throw new Missing()
      if (r.ok) return r.blob()
    }
    return null // CORS: we can only check the image directly
  }
}

function loadImage(src) {
  return new Promise((res, rej) => {
    const i = new Image()
    i.referrerPolicy = 'no-referrer'
    i.onload = () => res(i)
    i.onerror = () => rej(new Error('unreadable image'))
    i.src = src
  })
}

// An “empty” cover (1-pixel image, “no image” logo) is rejected.
const tooSmall = (w, h) => w < 40 || h < 50

export async function compressImage(blob, maxW = MAX_W) {
  const bmp = await createImageBitmap(blob)
  if (tooSmall(bmp.width, bmp.height)) { bmp.close?.(); throw new Missing() }
  const k = Math.min(1, maxW / bmp.width)
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k)
  c.height = Math.round(bmp.height * k)
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close?.()
  const type = await encodeType()
  const out = await new Promise((r) => c.toBlob(r, type, type === 'image/jpeg' ? 0.8 : 0.6))
  return out && out.size < blob.size ? out : blob
}

let writes = 0
async function evict() {
  const limit = cacheLimitBytes()
  const all = await db.covers.orderBy('lastUsed').toArray()
  let total = all.reduce((a, c) => a + (c.size || 0), 0)
  const drop = []
  for (const c of all) {
    if (total <= limit * 0.9) break
    if (c.blob) { total -= c.size; drop.push(c.key) }
  }
  // Expired “not found” entries are purged too.
  for (const c of all) if (c.missing && Date.now() - c.lastUsed > MISS_TTL) drop.push(c.key)
  if (drop.length) {
    await db.covers.bulkDelete(drop)
    for (const k of drop) { const u = objectUrls.get(k); if (u) { URL.revokeObjectURL(u); objectUrls.delete(k) } }
  }
}

// Returns a verified displayable address, or null if the image does not exist.
export function getCover(url) {
  if (!url) return Promise.resolve(null)
  if (url.startsWith('data:') || url.startsWith('blob:')) return Promise.resolve(url)
  if (objectUrls.has(url)) return Promise.resolve(objectUrls.get(url))
  if (inflight.has(url)) return inflight.get(url)
  const p = (async () => {
    const cached = await db.covers.get(url)
    if (cached?.missing && Date.now() - cached.lastUsed < MISS_TTL) return null
    if (cached?.blob) {
      if (Date.now() - cached.lastUsed > 3600e3) db.covers.update(url, { lastUsed: Date.now() })
      const o = URL.createObjectURL(cached.blob)
      objectUrls.set(url, o)
      return o
    }
    if (cached?.direct) return url
    try {
      const blob = await download(url)
      if (!blob) {
        // No CORS and no relay: we only check that the image displays.
        const img = await loadImage(url)
        if (tooSmall(img.naturalWidth, img.naturalHeight)) throw new Missing()
        await db.covers.put({ key: url, direct: true, size: 0, lastUsed: Date.now() })
        return url
      }
      const small = await compressImage(blob)
      await db.covers.put({ key: url, blob: small, size: small.size, lastUsed: Date.now() })
      if (++writes % 15 === 0) evict()
      const o = URL.createObjectURL(small)
      objectUrls.set(url, o)
      return o
    } catch (e) {
      if (e instanceof Missing || /unreadable/.test(e.message)) {
        await db.covers.put({ key: url, missing: true, size: 0, lastUsed: Date.now() })
        return null
      }
      throw e // temporary network error: the caller retries
    }
  })().finally(() => inflight.delete(url))
  inflight.set(url, p)
  return p
}

// Checks an image address (used to validate metadata).
export async function verifyCover(url) {
  try { return !!(await getCover(url)) } catch { return false }
}

export async function cacheStats() {
  const all = await db.covers.toArray()
  return { count: all.filter((c) => c.blob).length, bytes: all.reduce((a, c) => a + (c.size || 0), 0) }
}
export async function clearCoverCache() {
  await db.covers.clear()
  for (const u of objectUrls.values()) URL.revokeObjectURL(u)
  objectUrls.clear()
}
export { evict as trimCoverCache }

// Cover already on the device (memory or IndexedDB), without any network request.
export async function cachedCover(url) {
  if (!url) return null
  if (url.startsWith('data:') || url.startsWith('blob:')) return url
  if (objectUrls.has(url)) return objectUrls.get(url)
  const c = await db.covers.get(url).catch(() => null)
  if (!c?.blob) return null
  const o = URL.createObjectURL(c.blob)
  objectUrls.set(url, o)
  return o
}
export const peekCover = (url) => objectUrls.get(url) || null

// Background warm-up, a few at a time, so later displays are instant.
const warmQueue = []
let warming = 0
export function warmCovers(urls) {
  for (const u of urls) if (u && !objectUrls.has(u) && !warmQueue.includes(u)) warmQueue.push(u)
  const next = () => {
    while (warming < 3 && warmQueue.length && navigator.onLine) {
      const u = warmQueue.shift()
      warming++
      getCover(u).catch(() => {}).finally(() => { warming--; next() })
    }
  }
  next()
}
