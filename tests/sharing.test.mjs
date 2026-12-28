import test, { before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const values = new Map(), libraries = new Map(), books = new Map(), shares = new Map()
const originals = Object.fromEntries(['localStorage', 'window', 'document'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]))
const originalFetch = globalThis.fetch
let vite, providers, sharing, engine, invitations, database, remote, puts, failDelete, failRead, onWrite, conflicts
const clone = (x) => x == null ? x : structuredClone(x)
const libId = 'sharing-test-library'
const ownerCreds = { url: 'https://cloud.example.test/nextcloud/remote.php/dav/files/owner/', user: 'owner', password: 'owner-private-password' }
const success = (data = []) => Response.json({ ocs: { meta: { statuscode: 200 }, data } })

before(async () => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => values.get(k) || null, setItem: (k,v) => values.set(k,v), removeItem: (k) => values.delete(k) } })
  globalThis.window = new EventTarget()
  globalThis.document = Object.assign(new EventTarget(), { documentElement: {}, visibilityState: 'visible' })
  vite = await createServer({ server: { middlewareMode: true, ws: false }, appType: 'custom' })
  providers = await vite.ssrLoadModule('/src/sync/providers.js')
  sharing = await vite.ssrLoadModule('/src/sync/sharing.js')
  engine = await vite.ssrLoadModule('/src/sync/engine.js')
  invitations = await vite.ssrLoadModule('/src/sync/invitations.js')
  database = await vite.ssrLoadModule('/src/db.js')
  Object.assign(database.db.libraries, {
    get: async (id) => clone(libraries.get(id)), put: async (lib) => libraries.set(lib.id, clone(lib)),
    update: async (id, patch) => libraries.has(id) && libraries.set(id, { ...libraries.get(id), ...clone(patch) }),
    delete: async (id) => libraries.delete(id),
  })
  Object.assign(database.db.books, {
    get: async (id) => clone(books.get(id)), put: async (b) => books.set(b.id, clone(b)),
    bulkPut: async (rows) => rows.forEach((b) => books.set(b.id, clone(b))),
    where: () => ({ equals: (id) => ({ toArray: async () => clone([...books.values()].filter((b) => b.libraryId === id)) }) }),
  })
  database.db.transaction = async (...args) => args.at(-1)()
  database.db.notifications.get = async () => null
  database.db.notifications.put = async () => {}
})
after(async () => {
  await vite?.close()
  globalThis.fetch = originalFetch
  for (const [k,v] of Object.entries(originals)) if (v) Object.defineProperty(globalThis, k, v); else delete globalThis[k]
})
beforeEach(() => {
  values.clear(); libraries.clear(); books.clear(); shares.clear()
  remote = null; puts = 0; failDelete = false; failRead = false; onWrite = null; conflicts = 0
  providers.setDavAccount(ownerCreds)
  libraries.set(libId, { id: libId, name: 'Shared books', role: 'owner', followers: [], shelves: [], createdAt: 1, updatedAt: 1,
    sync: { provider: 'webdav', folder: { path: 'Books' }, fileName: 'bibliotheque-sharing.json.gz', file: null, lastSync: 0 } })
  books.set('one', { id: 'one', libraryId: libId, title: 'A book', updatedAt: 1 })
  globalThis.fetch = async (url, opts = {}) => {
    const u = new URL(url), method = opts.method || 'GET'
    if (u.pathname.includes('/ocs/')) {
      assert.equal(opts.headers.Authorization, 'Basic ' + btoa(ownerCreds.user + ':' + ownerCreds.password))
      const id = u.pathname.match(/\/shares\/([^/]+)$/)?.[1]
      if (method === 'POST') {
        assert.match(opts.body.get('path'), /\/Books\/bibliotheque-sharing.json.gz$/)
        const key = String(shares.size + 1)
        shares.set(key, { password: opts.body.get('password'), permissions: +opts.body.get('permissions'), token: `token-${key}` })
        return success({ id: key, ...shares.get(key) })
      }
      if (method === 'PUT') { shares.get(id).password = opts.body.get('password'); return success() }
      if (method === 'DELETE') {
        if (failDelete === 404) return Response.json({ ocs: { meta: { statuscode: 404, message: 'not found' } } }, { status: 404 })
        if (failDelete) return Response.json({ ocs: { meta: { statuscode: 403, message: 'denied' } } })
        shares.delete(id); return success()
      }
    }
    if (u.pathname.endsWith('/public.php/webdav/')) {
      const [token, password] = atob(opts.headers.Authorization.slice(6)).split(':')
      const access = [...shares.values()].find((s) => s.token === token && s.password === password)
      if (!access || failRead) return new Response('', { status: 401 })
      if (method === 'PUT' && !(access.permissions & 2)) return new Response('', { status: 403 })
    }
    if (method === 'PROPFIND') throw new Error('Tests use a known file reference')
    if (method === 'GET') return remote ? new Response(remote, { headers: { ETag: '"v1"' } }) : new Response('', { status: 404 })
    if (method === 'PUT') {
      puts++
      if (conflicts-- > 0) return new Response('', { status: 412 })
      await onWrite?.(); remote = clone(opts.body)
      return new Response('', { status: 201, headers: { ETag: '"v2"' } })
    }
    throw new Error(`Unexpected request ${method} ${url}`)
  }
  // Avoid PROPFIND for the owner's first upload.
  libraries.get(libId).sync.file = { path: 'Books/bibliotheque-sharing.json.gz', name: 'bibliotheque-sharing.json.gz' }
})

