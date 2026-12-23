// In-app notifications:
//  - local events (sync, sharing, import);
//  - messages sent by the author (signed JSON feed, published with scripts/notify.mjs);
//  - new version detected automatically on GitHub (latest release, otherwise latest tag).
import { db, uid, now, useLive } from './db'
import { cfg, APP_VERSION } from './config'
import { tx } from './i18n'

export async function notify({ id, title, body = '', kind = 'info', link = '' }) {
  const key = id || uid()
  if (id && (await db.notifications.get(id))) return
  await db.notifications.put({ id: key, title, body, kind, link, createdAt: now(), read: 0 })
  window.dispatchEvent(new CustomEvent('notification', { detail: { title, body } }))
}

export const useUnreadCount = () => useLive(() => db.notifications.filter((n) => !n.read).count(), [], 0)
export const useNotifications = () => useLive(() => db.notifications.orderBy('createdAt').reverse().toArray(), [], [])
export const markAllRead = () => db.notifications.toCollection().modify({ read: 1 })
export const clearNotifications = () => db.notifications.clear()

const parts = (v) => String(v || '').replace(/^v/i, '').split('+')[0].split('-')
export function newer(a, b) {
  const [va, ...preA] = parts(a), [vb, ...preB] = parts(b)
  const pa = va.split('.').map((x) => parseInt(x, 10) || 0), pb = vb.split('.').map((x) => parseInt(x, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0)
  if (!preA.length || !preB.length) return !preA.length && !!preB.length
  const aa = preA.join('-').split('.'), bb = preB.join('-').split('.')
  for (let i = 0; i < Math.max(aa.length, bb.length); i++) {
    if (aa[i] === bb[i]) continue
    if (aa[i] == null || bb[i] == null) return aa[i] != null
    const na = /^\d+$/.test(aa[i]), nb = /^\d+$/.test(bb[i])
    if (na && nb) return Number(aa[i]) > Number(bb[i])
    if (na !== nb) return !na
    return aa[i] > bb[i]
  }
  return false
}

// ---------- Signature check (ECDSA P-256 / SHA-256) ----------
// Signed text: same fields and same order as in scripts/notify.mjs.
export const signedText = (it) => [it.id, it.date, it.title, it.body, it.link, it.minVersion, it.maxVersion].map((x) => x || '').join('\n')
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
let keyP
function publicKey() {
  const k = cfg('notifyPublicKey')
  if (!k || !crypto.subtle) return null
  keyP ||= crypto.subtle.importKey('spki', b64(k), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
  return keyP
}
async function isAuthentic(text, sig) {
  const key = publicKey()
  if (!cfg('notifyPublicKey')) return true // no public key configured: trusted local feed
  if (!key || !sig) return false
  try { return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await key, b64(sig), new TextEncoder().encode(text)) } catch { return false }
}

// ---------- Messages from the author ----------
// Message sources: the site’s file and the GitHub repository’s file (the only up-to-date one in the Android app).
export function feedUrls() {
  const u = cfg('notificationsUrl')
  const repo = cfg('githubRepo')
  const raw = repo ? `https://raw.githubusercontent.com/${repo}/${cfg('githubBranch') || 'main'}/public/notifications.json` : ''
  return [...new Set([u, raw].filter(Boolean))]
}

export async function checkFeed() {
  if (!navigator.onLine) return
  for (const url of feedUrls()) {
    try {
      const r = await fetch(url, { cache: 'no-cache' })
      if (!r.ok) continue
      const feed = await r.json()
      for (const it of feed.items || []) {
        if (!it.id || !it.title) continue
        if (it.minVersion && newer(it.minVersion, APP_VERSION)) continue
        if (it.maxVersion && newer(APP_VERSION, it.maxVersion)) continue
        if (await db.notifications.get(`feed:${it.id}`)) continue
        if (!(await isAuthentic(signedText(it), it.sig))) { console.warn(tx("Unsigned notification ignored"), it.id); continue }
        await notify({ id: `feed:${it.id}`, title: it.title, body: it.body, link: it.link, kind: 'news' })
      }
    } catch { /* source unavailable: retry later */ }
  }
}

// ---------- New version on GitHub ----------
// Result of the last check, used by the update banner: { version, url, apk, notes, checkedAt }
const UPDATE_KEY = 'biblio.update'
export function getUpdate() {
  try {
    const u = JSON.parse(localStorage.getItem(UPDATE_KEY))
    return u && u.repo === cfg('githubRepo') && newer(u.version, APP_VERSION) ? u : null
  } catch { return null }
}

// Release body (markdown) to a short plain text: no headings, bold, links, code or "Full Changelog" line.
export function releaseNotes(body) {
  return String(body || '').split('\n')
    .map((l) => l.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]+>/g, '').replace(/https?:\/\/\S+/g, '').replace(/[*_`~]+/g, '').replace(/^[#>\-+\s]+/, '').trim())
    .filter((l) => l && !/^full changelog\b/i.test(l) && !/^what.s changed\b/i.test(l))
    .slice(0, 3).join(' · ')
}

// force: manual check from Settings (ignores the hourly limit). Returns the available update or null.
export async function checkGithubRelease({ force = false } = {}) {
  const repo = cfg('githubRepo')
  if (!repo || !navigator.onLine) return getUpdate()
  const checkKey = `biblio.gh.lastCheck:${repo}`
  const last = Number(localStorage.getItem(checkKey) || 0)
  if (!force && Date.now() - last < 3600e3) return getUpdate() // GitHub API without an account: 60 requests/h per IP
  let version, url, apk, notes, apkSize, apkSha256
  const r = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' })
  if (r.ok) {
    const rel = await r.json()
    version = rel.tag_name
    url = rel.html_url
    const asset = (rel.assets || []).find((a) => /\.apk$/i.test(a.name))
    apk = asset?.browser_download_url
    apkSize = asset?.size || 0
    apkSha256 = asset?.digest || ''
    notes = releaseNotes(rel.body)
  } else if (r.status === 404) {
    const t = await fetch(`https://api.github.com/repos/${repo}/tags?per_page=30`, { cache: 'no-store' })
    if (!t.ok) throw new Error(tx('GitHub: error {0}', [t.status]))
    const tags = (await t.json()).map((x) => x.name).filter((n) => /^v?\d+\.\d+/.test(n))
    version = tags.sort((a, b) => (newer(a, b) ? -1 : 1))[0]
    url = version && `https://github.com/${repo}/releases/tag/${version}`
  } else {
    throw new Error(r.status === 403 ? tx("GitHub: too many checks for now, try again later") : tx('GitHub: error {0}', [r.status]))
  }
  localStorage.setItem(checkKey, String(Date.now()))
  if (!version) return null
  const v = version.replace(/^v/i, '')
  const info = { repo, version: v, url: url || '', apk: apk || '', apkSize, apkSha256, notes: notes || '', checkedAt: Date.now() }
  localStorage.setItem(UPDATE_KEY, JSON.stringify(info))
  if (!newer(v, APP_VERSION)) return null
  window.dispatchEvent(new Event('update-available'))
  await notify({
    id: `update:${v}`, kind: 'update', title: tx("New version {0} available", [v]),
    body: tx("You are using version {0}.{1}", [APP_VERSION, notes ? ` ${notes}` : '']),
    link: (isNativeApp() && apk) || url || '',
  })
  return info
}
const isNativeApp = () => !!window.Capacitor?.isNativePlatform?.()

export async function checkAll() {
  await checkFeed()
  await checkGithubRelease().catch(() => {})
}

// ---------- Housekeeping at startup ----------
const VERSION_KEY = 'biblio.lastVersion'
// Never throws: a storage failure must not block the feed or release checks.
export async function runStartupHousekeeping() {
  try {
    await db.notifications.delete('feed:welcome-1.1') // hard-coded welcome message of old feeds
    const stale = await db.notifications.filter((n) => typeof n.id === 'string' && n.id.startsWith('update:') && !newer(n.id.slice(7), APP_VERSION)).primaryKeys()
    if (stale.length) await db.notifications.bulkDelete(stale)
    // The table must not grow forever: only the newest 200 are kept.
    const old = await db.notifications.orderBy('createdAt').reverse().offset(200).primaryKeys()
    if (old.length) await db.notifications.bulkDelete(old)
  } catch { /* ignored */ }
  try {
    const last = localStorage.getItem(VERSION_KEY)
    if (last && newer(APP_VERSION, last)) {
      await notify({ id: `updated:${APP_VERSION}`, kind: 'info', title: tx("BookCraft was updated to version {0}", [APP_VERSION]) })
    }
    localStorage.setItem(VERSION_KEY, APP_VERSION)
  } catch { /* ignored */ }
}

// At startup, every hour, and whenever the app comes back to the foreground.
export function startFeed() {
  runStartupHousekeeping().then(checkAll, checkAll)
  setInterval(() => document.visibilityState === 'visible' && checkAll(), 3600e3) // not in the background
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && checkGithubRelease().catch(() => {}))
}
