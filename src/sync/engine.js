// Synchronisation : toute la bibliothèque tient dans un fichier compressé (gzip) sur le cloud du créateur.
// Fusion livre par livre (la fiche la plus récente gagne) ; les données personnelles (lu, note…) et la liste
// des membres sont fusionnées utilisateur par utilisateur, pour que personne n'écrase celles des autres.
import { db, now, EMPTY_BOOK, memberEntry } from '../db'
import { me } from '../profile'
import { getProvider, isConnected } from './providers'
import { notify } from '../notifications'

export const syncFileName = (lib) => `bibliotheque-${lib.id.slice(0, 8)}.json.gz`

const status = {}
export function getSyncStatus(libId) { return status[libId] || { state: 'idle' } }
function setStatus(libId, s) {
  status[libId] = { ...s, at: now() }
  window.dispatchEvent(new CustomEvent('sync-status', { detail: libId }))
}

// ---------- Compression ----------
async function gzip(text) {
  if (typeof CompressionStream === 'undefined') return new TextEncoder().encode(text)
  const s = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))
  return new Uint8Array(await new Response(s).arrayBuffer())
}
export async function decodeSyncFile(bytes) {
  if (!bytes?.length) return null
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
    return JSON.parse(await new Response(s).text())
  }
  return JSON.parse(new TextDecoder().decode(bytes))
}
// Seuls les champs renseignés sont envoyés (fichier plus petit) ; ils sont recomplétés à la lecture.
function compact(b) {
  const out = {}
  for (const [k, v] of Object.entries(b)) {
    if (k === 'libraryId' || k === 'covers') continue
    if (v === '' || v === false || v === 0 || v == null || (Array.isArray(v) && !v.length)) continue
    out[k] = v
  }
  return out
}
const expand = (b, libId) => (b.deleted ? { ...b, libraryId: libId } : { ...EMPTY_BOOK, ...b, libraryId: libId })

// ---------- Fusion ----------
function mergeMaps(a = {}, b = {}) {
  const out = { ...a }
  for (const [k, v] of Object.entries(b)) if (!out[k] || (v?.updatedAt || 0) > (out[k]?.updatedAt || 0)) out[k] = v
  return out
}
export function mergeBooks(local, remote) {
  const map = new Map()
  for (const b of remote) map.set(b.id, b)
  for (const b of local) {
    const r = map.get(b.id)
    if (!r) { map.set(b.id, b); continue }
    const base = (b.updatedAt || 0) >= (r.updatedAt || 0) ? b : r
    const userData = mergeMaps(r.userData, b.userData)
    map.set(b.id, Object.keys(userData).length ? { ...base, userData } : base)
  }
  return [...map.values()]
}
const sameBook = (a, b) => a && (a.updatedAt || 0) === (b.updatedAt || 0) && JSON.stringify(a.userData || {}) === JSON.stringify(b.userData || {})

function libraryMeta(lib) {
  const { id, name, color, shelves, followers, owner, members, updatedAt, createdAt } = lib
  return { id, name, color, shelves, followers, owner, members, updatedAt, createdAt }
}