test('QR invitation only contains single-file credentials, never owner credentials or administration state', async () => {
  const code = await sharing.createLibraryAccess(libId, 'Alice', 'write')
  const invite = invitations.readInvite(code)
  assert.equal(invite.publicDav.scope, 'file')
  assert.equal(invite.publicDav.url, 'https://cloud.example.test/nextcloud/public.php/webdav/')
  assert.equal(invite.role, 'write')
  assert.equal(invite.folder, undefined)
  assert.ok(!JSON.stringify(invite).includes(ownerCreds.password))
  await engine.syncLibrary(libId)
  const payload = JSON.stringify(await engine.decodeSyncFile(remote))
  assert.ok(!payload.includes(invite.publicDav.password))
  assert.ok(!payload.includes(invite.publicDav.user))
  assert.ok(!payload.includes('shareLinks'))
})

test('malformed and unrelated QR payloads are rejected before use', () => {
  const good = invitations.makeInvite(libraries.get(libId), { role: 'read' })
  assert.equal(invitations.readInvite(good).role, 'read')
  for (const code of ['', 'not-a-code', good.replace('BIB1.', ''), 'BIB1.bm90IGpzb24=']) assert.throws(() => invitations.readInvite(code))
  for (const extra of [{ role: 'admin' }, { fileName: '../private.json' }, { provider: 'other' }, { publicDav: { url: 'https://evil.test/private', user: 'token' } }])
    assert.throws(() => invitations.readInvite(invitations.makeInvite(libraries.get(libId), extra)))
})

test('pause and resume retain the same QR while leaving other access credentials unchanged', async () => {
  const alice = invitations.readInvite(await sharing.createLibraryAccess(libId, 'Alice'))
  const bob = invitations.readInvite(await sharing.createLibraryAccess(libId, 'Bob'))
  const a = shares.get('1'), b = clone(shares.get('2'))
  await sharing.changeLibraryAccess(libId, alice.accessId, 'pause')
  assert.notEqual(a.password, alice.publicDav.password)
  assert.deepEqual(shares.get('2'), b)
  assert.throws(() => sharing.accessInvite(libraries.get(libId), alice.accessId))
  await sharing.changeLibraryAccess(libId, alice.accessId, 'resume')
  assert.equal(a.password, alice.publicDav.password)
  assert.equal(invitations.readInvite(sharing.accessInvite(libraries.get(libId), bob.accessId)).publicDav.password, bob.publicDav.password)
})

