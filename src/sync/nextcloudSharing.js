import { davFetch } from './davHttp'
import { tx } from '../i18n'

// Only the owner calls OCS. Invitations contain a restricted public DAV token,
// never the credentials used here to administer the Nextcloud account.
export function nextcloudSharing(creds, request = davFetch) {
  const url = new URL(creds.url)
  const match = url.pathname.match(/^(.*?)\/remote\.php\/(?:dav\/files\/[^/]+|webdav)(?:\/(.*))?$/)
  const server = match ? url.origin + match[1] : ''
  const prefix = match ? decodeURIComponent(match[2] || '').replace(/^\/+|\/+$/g, '') : ''
  const auth = 'Basic ' + btoa(unescape(encodeURIComponent(`${creds.user || ''}:${creds.password || ''}`)))
  const path = (value) => '/' + [prefix, value?.replace(/^\/+|\/+$/g, '')].filter(Boolean).join('/')

  async function ocs(method, id = '', params) {
    if (!server) throw new Error(tx('This WebDAV server does not support Nextcloud sharing. Sync is still available.'))
    const r = await request(`${server}/ocs/v2.php/apps/files_sharing/api/v1/shares${id ? '/' + encodeURIComponent(id) : ''}?format=json`, {
      method, headers: { Authorization: auth, 'OCS-APIRequest': 'true', Accept: 'application/json' },
      ...(params ? { body: new URLSearchParams(params) } : {}),
    })
    const j = await r.json().catch(() => null)
    const code = Number(j?.ocs?.meta?.statuscode)
    if (!r.ok || !j?.ocs || ![100, 200].includes(code)) {
      throw Object.assign(new Error(j?.ocs?.meta?.message || tx('Sharing refused ({0})', [r.status])), { status: r.status, ocsStatus: code })
    }
    return j.ocs.data
  }

  async function create(ncPath, who, role, extra = {}) {
    const permissions = role === 'read' ? 1 : extra.file ? 3 : 15
    const data = await ocs('POST', '', {
      path: ncPath, shareType: who ? '0' : '3', permissions: String(permissions),
      ...(who ? { shareWith: who } : {}), ...(extra.password ? { password: extra.password } : {}),
      ...(extra.label ? { label: extra.label } : {}),
    })
    const permissionId = String(data?.id || '')
    if (!permissionId || (!who && !data.token) || (Number(data.permissions) & permissions) !== permissions) {
      if (permissionId) await ocs('DELETE', permissionId).catch(() => {})
      throw new Error(tx('The server did not grant the requested sharing permissions.'))
    }
    return { permissionId, token: data.token || '', server, accountUser: creds.user || '' }
  }

  return {
    shareServer: server,
    shareUser: creds.user || '',
    share(folder, _file, who, role) { return create(path(folder.path), who, role) },
    createAccess(file, role, label, password) {
      if (!file?.path) throw new Error(tx('Sync the library before sharing it.'))
      return create(path(file.path), '', role, { file: true, label, password })
    },
    async setSharePassword(permissionId, password) {
      if (!permissionId) throw new Error(tx('This sharing access cannot be managed.'))
      await ocs('PUT', permissionId, { password })
    },
    async unshare(_folder, permissionId) {
      if (!permissionId) throw new Error(tx('This sharing access cannot be managed.'))
      await ocs('DELETE', permissionId)
    },
  }
}
