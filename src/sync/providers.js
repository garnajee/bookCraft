// Cloud providers. Each one exposes the same interface:
// root(), list(folder), mkdir(folder, name), findFile(folder, name), read(file), write(folder, name, text, {file, etag}),
// rename(file, newName), remove(file),
// share(folder, file, who, role), account(), plus resolve(location) for a follower.
import { accessToken, getToken, setToken } from './oauth'
import { davFetch } from './davHttp'
import { tx } from '../i18n'

export class Conflict extends Error { constructor() { super(tx("Conflict: file changed elsewhere")); this.conflict = true } }

export const PROVIDER_INFO = {
  webdav: { label: 'WebDAV / Nextcloud', color: '#0082c9', short: 'DAV' },
  onedrive: { label: 'OneDrive', color: '#0364b8', short: 'OD' },
  gdrive: { label: 'Google Drive', color: '#1fa463', short: 'GD' },
  dropbox: { label: 'Dropbox', color: '#0061fe', short: 'DB' },
}

// ---------------- WebDAV (Nextcloud, ownCloud, Synology, etc.) ----------------
const DAV_ACCOUNT = 'biblio.webdav'
export function getDavAccount() {
  try { return JSON.parse(localStorage.getItem(DAV_ACCOUNT)) } catch { return null }
}
export function setDavAccount(acc) {
  if (acc) localStorage.setItem(DAV_ACCOUNT, JSON.stringify(acc))
  else localStorage.removeItem(DAV_ACCOUNT)
  window.dispatchEvent(new Event('accounts'))
}

