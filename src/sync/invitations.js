import { tx } from '../i18n'

const PROVIDERS = new Set(['webdav', 'onedrive', 'gdrive', 'dropbox'])
export const syncFileName = (lib) => `bibliotheque-${lib.id.slice(0, 8)}.json.gz`
export const hasActiveAccess = (lib) => (lib.followers || []).some((f) => f.kind === 'link' && f.state !== 'revoked')

export function makeInvite(lib, extra = {}) {
  const s = lib.sync
  const data = {
    v: 1, id: lib.id, name: lib.name, provider: s.provider, fileName: s.fileName || syncFileName(lib),
    folder: s.folder, file: s.file, owner: lib.owner || '', ...extra,
  }
  return 'BIB1.' + btoa(unescape(encodeURIComponent(JSON.stringify(data)))).replace(/=+$/, '')
}

export function readInvite(code) {
  try {
    const raw = String(code).trim()
    if (!raw.startsWith('BIB1.') || raw.length > 12000) throw new Error()
    const data = JSON.parse(decodeURIComponent(escape(atob(raw.slice(5)))))
    if (data.v !== 1 || typeof data.id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(data.id) ||
        typeof data.name !== 'string' || !data.name.trim() || data.name.length > 200 ||
        !PROVIDERS.has(data.provider) || typeof data.fileName !== 'string' ||
        !/^bibliotheque-[^/\\\x00-\x1f]+\.json(?:\.gz)?$/.test(data.fileName) ||
        (data.role != null && !['read', 'write'].includes(data.role))) throw new Error()
    const invite = { v: 1, id: data.id, name: data.name, owner: String(data.owner || ''),
      provider: data.provider, fileName: data.fileName, role: data.role || 'write', folder: data.folder, file: data.file }
    if (data.publicDav) {
      const { url, user, password = '', scope } = data.publicDav
      const u = new URL(url)
      if (data.provider !== 'webdav' || u.username || u.password || u.search || u.hash ||
          !['https:', 'http:'].includes(u.protocol) ||
          !u.pathname.endsWith('/public.php/webdav/') || typeof user !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(user) ||
          typeof password !== 'string' || password.length > 256 || (scope && scope !== 'file')) throw new Error()
      invite.publicDav = { url: u.href, user, password, ...(scope ? { scope } : {}) }
      if (data.accessId) {
        if (typeof data.accessId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(data.accessId)) throw new Error()
        invite.accessId = data.accessId
      }
    }
    return invite
  } catch { throw new Error(tx('Code not recognised')) }
}

// Safe to put in the shared file: exclude tokens, passwords and local administration data.
export function publicFollowers(followers = []) {
  return followers.map((f) => Object.fromEntries(['who', 'role', 'permissionId', 'addedAt', 'via', 'kind', 'accessId', 'state']
    .filter((key) => f[key] != null).map((key) => [key, f[key]])))
}
