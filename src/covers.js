// Cache des couvertures : chaque image est vérifiée (pas d'erreur 404 ni d'image vide), réduite,
// recompressée (AVIF si le navigateur sait l'encoder, sinon WebP, sinon JPEG) et gardée dans une
// réserve de taille limitée : les images les moins récemment vues sont effacées en premier.
import { db } from './db'
import { cfg, getSettings } from './config'
import { isNative, nativeGetBlob } from './platform'

const MAX_W = 300
const MISS_TTL = 7 * 24 * 3600 * 1000
export const cacheLimitBytes = () => (Number(getSettings().coverCacheMB) || 40) * 1024 * 1024

const objectUrls = new Map() // url d'origine -> blob: URL (mémoire)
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

// Hôtes sans CORS (Google Books) : relais du serveur Docker si présent.
function proxied(url) {
  const proxy = cfg('imgProxy')
  if (!proxy) return null
  const u = new URL(url)
  if (!/^(books\.google\.[a-z.]+|books\.googleusercontent\.com|covers\.openlibrary\.org|archive\.org|[a-z0-9-]+\.archive\.org)$/.test(u.host)) return null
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
    return null // CORS : on ne peut que vérifier l'image directement
  }
}

function loadImage(src) {
  return new Promise((res, rej) => {
    const i = new Image()
    i.referrerPolicy = 'no-referrer'
    i.onload = () => res(i)
    i.onerror = () => rej(new Error('image illisible'))
    i.src = src
  })
}

// Une couverture « vide » (image d'1 pixel, logo « pas d'image ») est refusée.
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
  // Les entrées « introuvable » expirées sont aussi purgées.
  for (const c of all) if (c.missing && Date.now() - c.lastUsed > MISS_TTL) drop.push(c.key)
  if (drop.length) {
    await db.covers.bulkDelete(drop)
    for (const k of drop) { const u = objectUrls.get(k); if (u) { URL.revokeObjectURL(u); objectUrls.delete(k) } }
  }
}

// Renvoie une adresse affichable vérifiée, ou null si l'image n'existe pas.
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
        // Pas de CORS ni de relais : on vérifie seulement que l'image s'affiche.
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
      if (e instanceof Missing || /illisible/.test(e.message)) {
        await db.covers.put({ key: url, missing: true, size: 0, lastUsed: Date.now() })
        return null
      }
      throw e // erreur réseau passagère : l'appelant réessaie
    }
  })().finally(() => inflight.delete(url))
  inflight.set(url, p)
  return p
}

// Vérifie une adresse d'image (utilisé pour valider les métadonnées).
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