export async function syncLibrary(libId) {
  const lib = await db.libraries.get(libId)
  if (!lib?.sync?.provider) return { skipped: true }
  const s = lib.sync
  if (!s.creds && !isConnected(s.provider)) {
    setStatus(libId, { state: 'auth', message: 'Compte cloud déconnecté' })
    return { skipped: true }
  }
  setStatus(libId, { state: 'syncing' })
  try {
    const p = getProvider(s.provider, s.creds)
    const name = s.fileName || syncFileName(lib)
    let file = s.file || null
    let result
    for (let attempt = 0; attempt < 4; attempt++) {
      if (!file) file = await p.findFile(s.folder, name)
      const remote = file ? await p.read(file) : null
      const remoteData = remote?.bytes ? await decodeSyncFile(remote.bytes) : null
      const current = await db.libraries.get(libId)
      const localBooks = await db.books.where('libraryId').equals(libId).toArray()
      const remoteBooks = (remoteData?.books || []).map((b) => expand(b, libId))
      const merged = mergeBooks(localBooks, remoteBooks)

      // Métadonnées de la bibliothèque : la plus récente gagne, membres fusionnés un par un.
      let meta = libraryMeta(current)
      const rl = remoteData?.library
      if (rl && (rl.updatedAt || 0) > (current.updatedAt || 0)) meta = { ...meta, ...rl, id: libId }
      meta.members = mergeMaps(rl?.members, current.members)
      const mine = memberEntry(current.role === 'follower' ? 'follower' : 'owner')
      if (!meta.members[me()] || meta.members[me()].pseudo !== mine.pseudo || meta.members[me()].role !== mine.role) meta.members[me()] = mine

      const before = new Set(localBooks.map((b) => b.id))
      const payload = { app: 'bibliotheque', version: 2, savedAt: now(), library: meta, books: merged.map(compact) }
      try {
        const w = await p.write(s.folder, name, await gzip(JSON.stringify(payload)), { file, etag: remote?.etag })
        await db.transaction('rw', db.books, db.libraries, async () => {
          const byId = new Map(localBooks.map((b) => [b.id, b]))
          const changed = merged.filter((b) => !sameBook(byId.get(b.id), b))
          if (changed.length) await db.books.bulkPut(changed)
          await db.libraries.update(libId, {
            name: meta.name, color: meta.color, shelves: meta.shelves || [], followers: meta.followers || [],
            owner: meta.owner, members: meta.members, updatedAt: meta.updatedAt,
            sync: { ...current.sync, file: w.file, fileName: name, etag: w.etag, lastSync: now() },
          })
        })
        const added = merged.filter((b) => !before.has(b.id) && !b.deleted).length
        if (added && current.sync.lastSync) {
          notify({ title: `${added} nouveau(x) livre(s) dans « ${meta.name} »`, body: 'Ajoutés depuis un autre appareil ou par un membre.', kind: 'sync', link: '/' })
        }
        result = { pulled: added, total: merged.filter((b) => !b.deleted).length }
        break
      } catch (e) {
        if (e.conflict && attempt < 3) { file = null; continue }
        throw e
      }
    }
    setStatus(libId, { state: 'ok', message: 'Synchronisé' })
    return result
  } catch (e) {
    console.error(e)
    setStatus(libId, { state: e.auth ? 'auth' : 'error', message: e.message })
    if (e.auth) notify({ id: `auth:${libId}:${new Date().toDateString()}`, title: 'Reconnexion au cloud nécessaire', body: `La bibliothèque « ${lib.name} » ne peut plus se synchroniser : reconnectez votre compte dans Réglages.`, kind: 'error', link: '/reglages' })
    throw e
  }
}

// Synchro automatique : après chaque modification, au démarrage et toutes les 5 minutes.
const timers = {}
export function startAutoSync() {
  const schedule = (libId, delay = 4000) => {
    clearTimeout(timers[libId])
    timers[libId] = setTimeout(() => syncLibrary(libId).catch(() => {}), delay)
  }
  window.addEventListener('library-changed', (e) => e.detail && schedule(e.detail))
  const all = async () => {
    if (!navigator.onLine) return
    for (const l of await db.libraries.toArray()) if (l.sync?.provider) schedule(l.id, 500)
  }
  window.addEventListener('online', all)
  window.addEventListener('profile', all)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && all())
  setInterval(all, 5 * 60 * 1000)
  all()
}

// --- Code d'invitation pour les abonnés ---
export function makeInvite(lib, extra = {}) {
  const s = lib.sync
  const data = {
    v: 1, id: lib.id, name: lib.name, provider: s.provider, fileName: s.fileName || syncFileName(lib),
    folder: s.folder, file: s.file, owner: lib.owner || '', ...extra,
  }
  return 'BIB1.' + btoa(unescape(encodeURIComponent(JSON.stringify(data)))).replace(/=+$/, '')
}
export function readInvite(code) {
  const raw = code.trim().replace(/^BIB1\./, '')
  return JSON.parse(decodeURIComponent(escape(atob(raw))))
}
