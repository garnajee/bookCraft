// Sync: the whole library fits in a compressed (gzip) file in the creator’s cloud.
// Merged book by book (the most recent record wins); personal data (read, rating…) and the member list
// are merged user by user, so nobody overwrites anyone else’s.
import { db, now, EMPTY_BOOK, memberEntry, getCurrentLibraryId, setCurrentLibraryId } from '../db'
import { me } from '../profile'
import { getProvider, isConnected } from './providers'
import { notify } from '../notifications'
import { tx } from '../i18n'
import { publicFollowers } from './invitations'
import { mergeMembers } from './members'
export { makeInvite, readInvite, syncFileName } from './invitations'
import { syncFileName } from './invitations'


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
// Only filled-in fields are sent (smaller file); they are completed again when reading.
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
const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v)
const sameJson = (a, b) => JSON.stringify(canon(a ?? null)) === JSON.stringify(canon(b ?? null))
const sameBook = (a, b) => a && (a.updatedAt || 0) === (b.updatedAt || 0) && JSON.stringify(a.userData || {}) === JSON.stringify(b.userData || {})

function libraryMeta(lib) {
  const { id, name, color, shelves, followers, owner, members, updatedAt, createdAt } = lib
  return { id, name, color, shelves, followers: publicFollowers(followers), owner, members, updatedAt, createdAt }
}

const pendingSync = new Map()
export function syncLibrary(libId, { fresh = false } = {}) {
  if (fresh && pendingSync.has(libId)) return pendingSync.get(libId).catch(() => {}).then(() => syncLibrary(libId))
  if (!pendingSync.has(libId)) {
    const task = syncOneLibrary(libId).finally(() => pendingSync.delete(libId))
    pendingSync.set(libId, task)
  }
  return pendingSync.get(libId)
}

