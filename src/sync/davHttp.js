// HTTP for WebDAV / Nextcloud.
//  - Android app: native requests (DavHttp plugin): no CORS restriction, any method (PROPFIND, MKCOL…).
//  - Website: direct request, or through the Docker relay for the servers listed in DAV_PROXY_TARGET.
// When the browser blocks a request, the error says why (CORS, http on an https page, unreachable server).
import { registerPlugin } from '@capacitor/core'
import { isNative } from '../platform'
import { cfg } from '../config'
import { tx } from '../i18n'

const DavHttp = registerPlugin('DavHttp')

const toB64 = (bytes) => {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
const fromB64 = (b64) => Uint8Array.from(atob(b64 || ''), (c) => c.charCodeAt(0))

async function bodyBytes(body) {
  if (body == null) return null
  if (body instanceof Uint8Array) return body
  if (body instanceof ArrayBuffer) return new Uint8Array(body)
  if (body instanceof Blob) return new Uint8Array(await body.arrayBuffer())
  return new TextEncoder().encode(String(body))
}

// Relay of the Docker server: "/dav-proxy/<host>/<path>" for the configured hosts only.
export function relayHosts() {
  return String(cfg('davProxyHosts') || '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean)
}
function viaRelay(url) {
  const proxy = cfg('davProxy')
  if (!proxy || isNative()) return url
  const u = new URL(url)
  if (!relayHosts().includes(u.host.toLowerCase())) return url
  return `${proxy.replace(/\/$/, '')}/${u.host}${u.pathname}${u.search}`
}

export class DavNetworkError extends Error {
  constructor(kind, url) {
    const host = (() => { try { return new URL(url).host } catch { return url } })()
    const msg = {
      mixed: tx("This page is served over https, so the browser refuses to talk to http://{0}. Use the https:// address of your server.", [host]),
      cors: tx("The server {0} answers but does not allow web pages to read it (CORS). Use the Android app, the Docker relay (DAV_PROXY_TARGET), or allow this site in Nextcloud (see the help).", [host]),
      unreachable: tx("The server {0} cannot be reached. Check the address (and that it is reachable from this device).", [host]),
    }[kind]
    super(msg)
    this.kind = kind
  }
}

async function diagnose(url) {
  if (window.location.protocol === 'https:' && url.startsWith('http:')) return 'mixed'
  try {
    await fetch(url, { mode: 'no-cors', cache: 'no-store' })
    return 'cors' // reachable, but the real request was blocked: CORS
  } catch {
    return 'unreachable'
  }
}

// fetch-like call; returns { ok, status, headers.get(), text(), arrayBuffer(), json() }.
export async function davFetch(url, opts = {}) {
  const method = (opts.method || 'GET').toUpperCase()
  if (isNative()) {
    const bytes = await bodyBytes(opts.body instanceof URLSearchParams ? opts.body.toString() : opts.body)
    const headers = { ...(opts.headers || {}) }
    if (opts.body instanceof URLSearchParams && !headers['Content-Type']) headers['Content-Type'] = 'application/x-www-form-urlencoded'
    let r
    try {
      r = await DavHttp.request({ url, method, headers, body: bytes ? toB64(bytes) : undefined })
    } catch (e) {
      throw Object.assign(new DavNetworkError('unreachable', url), { detail: e.message })
    }
    const data = fromB64(r.body)
    const h = r.headers || {}
    return {
      ok: r.status >= 200 && r.status < 300, status: r.status,
      headers: { get: (n) => h[n.toLowerCase()] ?? null },
      arrayBuffer: async () => data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
      text: async () => new TextDecoder().decode(data),
      json: async () => JSON.parse(new TextDecoder().decode(data)),
    }
  }
  const target = viaRelay(url)
  try {
    // Each request uses its explicit DAV credentials. Browser cookies and cached
    // files must not make a paused/revoked invitation look as if it still works.
    return await fetch(target, { ...opts, credentials: 'omit', cache: 'no-store' })
  } catch (e) {
    if (target !== url) throw Object.assign(new DavNetworkError('unreachable', url), { detail: e.message })
    throw new DavNetworkError(await diagnose(url), url)
  }
}