function webdav(creds) {
  const c = creds || getDavAccount()
  if (!c?.url) throw Object.assign(new Error(tx("WebDAV account not configured")), { auth: true, provider: 'webdav' })
  const base = c.url.endsWith('/') ? c.url : c.url + '/'
  const baseUrl = new URL(base)
  const auth = 'Basic ' + btoa(unescape(encodeURIComponent(`${c.user || ''}:${c.password || ''}`)))
  const req = (path, opts = {}) => davFetch(new URL(path, base).href, { ...opts, headers: { Authorization: auth, ...(opts.headers || {}) } })
  const rel = (href) => decodeURIComponent(new URL(href, base).pathname).replace(decodeURIComponent(baseUrl.pathname), '')
  const enc = (p) => p.split('/').map(encodeURIComponent).join('/')

  return {
    id: 'webdav',
    async account() { return { name: c.user || baseUrl.host, detail: baseUrl.host } },
    root() { return { path: '', name: tx("Root") } },
    async list(folder) {
      const r = await req(enc(folder.path), {
        method: 'PROPFIND',
        headers: { Depth: '1', 'Content-Type': 'application/xml' },
        body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getetag/><d:getlastmodified/></d:prop></d:propfind>',
      })
      if (r.status === 401) throw Object.assign(new Error(tx("WebDAV credentials refused")), { auth: true, provider: 'webdav' })
      if (!r.ok && r.status !== 207) throw new Error(tx('WebDAV: error {0}', [r.status]))
      const xml = new DOMParser().parseFromString(await r.text(), 'application/xml')
      const out = []
      for (const resp of xml.getElementsByTagNameNS('DAV:', 'response')) {
        const href = resp.getElementsByTagNameNS('DAV:', 'href')[0]?.textContent
        let p = rel(href).replace(/\/$/, '')
        if (p === folder.path.replace(/\/$/, '')) continue
        const isFolder = resp.getElementsByTagNameNS('DAV:', 'collection').length > 0
        const etag = resp.getElementsByTagNameNS('DAV:', 'getetag')[0]?.textContent || ''
        out.push({ path: p, name: p.split('/').pop(), isFolder, etag })
      }
      return out
    },
    async mkdir(folder, name) {
      const path = (folder.path ? folder.path + '/' : '') + name
      const r = await req(enc(path) + '/', { method: 'MKCOL' })
      if (!r.ok && r.status !== 405) throw new Error(tx("Could not create the folder ({0})", [r.status]))
      return { path, name }
    },
    async findFile(folder, name) {
      const items = await this.list(folder)
      const f = items.find((i) => !i.isFolder && i.name === name)
      return f ? { path: f.path, name } : null
    },
    async read(file) {
      const r = await req(enc(file.path), { method: 'GET', headers: { 'Cache-Control': 'no-cache' } })
      if (r.status === 404) return null
      if (!r.ok) throw new Error(tx("Could not read ({0})", [r.status]))
      return { bytes: new Uint8Array(await r.arrayBuffer()), etag: r.headers.get('ETag') || '' }
    },
    async write(folder, name, data, { file, etag } = {}) {
      const path = file?.path || (folder.path ? folder.path + '/' : '') + name
      const headers = { 'Content-Type': 'application/octet-stream' }
      if (etag) headers['If-Match'] = etag
      const r = await req(enc(path), { method: 'PUT', headers, body: data })
      if (r.status === 412) throw new Conflict()
      if (!r.ok) throw new Error(tx("Could not write ({0})", [r.status]))
      return { file: { path, name }, etag: r.headers.get('ETag') || '' }
    },
    async rename(file, newName) {
      const path = file.path.split('/').slice(0, -1).concat(newName).join('/')
      const r = await req(enc(file.path), { method: 'MOVE', headers: { Destination: new URL(enc(path), base).href, Overwrite: 'F' } })
      if (!r.ok) throw new Error(tx("Could not rename ({0})", [r.status]))
      return { path, name: newName }
    },
    async remove(file) {
      const r = await req(enc(file.path), { method: 'DELETE' })
      if (!r.ok && r.status !== 404) throw new Error(tx("Could not delete ({0})", [r.status]))
    },
    // Nextcloud sharing (OCS API): with a user, or an editable public link.
    async share(folder, _file, who, role) {
      const server = c.url.split('/remote.php/')[0]
      const userRoot = c.url.match(/\/remote\.php\/dav\/files\/[^/]+\/?/)?.[0] || '/remote.php/webdav/'
      const ncPath = '/' + folder.path
      const body = new URLSearchParams({ path: ncPath, permissions: role === 'read' ? '1' : '15' })
      if (who) { body.set('shareType', '0'); body.set('shareWith', who) } else body.set('shareType', '3')
      const url = `${server}/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json`
      const r = await davFetch(url, { method: 'POST', headers: { Authorization: auth, 'OCS-APIRequest': 'true' }, body })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j?.ocs?.meta?.message || tx("Sharing refused ({0})", [r.status]))
      // A public link must allow writing too.
      if (!who && role !== 'read' && j.ocs?.data?.id) {
        await davFetch(`${server}/ocs/v2.php/apps/files_sharing/api/v1/shares/${j.ocs.data.id}?format=json`, {
          method: 'PUT', headers: { Authorization: auth, 'OCS-APIRequest': 'true' }, body: new URLSearchParams({ permissions: '15' }),
        }).catch(() => {})
      }
      return { permissionId: String(j.ocs?.data?.id || ''), token: j.ocs?.data?.token || '', server, userRoot }
    },
    async unshare(_folder, permissionId) {
      if (!permissionId) return
      const server = c.url.split('/remote.php/')[0]
      await davFetch(`${server}/ocs/v2.php/apps/files_sharing/api/v1/shares/${permissionId}`, { method: 'DELETE', headers: { Authorization: auth, 'OCS-APIRequest': 'true' } })
    },
  }
}