async function syncOneLibrary(libId) {
  const lib = await db.libraries.get(libId)
  if (!lib?.sync?.provider) return { skipped: true }
  const s = lib.sync
  if (!s.creds && !isConnected(s.provider)) {
    setStatus(libId, { state: 'auth', message: tx("Cloud account disconnected") })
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
      if (remoteData && (remoteData.app !== 'bibliotheque' || remoteData.library?.id !== libId || !Array.isArray(remoteData.books)))
        throw new Error(tx('This invitation does not match the shared library.'))
      if (lib.role === 'follower' && !remoteData)
        throw Object.assign(new Error(tx('Shared access is unavailable: it may be paused, revoked or expired.')), { access: true })
      const current = await db.libraries.get(libId)
      if (!current?.sync || current.sync.provider !== s.provider || !sameJson(current.sync.creds, s.creds) || !sameJson(current.sync.folder, s.folder)) return { skipped: true }
      const members = mergeMembers(remoteData?.library?.members, current.members)
      if (members[me()]?.removedAt)
        throw Object.assign(new Error(tx('An owner removed your membership from this library.')), { access: true, membership: members })
      const localBooks = await db.books.where('libraryId').equals(libId).toArray()
      const remoteBooks = (remoteData?.books || []).map((b) => expand(b, libId))
      const readOnly = current.role === 'follower' && (s.accessRole === 'read' || (!s.accessRole && current.readOnly))
      const localById = new Map(localBooks.map((b) => [b.id, b]))
      // Read-only followers receive the owner's records and keep their own ratings
      // locally; they never upload the database or resurrect missing remote files.
      const merged = readOnly ? remoteBooks.map((b) => ({ ...b, userData: mergeMaps(b.userData, localById.get(b.id)?.userData) })) : mergeBooks(localBooks, remoteBooks)

      // Library metadata: the most recent wins, members merged one by one.
      let meta = libraryMeta(current)
      const rl = remoteData?.library
      if (rl && (rl.updatedAt || 0) > (current.updatedAt || 0)) meta = { ...meta, ...rl, id: libId }
      meta.followers = publicFollowers(current.role === 'follower' ? rl?.followers : current.followers)
      // Same creation date on every device (the earliest), otherwise each device rewrites the file in turn.
      const created = [current.createdAt, rl?.createdAt].filter(Boolean)
      if (created.length) meta.createdAt = Math.min(...created)
      meta.members = members
      const mine = memberEntry(members[me()]?.role || (current.role === 'follower' ? 'follower' : 'owner'))
      if (!meta.members[me()] || meta.members[me()].pseudo !== mine.pseudo || meta.members[me()].role !== mine.role) meta.members[me()] = mine

      const before = new Set(localBooks.map((b) => b.id))
      const payload = { app: 'bibliotheque', version: 2, savedAt: now(), library: meta, books: merged.map(compact) }
      // Nothing new for the remote file: no compression and no upload (saves data and battery).
      const remoteById = new Map(remoteBooks.map((b) => [b.id, b]))
      const upToDate = !!remoteData && remoteBooks.length === merged.length && sameJson(meta, libraryMeta({ ...rl, id: libId })) &&
        merged.every((b) => sameBook(remoteById.get(b.id), b))
      try {
        const w = readOnly || upToDate ? { file, etag: remote?.etag } : await p.write(s.folder, name, await gzip(JSON.stringify(payload)), { file, etag: remote?.etag })
        await db.transaction('rw', db.books, db.libraries, async () => {
          const latest = await db.libraries.get(libId)
          if (!latest || latest.sync?.provider !== s.provider || !sameJson(latest.sync?.creds, s.creds) || !sameJson(latest.sync?.folder, s.folder)) return
          const newest = await db.books.where('libraryId').equals(libId).toArray()
          const byId = new Map(newest.map((b) => [b.id, b]))
          const safe = readOnly ? merged.map((b) => ({ ...b, userData: mergeMaps(b.userData, byId.get(b.id)?.userData) })) : mergeBooks(newest, merged)
          const changed = safe.filter((b) => !sameBook(byId.get(b.id), b))
          if (changed.length) await db.books.bulkPut(changed)
          const applied = latest.updatedAt > current.updatedAt ? { ...meta, ...libraryMeta(latest), members: mergeMembers(meta.members, latest.members) } : meta
          await db.libraries.update(libId, {
            name: applied.name, color: applied.color, shelves: applied.shelves || [],
            followers: current.role === 'follower' ? meta.followers : publicFollowers(latest.followers),
            owner: applied.owner, members: applied.members, updatedAt: applied.updatedAt, createdAt: applied.createdAt,
            ...(current.role === 'follower' ? { readOnly } : {}),
            sync: { ...latest.sync, file: w.file, fileName: name, etag: w.etag, lastSync: now(), accessBlocked: false },
          })
        })
        const added = merged.filter((b) => !before.has(b.id) && !b.deleted).length
        if (added && current.sync.lastSync) {
          notify({ title: tx("{0} new book(s) in “{1}”", [added, meta.name]), body: tx("Added from another device or by a member."), kind: 'sync', link: '/' })
        }
        result = { pulled: added, total: merged.filter((b) => !b.deleted).length }
        break
      } catch (e) {
        if (e.conflict && attempt < 3) { file = s.file || null; continue }
        throw e
      }
    }
    setStatus(libId, { state: 'ok', message: tx("Synced") })
    return result
  } catch (e) {
    if (e.access && (lib.role === 'follower' || e.membership)) {
      const latest = await db.libraries.get(libId)
      if (latest && sameJson(latest.sync?.creds, s.creds)) await db.libraries.update(libId, {
        readOnly: true, ...(e.membership ? { role: 'follower', members: mergeMembers(latest.members, e.membership) } : {}),
        sync: { ...latest.sync, accessBlocked: true },
      })
    }
    setStatus(libId, { state: e.access ? 'blocked' : e.auth ? 'auth' : 'error', message: e.message })
    if (e.auth) notify({ id: `auth:${libId}:${new Date().toDateString()}`, title: tx("Cloud sign-in needed again"), body: tx("The library “{0}” can no longer sync: reconnect your account in Settings.", [lib.name]), kind: 'error', link: '/settings' })
    throw e
  }
}