test('server-side revoke failures leave local access intact; successful revoke discards secrets', async () => {
  const invite = invitations.readInvite(await sharing.createLibraryAccess(libId, 'Alice'))
  failDelete = true
  await assert.rejects(() => sharing.changeLibraryAccess(libId, invite.accessId, 'revoke'), /denied/)
  assert.equal(libraries.get(libId).followers[0].state, 'active')
  assert.ok(libraries.get(libId).sync.shareLinks[invite.accessId])
  failDelete = false
  await sharing.changeLibraryAccess(libId, invite.accessId, 'revoke')
  assert.equal(libraries.get(libId).followers[0].state, 'revoked')
  assert.equal(libraries.get(libId).sync.shareLinks[invite.accessId], undefined)
  await sharing.changeLibraryAccess(libId, invite.accessId, 'remove')
  assert.equal(libraries.get(libId).followers.length, 0)
})

test('access management requires the original owner account and accepts an already deleted share', async () => {
  const invite = invitations.readInvite(await sharing.createLibraryAccess(libId, 'Alice'))
  providers.setDavAccount({ ...ownerCreds, user: 'other-owner' })
  await assert.rejects(() => sharing.changeLibraryAccess(libId, invite.accessId, 'revoke'), /Reconnect/)
  assert.equal(libraries.get(libId).followers[0].state, 'active')
  providers.setDavAccount(ownerCreds)
  shares.clear(); failDelete = 404
  await sharing.changeLibraryAccess(libId, invite.accessId, 'revoke')
  assert.equal(libraries.get(libId).followers[0].state, 'revoked')
})

async function follower(role = 'write') {
  const code = await sharing.createLibraryAccess(libId, 'Alice', role)
  const invite = invitations.readInvite(code)
  libraries.clear(); books.clear(); providers.setDavAccount(null)
  await sharing.joinLibrary(code)
  return { code, invite }
}

test('joining a QR works with no cloud account configured', async () => {
  await follower()
  assert.equal(providers.isConnected('webdav'), false)
  assert.equal(libraries.get(libId).role, 'follower')
  assert.equal(books.get('one').title, 'A book')
  assert.equal(libraries.get(libId).sync.file.path, '')
})

test('read-only join and later sync never upload; database mutations are refused', async () => {
  await follower('read')
  const writes = puts
  await engine.syncLibrary(libId)
  assert.equal(puts, writes)
  await assert.rejects(() => database.saveBook({ ...books.get('one'), title: 'No' }), /Read-only/)
  await assert.rejects(() => database.addBooks(libId, [{ title: 'No' }]), /Read-only/)
  await assert.rejects(() => database.deleteBook('one'), /Read-only/)
})

test('blocked access becomes read-only, preserves downloaded books, and recovers on resume', async () => {
  const { invite } = await follower()
  const access = shares.get('1')
  access.password = 'paused-password'
  await assert.rejects(() => engine.syncLibrary(libId))
  assert.equal(libraries.get(libId).sync.accessBlocked, true)
  assert.equal(libraries.get(libId).readOnly, true)
  assert.equal(books.get('one').title, 'A book')
  access.password = invite.publicDav.password
  await engine.syncLibrary(libId)
  assert.equal(libraries.get(libId).readOnly, false)
  assert.equal(libraries.get(libId).sync.accessBlocked, false)
})

test('revoked or mismatched QR does not create an empty library or replace working access', async () => {
  const { code } = await follower()
  const before = clone(libraries.get(libId))
  failRead = true
  await assert.rejects(() => sharing.joinLibrary(code))
  assert.deepEqual(libraries.get(libId), before)
  libraries.clear(); books.clear()
  await assert.rejects(() => sharing.joinLibrary(code))
  assert.equal(libraries.size, 0)
})

