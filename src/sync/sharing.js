import { db, now, uid, updateLibrary, pickColor, touched } from '../db'
import { getProvider } from './providers'
import { syncLibrary, decodeSyncFile } from './engine'
import { makeInvite, readInvite } from './invitations'
import { tx } from '../i18n'
import { me } from '../profile'
import { activeOwners, isLibraryOwner } from './members'

const password = () => 'Aa9!' + Array.from(crypto.getRandomValues(new Uint8Array(24)), (n) => n.toString(16).padStart(2, '0')).join('')

async function owned(libId) {
  const lib = await db.libraries.get(libId)
  if (!lib?.sync || !isLibraryOwner(lib) || lib.sync.provider !== 'webdav' || lib.sync.creds)
    throw new Error(tx('Only the owner can manage this access.'))
  return lib
}

export async function removeLibraryOwner(libId, targetId) {
  const check = (lib) => {
    if (!isLibraryOwner(lib)) throw new Error(tx('Only owners can remove another owner.'))
    const member = lib.members?.[targetId]
    if (!member || member.role !== 'owner' || member.removedAt) throw new Error(tx('This owner is no longer a member.'))
    if (targetId === me()) throw new Error(tx('You cannot remove yourself here.'))
    if (activeOwners(lib).length < 2) throw new Error(tx('Keep at least one owner in the library.'))
    return member
  }
  const initial = await db.libraries.get(libId)
  check(initial)
  if (initial.sync) await syncLibrary(libId, { fresh: true })
  const stamp = now(), actor = me()
  let original
  await db.transaction('rw', db.libraries, async () => {
    const latest = await db.libraries.get(libId)
    original = check(latest)
    await db.libraries.update(libId, { members: { ...latest.members,
      [targetId]: { ...original, removedAt: stamp, removedBy: actor, updatedAt: stamp } }, updatedAt: stamp })
  })
  try {
    if (initial.sync) await syncLibrary(libId, { fresh: true })
    touched(libId)
  } catch (error) {
    await db.transaction('rw', db.libraries, async () => {
      const latest = await db.libraries.get(libId)
      if (latest?.members?.[targetId]?.removedAt === stamp && latest.members[targetId].removedBy === actor)
        await db.libraries.update(libId, { members: { ...latest.members, [targetId]: original } })
    })
    throw error
  }
}

export function accessInvite(lib, accessId) {
  const access = lib.sync?.shareLinks?.[accessId]
  if (!access || access.state !== 'active') throw new Error(tx('Resume this access before showing its QR code.'))
  return makeInvite(lib, { role: access.role, accessId,
    // Sharing a single file grants no access to the owner's other libraries or folders.
    folder: undefined, file: undefined,
    publicDav: { url: `${access.server}/public.php/webdav/`, user: access.token, password: access.password, scope: 'file' },
  })
}

export async function createLibraryAccess(libId, who, role = 'write') {
  if (!who.trim() || !['read', 'write'].includes(role)) throw new Error(tx('Enter a name for this access.'))
  await owned(libId)
  await syncLibrary(libId)
  const lib = await owned(libId)
  const secret = password()
  const p = getProvider('webdav')
  const share = await p.createAccess(lib.sync.file, role, `BookCraft · ${who.trim()}`, secret)
  const accessId = uid()
  const fresh = await owned(libId)
  const access = { ...share, password: secret, who: who.trim(), role, state: 'active' }
  const follower = { who: access.who, role, state: 'active', permissionId: share.permissionId, accessId, kind: 'link', via: 'webdav', addedAt: now() }
  try {
    await updateLibrary(libId, { followers: [...(fresh.followers || []), follower],
      sync: { ...fresh.sync, shareLinks: { ...fresh.sync.shareLinks, [accessId]: access } } })
  } catch (e) { await p.unshare(null, share.permissionId).catch(() => {}); throw e }
  return accessInvite(await owned(libId), accessId)
}