// ---------------- OneDrive (Microsoft Graph) ----------------
const GRAPH = 'https://graph.microsoft.com/v1.0'
function onedrive() {
  const call = async (url, opts = {}) => {
    const t = await accessToken('onedrive')
    const r = await fetch(url.startsWith('http') ? url : GRAPH + url, { ...opts, headers: { Authorization: `Bearer ${t}`, ...(opts.headers || {}) } })
    if (r.status === 401) { setToken('onedrive', null); throw Object.assign(new Error(tx("OneDrive session expired")), { auth: true, provider: 'onedrive' }) }
    if (r.status === 412) throw new Conflict()
    return r
  }
  const itemUrl = (f) => (f.driveId ? `/drives/${f.driveId}/items/${f.id}` : f.id ? `/me/drive/items/${f.id}` : '/me/drive/root')
  const toRef = (it) => ({ id: it.id, driveId: it.parentReference?.driveId || it.remoteItem?.parentReference?.driveId, name: it.name, isFolder: !!(it.folder || it.remoteItem?.folder), etag: it.eTag })
  return {
    id: 'onedrive',
    async account() {
      const j = await (await call('/me')).json()
      return { name: j.displayName, detail: j.userPrincipalName || j.mail }
    },
    root() { return { id: '', name: 'OneDrive' } },
    async list(folder) {
      let url = `${itemUrl(folder)}/children?$top=200&$select=id,name,folder,file,parentReference,eTag,remoteItem`
      const out = []
      while (url) {
        const r = await call(url)
        if (!r.ok) throw new Error(tx('OneDrive: error {0}', [r.status]))
        const j = await r.json()
        for (const it of j.value) {
          const ref = toRef(it)
          if (it.remoteItem) { ref.id = it.remoteItem.id; ref.driveId = it.remoteItem.parentReference?.driveId }
          out.push(ref)
        }
        url = j['@odata.nextLink']
      }
      return out
    },
    async sharedWithMe() {
      const r = await call('/me/drive/sharedWithMe')
      const j = await r.json()
      return (j.value || []).map((it) => ({ id: it.remoteItem?.id || it.id, driveId: it.remoteItem?.parentReference?.driveId, name: it.name, isFolder: !!(it.folder || it.remoteItem?.folder) }))
    },
    async mkdir(folder, name) {
      const r = await call(`${itemUrl(folder)}/children`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, folder: {}, '@microsoft.graph.conflictBehavior': 'rename' }),
      })
      if (!r.ok) throw new Error(tx("Could not create the folder ({0})", [r.status]))
      return toRef(await r.json())
    },
    async findFile(folder, name) {
      const r = await call(`${itemUrl(folder)}:/${encodeURIComponent(name)}`.replace('/root:', '/root:'))
      if (r.status === 404) return null
      if (!r.ok) return (await this.list(folder)).find((i) => i.name === name) || null
      return toRef(await r.json())
    },
    async read(file) {
      const meta = await call(itemUrl(file))
      if (meta.status === 404) return null
      if (!meta.ok) throw new Error(tx("OneDrive: could not read ({0})", [meta.status]))
      const m = await meta.json()
      const r = await call(`${itemUrl(file)}/content`)
      if (!r.ok) throw new Error(tx("OneDrive: could not read ({0})", [r.status]))
      return { bytes: new Uint8Array(await r.arrayBuffer()), etag: m.eTag }
    },
    async write(folder, name, data, { file, etag } = {}) {
      const url = file?.id ? `${itemUrl(file)}/content` : `${itemUrl(folder)}:/${encodeURIComponent(name)}:/content`
      const headers = { 'Content-Type': 'application/octet-stream' }
      if (etag) headers['If-Match'] = etag
      const r = await call(url, { method: 'PUT', headers, body: data })
      if (!r.ok) throw new Error(tx("OneDrive: could not write ({0})", [r.status]))
      const it = await r.json()
      return { file: { ...toRef(it), driveId: it.parentReference?.driveId }, etag: it.eTag }
    },
    async rename(file, newName) {
      const r = await call(itemUrl(file), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: newName }) })
      if (!r.ok) throw new Error(tx("Could not rename ({0})", [r.status]))
      return toRef(await r.json())
    },
    async remove(file) {
      const r = await call(itemUrl(file), { method: 'DELETE' })
      if (!r.ok && r.status !== 404) throw new Error(tx("Could not delete ({0})", [r.status]))
    },
    async share(folder, _file, who, role) {
      const r = await call(`${itemUrl(folder)}/invite`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipients: [{ email: who }], roles: [role === 'read' ? 'read' : 'write'], requireSignIn: true, sendInvitation: true, message: tx("I’m sharing my library with you.") }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error?.message || tx("Sharing refused ({0})", [r.status]))
      return { permissionId: j.value?.[0]?.id || '' }
    },
    async unshare(folder, permissionId) {
      if (permissionId) await call(`${itemUrl(folder)}/permissions/${permissionId}`, { method: 'DELETE' })
    },
  }
}