// Automatic sync: after each change, at startup and every 5 minutes.
const timers = {}
export function startAutoSync() {
  const schedule = (libId, delay = 4000) => {
    clearTimeout(timers[libId])
    timers[libId] = setTimeout(async () => {
      const lib = await db.libraries.get(libId)
      // Repeated refused credentials trigger Nextcloud's IP-based protection.
      // The recipient explicitly retries with Sync now after the owner resumes access.
      if (lib?.sync?.provider && !lib.sync.accessBlocked) await syncLibrary(libId).catch(() => {})
    }, delay)
  }
  window.addEventListener('library-changed', (e) => e.detail && schedule(e.detail))
  // Never in the background; when coming back to the foreground, only if the last sync is older than 2 minutes.
  const all = async (minAge = 0) => {
    if (!navigator.onLine || document.visibilityState === 'hidden') return
    for (const l of await db.libraries.toArray()) if (l.sync?.provider && !l.sync.accessBlocked && Date.now() - (l.sync.lastSync || 0) >= minAge) schedule(l.id, 500)
  }
  window.addEventListener('online', () => all())
  window.addEventListener('profile', () => all())
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && all(120e3))
  setInterval(() => all(240e3), 5 * 60 * 1000)
  all()
}

// --- Existing library in the chosen folder (before the first sync) ---
// Sync files of other libraries found in the folder (never the library's own file, never backups),
// with what is needed to present them: library name, number of books, save date.
export async function findExistingLibraries(lib, providerId, folder) {
  const p = getProvider(providerId)
  const items = await p.list(folder)
  if (items.some((i) => !i.isFolder && i.name === syncFileName(lib))) return []
  const out = []
  for (const f of items.filter((i) => !i.isFolder && /^bibliotheque-.*\.json(\.gz)?$/i.test(i.name) && !/\.backup-/.test(i.name))) {
    try {
      const data = await decodeSyncFile((await p.read(f))?.bytes)
      const L = data?.library
      if (data?.app !== 'bibliotheque' || !L?.id || L.id === lib.id || await db.libraries.get(L.id)) continue
      out.push({ file: f, name: f.name, libName: L.name || '', owner: L.owner || '', id: L.id, books: (data.books || []).filter((b) => !b.deleted).length, savedAt: data.savedAt || 0 })
    } catch { /* not a readable library file: ignored */ }
  }
  return out
}

// "Use this library": the local library takes the id of the remote one (so the file name, invitation codes and
// the other devices keep working). Local books are kept and merged into it by the next sync; local shelves are added.
export async function adoptExistingLibrary(localId, providerId, folder, cand, account = '') {
  const p = getProvider(providerId)
  const data = await decodeSyncFile((await p.read(cand.file))?.bytes)
  const L = data?.library
  if (data?.app !== 'bibliotheque' || !L?.id) throw new Error(tx("This file is not a library"))
  if (await db.libraries.get(L.id)) throw new Error(tx("This library is already on this device"))
  const local = await db.libraries.get(localId)
  const hasBooks = (await db.books.where('libraryId').equals(localId).count()) > 0
  const remoteShelves = L.shelves || []
  const shelves = hasBooks ? [...new Set([...remoteShelves, ...(local.shelves || [])])] : remoteShelves
  const mine = !L.owner || L.owner === account
  await db.transaction('rw', db.books, db.libraries, async () => {
    await db.books.where('libraryId').equals(localId).modify({ libraryId: L.id })
    await db.libraries.delete(localId)
    await db.libraries.put({
      ...local, ...L, id: L.id, role: mine ? 'owner' : 'follower', owner: L.owner || account, followers: L.followers || [], shelves,
      members: mergeMembers(L.members, local.members),
      // 0: the remote description wins at the next sync, unless local shelves were added.
      updatedAt: shelves.length !== remoteShelves.length ? now() : 0,
      sync: { ...local.sync, provider: providerId, folder, file: cand.file, fileName: cand.name, etag: '', lastSync: 0 },
    })
  })
  if (getCurrentLibraryId() === localId) setCurrentLibraryId(L.id)
  await syncLibrary(L.id)
  return L.id
}

// "Start fresh": the old file is renamed as a backup (default) or deleted.
export async function retireSyncFile(providerId, cand, { remove = false } = {}) {
  const p = getProvider(providerId)
  if (remove) return p.remove(cand.file)
  const d = new Date(), z = (n) => String(n).padStart(2, '0')
  const stamp = `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}`
  return p.rename(cand.file, cand.name.replace(/(\.json(\.gz)?)$/i, `.backup-${stamp}$1`))
}