export async function changeLibraryAccess(libId, accessId, action) {
  const lib = await owned(libId)
  const access = lib.sync.shareLinks?.[accessId] || (lib.followers || []).find((f) => f.accessId === accessId)
  if (!access || !['pause', 'resume', 'revoke', 'remove'].includes(action)) throw new Error(tx('This sharing access cannot be managed.'))
  if (action === 'remove' && access.state !== 'revoked') throw new Error(tx('Revoke this access before removing it.'))
  if (access.state === 'revoked' && action !== 'remove') throw new Error(tx('This access has been revoked. Create a new invitation.'))
  if (['pause', 'resume'].includes(action) && !access.password) throw new Error(tx('This sharing access cannot be managed.'))
  const p = action === 'remove' ? null : getProvider('webdav')
  if (p && ((access.server && p.shareServer !== access.server) || (access.accountUser != null && p.shareUser !== access.accountUser)))
    throw new Error(tx('Reconnect the owner’s original cloud account to manage this access.'))
  // Rotating the server password cuts off the QR credentials immediately. Restoring
  // the original password resumes the same invitation without rescanning it.
  if (action === 'pause') await p.setSharePassword(access.permissionId, password())
  if (action === 'resume') await p.setSharePassword(access.permissionId, access.password)
  if (action === 'revoke') {
    try { await p.unshare(null, access.permissionId) } catch (e) {
      // With the original owner identity verified, a share already deleted in
      // Nextcloud is also revoked. A different account must never imply success.
      if (!([e.status, e.ocsStatus].includes(404) && access.accountUser != null && p.shareUser === access.accountUser && p.shareServer === access.server)) throw e
    }
  }
  const state = action === 'pause' ? 'paused' : action === 'resume' ? 'active' : 'revoked'
  const fresh = await owned(libId)
  const links = { ...fresh.sync.shareLinks }
  if (action === 'revoke' || action === 'remove') delete links[accessId]
  else links[accessId] = { ...access, state }
  // Keep the revoked row so its status remains visible, but discard its credentials.
  const followers = (fresh.followers || []).flatMap((f) => f.accessId !== accessId ? [f] : action === 'remove' ? [] : [{ ...f, state }])
  await updateLibrary(libId, { followers, sync: { ...fresh.sync, shareLinks: links } })
}

export async function joinLibrary(code) {
  const invite = readInvite(code)
  const existing = await db.libraries.get(invite.id)
  if (existing && existing.role !== 'follower') throw new Error(tx('This library is already on this device.'))
  if (existing && !invite.publicDav) return existing.id
  let folder = invite.folder, file = invite.file, creds
  if (invite.publicDav) {
    creds = invite.publicDav
    folder = { path: '', name: invite.name }
    file = { path: creds.scope === 'file' ? '' : invite.fileName, name: invite.fileName }
  } else if (['webdav', 'dropbox'].includes(invite.provider)) {
    const last = (invite.folder?.path || '').split('/').filter(Boolean).pop() || ''
    folder = { path: invite.provider === 'dropbox' ? `/${last}` : last, name: last }
    file = null
  }
  // Test and validate the invite before touching an existing local library. A
  // failed/revoked QR must never replace working credentials or leave an empty library.
  if (invite.publicDav) {
    const remote = await getProvider('webdav', creds).read(file)
    const data = await decodeSyncFile(remote?.bytes)
    if (data?.app !== 'bibliotheque' || data.library?.id !== invite.id || !Array.isArray(data.books))
      throw new Error(tx('This invitation does not match the shared library.'))
  }
  await db.libraries.put({
    ...existing, id: invite.id, name: invite.name, role: 'follower', readOnly: invite.role === 'read', owner: invite.owner,
    color: existing?.color || pickColor(invite.name), shelves: existing?.shelves || [], followers: existing?.followers || [],
    createdAt: existing?.createdAt || now(), updatedAt: existing?.updatedAt || 0,
    sync: { provider: invite.provider, folder, file, fileName: invite.fileName, creds,
      accessId: invite.accessId, accessRole: invite.role, etag: '', lastSync: existing?.sync?.lastSync || 0 },
  })
  try { await syncLibrary(invite.id, { fresh: true }) } catch (e) {
    if (!invite.publicDav) throw e // Legacy account invites can use the manual file picker.
    if (existing) await db.libraries.put(existing)
    else await db.libraries.delete(invite.id)
    throw e
  }
  return invite.id
}