test('followers never recreate a missing remote file', async () => {
  await follower()
  remote = null
  const writes = puts
  await assert.rejects(() => engine.syncLibrary(libId))
  assert.equal(puts, writes)
  assert.equal(libraries.get(libId).sync.accessBlocked, true)
})

test('a concurrent local edit and access state change survive completion of an older upload', async () => {
  const invite = invitations.readInvite(await sharing.createLibraryAccess(libId, 'Alice'))
  books.get('one').updatedAt = 2
  onWrite = async () => {
    books.set('one', { ...books.get('one'), title: 'Edited during upload', updatedAt: 100 })
    libraries.get(libId).sync.shareLinks[invite.accessId].state = 'paused'
    libraries.get(libId).followers[0].state = 'paused'
    libraries.get(libId).updatedAt = Date.now() + 1
  }
  await engine.syncLibrary(libId)
  assert.equal(books.get('one').title, 'Edited during upload')
  assert.equal(libraries.get(libId).sync.shareLinks[invite.accessId].state, 'paused')
  assert.equal(libraries.get(libId).followers[0].state, 'paused')
})

test('ETag conflicts on a single-file invitation retry the same file without browsing folders', async () => {
  await follower()
  books.get('one').updatedAt = 2
  conflicts = 1
  const before = puts
  await engine.syncLibrary(libId)
  assert.equal(puts, before + 2)
  assert.equal(engine.getSyncStatus(libId).state, 'ok')
})

test('overlapping sync requests share one network operation', async () => {
  let release, started
  const gate = new Promise((resolve) => { release = resolve })
  const waiting = new Promise((resolve) => { started = resolve })
  onWrite = async () => { started(); await gate }
  const first = engine.syncLibrary(libId)
  await waiting
  const second = engine.syncLibrary(libId)
  assert.equal(first, second)
  release()
  await Promise.all([first, second])
  assert.equal(puts, 1)
})

test('Nextcloud paths include account subfolders and HTTP success cannot hide an OCS failure', async () => {
  const { nextcloudSharing } = await vite.ssrLoadModule('/src/sync/nextcloudSharing.js')
  let requested
  const api = nextcloudSharing({ ...ownerCreds, url: ownerCreds.url + 'Archives/2026/' }, async (_url, opts) => {
    requested = opts.body.get('path')
    return success({ id: 1, token: 'test-token', permissions: 3 })
  })
  await api.createAccess({ path: 'Books/library.json.gz' }, 'write', 'Alice', 'test-only')
  assert.equal(requested, '/Archives/2026/Books/library.json.gz')
  const denied = nextcloudSharing(ownerCreds, async () => Response.json({ ocs: { meta: { statuscode: 403, message: 'not allowed' } } }))
  await assert.rejects(() => denied.unshare(null, '1'), /not allowed/)
})

function ownerLibrary() {
  values.set('biblio.profile', JSON.stringify({ id: 'owner-a', pseudo: 'Alice', updatedAt: 1 }))
  const lib = libraries.get(libId)
  lib.members = {
    'owner-a': { pseudo: 'Alice', role: 'owner', updatedAt: 1 },
    'owner-b': { pseudo: 'Bob', role: 'owner', updatedAt: 1 },
    reader: { pseudo: 'Reader', role: 'follower', updatedAt: 1 },
  }
  return lib
}

test('an owner can remove another owner and the removal is uploaded', async () => {
  ownerLibrary()
  await sharing.removeLibraryOwner(libId, 'owner-b')
  const local = libraries.get(libId).members['owner-b']
  assert.ok(local.removedAt)
  assert.equal(local.removedBy, 'owner-a')
  const data = await engine.decodeSyncFile(remote)
  assert.equal(data.library.members['owner-b'].removedAt, local.removedAt)
  assert.equal(data.library.members['owner-a'].removedAt, undefined)
})

