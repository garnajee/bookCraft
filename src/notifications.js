// Notifications internes à l'application :
//  - évènements locaux (synchro, partage, import) ;
//  - messages envoyés par l'auteur (flux JSON signé, publié avec scripts/notify.mjs) ;
//  - nouvelle version détectée automatiquement sur GitHub (dernière release, sinon dernier tag).
import { db, uid, now, useLive } from './db'
import { cfg, APP_VERSION } from './config'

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

const parts = (v) => String(v || '').replace(/^v/i, '').split(/[.+-]/).map((x) => parseInt(x, 10) || 0)
export function newer(a, b) {
  const pa = parts(a)
  const pb = parts(b)
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0)
  return false
}

// ---------- Vérification de signature (ECDSA P-256 / SHA-256) ----------
// Texte signé : mêmes champs et même ordre que dans scripts/notify.mjs.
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
  if (!cfg('notifyPublicKey')) return true // pas de clé publique configurée : flux local de confiance
  if (!key || !sig) return false
  try { return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await key, b64(sig), new TextEncoder().encode(text)) } catch { return false }
}

// ---------- Messages de l'auteur ----------
// Sources des messages : le fichier du site et celui du dépôt GitHub (seul à jour dans l'app Android).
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
        if (!(await isAuthentic(signedText(it), it.sig))) { console.warn('Notification non signée ignorée', it.id); continue }
        await notify({ id: `feed:${it.id}`, title: it.title, body: it.body, link: it.link, kind: 'news' })
      }
    } catch { /* source indisponible : réessai plus tard */ }
  }
}

// ---------- Nouvelle version sur GitHub ----------
export async function checkGithubRelease() {
  const repo = cfg('githubRepo')
  if (!repo || !navigator.onLine) return
  const last = Number(localStorage.getItem('biblio.gh.lastCheck') || 0)
  if (Date.now() - last < 3 * 3600e3) return // limite de l'API GitHub sans compte : on reste très en dessous
  localStorage.setItem('biblio.gh.lastCheck', String(Date.now()))
  try {
    let version, link, apk
    const r = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } })
    if (r.ok) {
      const rel = await r.json()
      version = rel.tag_name
      link = rel.html_url
      apk = (rel.assets || []).find((a) => /\.apk$/i.test(a.name))?.browser_download_url
    } else if (r.status === 404) {
      const t = await fetch(`https://api.github.com/repos/${repo}/tags?per_page=30`)
      if (!t.ok) return
      const tags = (await t.json()).map((x) => x.name).filter((n) => /^v?\d+\.\d+/.test(n))
      version = tags.sort((a, b) => (newer(a, b) ? -1 : 1))[0]
      link = version && `https://github.com/${repo}/releases/tag/${version}`
    }
    if (version && newer(version, APP_VERSION)) {
      const v = version.replace(/^v/i, '')
      await notify({
        id: `update:${v}`, kind: 'update', title: `Nouvelle version ${v} disponible`,
        body: `Vous utilisez la version ${APP_VERSION}.${apk ? ' L’APK Android est joint à la publication.' : ''}`,
        link: link || '',
      })
    }
  } catch { /* GitHub injoignable : réessai plus tard */ }
}

export async function checkAll() {
  await checkFeed()
  await checkGithubRelease()
}

export function startFeed() {
  checkAll()
  setInterval(checkAll, 3 * 60 * 60 * 1000)
}