// ---------------- Google Drive ----------------
const GD = 'https://www.googleapis.com/drive/v3'
function gdrive() {
  const call = async (url, opts = {}) => {
    const t = await accessToken('gdrive')
    const r = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${t}`, ...(opts.headers || {}) } })
    if (r.status === 401) { setToken('gdrive', null); throw Object.assign(new Error(tx("Google session expired")), { auth: true, provider: 'gdrive' }) }
    return r
  }
  const FOLDER = 'application/vnd.google-apps.folder'
  return {
    id: 'gdrive',
    async account() {
      const j = await (await call(`${GD}/about?fields=user`)).json()
      return { name: j.user?.displayName, detail: j.user?.emailAddress }
    },
    root() { return { id: 'root', name: tx("My Drive") } },
    async list(folder) {
      const q = folder.id === 'shared' ? 'sharedWithMe and trashed=false' : `'${folder.id}' in parents and trashed=false`
      const r = await call(`${GD}/files?q=${encodeURIComponent(q)}&pageSize=200&fields=files(id,name,mimeType,version)&orderBy=folder,name&supportsAllDrives=true&includeItemsFromAllDrives=true`)
      if (!r.ok) throw new Error(tx("Google Drive: error {0}", [r.status]))
      const j = await r.json()
      return j.files.map((f) => ({ id: f.id, name: f.name, isFolder: f.mimeType === FOLDER, etag: f.version }))
    },
    async mkdir(folder, name) {
      const r = await call(`${GD}/files?fields=id,name`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: FOLDER, parents: [folder.id] }) })
      if (!r.ok) throw new Error(tx("Could not create the folder ({0})", [r.status]))
      return { ...(await r.json()), isFolder: true }
    },
    async findFile(folder, name) {
      const q = `'${folder.id}' in parents and name='${name.replace(/'/g, "\\'")}' and trashed=false`
      const j = await (await call(`${GD}/files?q=${encodeURIComponent(q)}&fields=files(id,name,version)`)).json()
      return j.files?.[0] ? { id: j.files[0].id, name } : null
    },
    async read(file) {
      const meta = await call(`${GD}/files/${file.id}?fields=version&supportsAllDrives=true`)
      if (meta.status === 404) return null
      if (!meta.ok) throw new Error(tx("Google Drive: could not read ({0})", [meta.status]))
      const { version } = await meta.json()
      const r = await call(`${GD}/files/${file.id}?alt=media&supportsAllDrives=true`)
      return { bytes: new Uint8Array(await r.arrayBuffer()), etag: version }
    },
    async write(folder, name, data, { file, etag } = {}) {
      if (file?.id && etag) {
        // Google has no conditional write: the version is checked just before.
        const m = await (await call(`${GD}/files/${file.id}?fields=version&supportsAllDrives=true`)).json()
        if (m.version && m.version !== etag) throw new Conflict()
      }
      const boundary = 'biblio' + Date.now()
      const meta = file?.id ? {} : { name, parents: [folder.id], mimeType: 'application/octet-stream' }
      const body = new Blob([`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`, data, `\r\n--${boundary}--`])
      const url = file?.id
        ? `https://www.googleapis.com/upload/drive/v3/files/${file.id}?uploadType=multipart&fields=id,name,version&supportsAllDrives=true`
        : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,version`
      const r = await call(url, { method: file?.id ? 'PATCH' : 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body })
      if (!r.ok) throw new Error(tx("Google Drive: could not write ({0})", [r.status]))
      const j = await r.json()
      return { file: { id: j.id, name: j.name }, etag: j.version }
    },
    async rename(file, newName) {
      const r = await call(`${GD}/files/${file.id}?fields=id,name&supportsAllDrives=true`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: newName }) })
      if (!r.ok) throw new Error(tx("Could not rename ({0})", [r.status]))
      const j = await r.json()
      return { id: j.id, name: j.name }
    },
    async remove(file) {
      const r = await call(`${GD}/files/${file.id}?supportsAllDrives=true`, { method: 'DELETE' })
      if (!r.ok && r.status !== 404) throw new Error(tx("Could not delete ({0})", [r.status]))
    },
    async share(folder, _file, who, role) {
      const r = await call(`${GD}/files/${folder.id}/permissions?sendNotificationEmail=true&fields=id`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'user', role: role === 'read' ? 'reader' : 'writer', emailAddress: who }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error?.message || tx("Sharing refused ({0})", [r.status]))
      return { permissionId: j.id }
    },
    async unshare(folder, permissionId) {
      if (permissionId) await call(`${GD}/files/${folder.id}/permissions/${permissionId}`, { method: 'DELETE' })
    },
  }
}

// ---------------- Dropbox ----------------
function dropbox() {
  const call = async (url, opts = {}) => {
    const t = await accessToken('dropbox')
    const r = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${t}`, ...(opts.headers || {}) } })
    if (r.status === 401) { setToken('dropbox', null); throw Object.assign(new Error(tx("Dropbox session expired")), { auth: true, provider: 'dropbox' }) }
    return r
  }
  const rpc = async (ep, args) => {
    const r = await call(`https://api.dropboxapi.com/2/${ep}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(args) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw Object.assign(new Error(j.error_summary || tx('Dropbox: error {0}', [r.status])), { data: j, status: r.status })
    return j
  }
  const hdr = (o) => JSON.stringify(o).replace(/[\u007f-￿]/g, (c) => '\\u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4))
  return {
    id: 'dropbox',
    async account() {
      const j = await rpc('users/get_current_account', null)
      return { name: j.name?.display_name, detail: j.email }
    },
    root() { return { path: '', name: 'Dropbox' } },
    async list(folder) {
      let j = await rpc('files/list_folder', { path: folder.path || '' })
      const out = j.entries.slice()
      while (j.has_more) { j = await rpc('files/list_folder/continue', { cursor: j.cursor }); out.push(...j.entries) }
      return out.map((e) => ({ path: e.path_display, name: e.name, isFolder: e['.tag'] === 'folder', etag: e.rev }))
    },
    async mkdir(folder, name) {
      const j = await rpc('files/create_folder_v2', { path: `${folder.path || ''}/${name}`, autorename: true })
      return { path: j.metadata.path_display, name: j.metadata.name, isFolder: true }
    },
    async findFile(folder, name) {
      try {
        const j = await rpc('files/get_metadata', { path: `${folder.path || ''}/${name}` })
        return { path: j.path_display, name }
      } catch { return null }
    },
    async read(file) {
      const r = await call('https://content.dropboxapi.com/2/files/download', { method: 'POST', headers: { 'Dropbox-API-Arg': hdr({ path: file.path }) } })
      if (r.status === 409) return null
      if (!r.ok) throw new Error(tx("Dropbox: could not read ({0})", [r.status]))
      const meta = JSON.parse(r.headers.get('Dropbox-API-Result') || '{}')
      return { bytes: new Uint8Array(await r.arrayBuffer()), etag: meta.rev }
    },
    async write(folder, name, data, { file, etag } = {}) {
      const path = file?.path || `${folder.path || ''}/${name}`
      const mode = etag ? { '.tag': 'update', update: etag } : { '.tag': 'overwrite' }
      const r = await call('https://content.dropboxapi.com/2/files/upload', {
        method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': hdr({ path, mode, mute: true }) }, body: data,
      })
      if (r.status === 409) throw new Conflict()
      if (!r.ok) throw new Error(tx("Dropbox: could not write ({0})", [r.status]))
      const j = await r.json()
      return { file: { path: j.path_display, name: j.name }, etag: j.rev }
    },
    async rename(file, newName) {
      const to = file.path.split('/').slice(0, -1).concat(newName).join('/')
      const j = await rpc('files/move_v2', { from_path: file.path, to_path: to })
      return { path: j.metadata.path_display, name: j.metadata.name }
    },
    async remove(file) { await rpc('files/delete_v2', { path: file.path }) },
    async share(folder, _file, who, role) {
      let sf
      try {
        const j = await rpc('sharing/share_folder', { path: folder.path, force_async: false })
        sf = j.shared_folder_id || j.metadata?.shared_folder_id
      } catch (e) {
        sf = e.data?.error?.bad_path?.already_shared?.shared_folder_id
        if (!sf) throw e
      }
      await rpc('sharing/add_folder_member', {
        shared_folder_id: sf, members: [{ member: { '.tag': 'email', email: who }, access_level: { '.tag': role === 'read' ? 'viewer' : 'editor' } }],
      })
      return { permissionId: sf }
    },
    async unshare() { /* to be done from Dropbox */ },
  }
}

export function getProvider(id, creds) {
  if (id === 'webdav') return webdav(creds)
  if (id === 'onedrive') return onedrive()
  if (id === 'gdrive') return gdrive()
  if (id === 'dropbox') return dropbox()
  throw new Error(tx("Unknown provider"))
}

export function isConnected(id) {
  if (id === 'webdav') return !!getDavAccount()?.url
  return !!getToken(id)
}