test('followers cannot remove owners, including by reusing an owner profile ID in a public invitation', async () => {
  const lib = ownerLibrary()
  lib.role = 'follower'
  await assert.rejects(() => sharing.removeLibraryOwner(libId, 'owner-b'), /Only owners/)
  lib.role = 'owner'; lib.sync.creds = { url: 'https://cloud.example.test/public.php/webdav/', user: 'public-token' }
  await assert.rejects(() => sharing.removeLibraryOwner(libId, 'owner-b'), /Only owners/)
  assert.equal(libraries.get(libId).members['owner-b'].removedAt, undefined)
  assert.equal(puts, 0)
})

test('self-removal and removing the last owner are refused', async () => {
  const lib = ownerLibrary()
  await assert.rejects(() => sharing.removeLibraryOwner(libId, 'owner-a'), /yourself/)
  delete lib.members['owner-a']
  await assert.rejects(() => sharing.removeLibraryOwner(libId, 'owner-b'), /at least one owner/)
  assert.equal(puts, 0)
})

test('removed owners cannot sync or re-register themselves from a newer offline nickname', async () => {
  ownerLibrary()
  await sharing.removeLibraryOwner(libId, 'owner-b')
  values.set('biblio.profile', JSON.stringify({ id: 'owner-b', pseudo: 'Offline Bob', updatedAt: Date.now() + 100000 }))
  libraries.get(libId).members['owner-b'] = { pseudo: 'Offline Bob', role: 'owner', updatedAt: Date.now() + 100000 }
  const before = puts
  await assert.rejects(() => engine.syncLibrary(libId), /removed your membership/)
  assert.equal(puts, before)
  assert.ok(libraries.get(libId).members['owner-b'].removedAt)
  assert.equal(libraries.get(libId).role, 'follower')
  assert.equal(libraries.get(libId).readOnly, true)
  assert.equal(libraries.get(libId).sync.accessBlocked, true)
  assert.equal(books.get('one').title, 'A book')
})

test('a failed membership upload restores the owner instead of claiming success', async () => {
  ownerLibrary()
  await engine.syncLibrary(libId)
  const request = globalThis.fetch
  globalThis.fetch = (url, opts) => opts?.method === 'PUT' ? new Response('', { status: 500 }) : request(url, opts)
  await assert.rejects(() => sharing.removeLibraryOwner(libId, 'owner-b'), /write/)
  assert.equal(libraries.get(libId).members['owner-b'].removedAt, undefined)
})

test('member removals remain effective whichever device is merged first', async () => {
  const { mergeMembers } = await vite.ssrLoadModule('/src/sync/members.js')
  const removed = { role: 'owner', removedAt: 10, updatedAt: 10 }, offline = { role: 'owner', pseudo: 'Offline', updatedAt: 9999 }
  assert.deepEqual(mergeMembers({ bob: removed }, { bob: offline }).bob, removed)
  assert.deepEqual(mergeMembers({ bob: offline }, { bob: removed }).bob, removed)
})

test('blocked access stops automatic network retries but can recover with a manual sync', async () => {
  await follower()
  libraries.get(libId).sync.accessBlocked = true
  libraries.get(libId).readOnly = true
  const callbacks = [], timeout = globalThis.setTimeout, interval = globalThis.setInterval, mockFetch = globalThis.fetch
  let requests = 0
  globalThis.fetch = (...args) => { requests++; return mockFetch(...args) }
  try {
    globalThis.setTimeout = (fn) => { callbacks.push(fn); return 0 }
    globalThis.setInterval = () => 0
    engine.startAutoSync()
    window.dispatchEvent(new CustomEvent('library-changed', { detail: libId }))
  } finally { globalThis.setTimeout = timeout; globalThis.setInterval = interval }
  for (const callback of callbacks) await callback()
  assert.equal(requests, 0)
  await engine.syncLibrary(libId)
  assert.ok(requests > 0)
  assert.equal(libraries.get(libId).sync.accessBlocked, false)
  assert.equal(libraries.get(libId).readOnly, false)
})
