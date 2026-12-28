import { me } from '../profile'

export const activeOwners = (lib) => Object.entries(lib.members || {}).filter(([, member]) => member.role === 'owner' && !member.removedAt)

export function isLibraryOwner(lib, actor = me()) {
  if (!lib) return false
  if (lib.role !== 'owner' || lib.sync?.creds) return false
  const member = lib.members?.[actor]
  if (member) return member.role === 'owner' && !member.removedAt
  // Older libraries / a restored creator device may not have registered this
  // profile yet. A public invitation never implies ownership.
  return lib.role === 'owner' && !lib.sync?.creds
}

export function mergeMembers(a = {}, b = {}) {
  const out = { ...a }
  for (const [id, member] of Object.entries(b)) {
    const previous = out[id]
    // Keep removals even when an offline device uploads a newer nickname/role.
    if (previous?.removedAt || member?.removedAt) {
      out[id] = (previous?.removedAt || 0) >= (member?.removedAt || 0) ? previous : member
    } else if (!previous || (member?.updatedAt || 0) > (previous?.updatedAt || 0)) out[id] = member
  }
  return out
}
