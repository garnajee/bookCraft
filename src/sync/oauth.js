// Connexion OAuth (PKCE), comme MSAL : « Se connecter » ouvre la page officielle du service dans
// un navigateur restreint intégré, puis revient à l'app.
//  - site web : fenêtre de connexion (pop-up) qui se ferme seule une fois connecté ;
//  - app Android : onglet de navigateur intégré (Custom Tab) puis retour à l'app par un lien profond.
import { cfg } from '../config'
import { isNative, postForm } from '../platform'

const TOKENS = 'biblio.tokens'
const PENDING = 'biblio.oauth.pending'
export const APP_SCHEME = 'fr.garnajee.bibliotheque'

export function getToken(provider) {
  try { return (JSON.parse(localStorage.getItem(TOKENS)) || {})[provider] || null } catch { return null }
}
export function setToken(provider, tok) {
  let all = {}
  try { all = JSON.parse(localStorage.getItem(TOKENS)) || {} } catch { /* vide */ }
  if (tok) all[provider] = tok
  else delete all[provider]
  localStorage.setItem(TOKENS, JSON.stringify(all))
  window.dispatchEvent(new Event('accounts'))
}

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
function randomString(n = 64) {
  const a = new Uint8Array(n)
  crypto.getRandomValues(a)
  return b64url(a).slice(0, n)
}
async function challenge(verifier) {
  return b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
}

export const PROVIDERS_OAUTH = {
  onedrive: {
    clientKey: 'onedriveClientId',
    authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    scope: 'openid profile email offline_access User.Read Files.ReadWrite.All',
    extra: { prompt: 'select_account' },
  },
  dropbox: {
    clientKey: 'dropboxAppKey',
    authorize: 'https://www.dropbox.com/oauth2/authorize',
    token: 'https://api.dropboxapi.com/oauth2/token',
    extra: { token_access_type: 'offline' },
  },
  gdrive: {
    clientKey: 'googleClientId',
    nativeClientKey: 'googleNativeClientId',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scope: 'https://www.googleapis.com/auth/drive email profile',
    extra: { prompt: 'select_account', access_type: 'offline' },
  },
}

export function clientIdFor(provider) {
  const p = PROVIDERS_OAUTH[provider]
  if (isNative() && p.nativeClientKey && cfg(p.nativeClientKey)) return cfg(p.nativeClientKey)
  return cfg(p.clientKey)
}

// Adresse de retour : la page /oauth/ du site, ou un lien profond vers l'app Android.
export function redirectUri(provider) {
  if (!isNative()) return `${window.location.origin}/oauth/`
  if (provider === 'gdrive') {
    // Google (client « iOS »/natif) : schéma inversé de l'ID client.
    const id = clientIdFor('gdrive').replace(/\.apps\.googleusercontent\.com$/, '')
    return `com.googleusercontent.apps.${id}:/oauth2redirect`
  }
  return `${APP_SCHEME}://oauth`
}

let waiting = null // { resolve, reject, popup }

export async function startOAuth(provider) {
  const p = PROVIDERS_OAUTH[provider]
  const clientId = clientIdFor(provider)
  if (!clientId) throw new Error("Identifiant d'application manquant : renseignez-le dans Réglages › Identifiants des services.")
  // La fenêtre est ouverte tout de suite (dans le geste de l'utilisateur) pour ne pas être bloquée.
  const popup = !isNative() ? window.open('', 'biblio-oauth', 'width=520,height=680,menubar=no,toolbar=no,location=yes') : null
  const state = randomString(24)
  const verifier = randomString(64)
  const params = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri(provider), state, response_type: 'code',
    code_challenge: await challenge(verifier), code_challenge_method: 'S256', ...(p.extra || {}),
  })
  if (p.scope) params.set('scope', p.scope)
  // Google, client « Application Web » : pas d'échange de code sans secret, on reçoit le jeton directement.
  const implicit = provider === 'gdrive' && !isNative()
  if (implicit) {
    for (const k of ['code_challenge', 'code_challenge_method', 'access_type']) params.delete(k)
    params.set('response_type', 'token')
    params.set('include_granted_scopes', 'true')
  }
  const pending = { provider, state, verifier, returnTo: window.location.pathname + window.location.search, mode: isNative() ? 'native' : popup ? 'popup' : 'redirect' }
  localStorage.setItem(PENDING, JSON.stringify(pending))
  const url = `${p.authorize}?${params}`

  if (isNative()) {
    const { Browser } = await import('@capacitor/browser')
    const done = new Promise((resolve, reject) => { waiting = { resolve, reject } })
    await Browser.open({ url, presentationStyle: 'popover', toolbarColor: '#ffffff' })
    return done
  }
  if (!popup) { window.location.assign(url); return new Promise(() => {}) }
  popup.location.href = url
  return new Promise((resolve, reject) => {
    waiting = { resolve, reject, popup }
    // Si le service coupe le lien avec la fenêtre (COOP), la fin de connexion est détectée via le stockage partagé.
    const onStorage = (e) => {
      if (e.key !== PENDING || e.newValue || !getToken(provider) || !waiting) return
      window.removeEventListener('storage', onStorage)
      try { popup.close() } catch { /* déjà fermée */ }
      waiting.resolve(provider)
      waiting = null
    }
    window.addEventListener('storage', onStorage)
    const timer = setInterval(() => {
      if (popup.closed) {
        clearInterval(timer)
        // La fenêtre a pu se fermer après succès : on vérifie le jeton.
        setTimeout(() => {
          if (!waiting) return
          if (getToken(provider) && !localStorage.getItem(PENDING)) waiting.resolve(provider)
          else waiting.reject(new Error('Connexion annulée'))
          waiting = null
        }, 400)
      }
    }, 500)
  })
}

// Messages de la fenêtre de connexion (site web).
window.addEventListener('message', (e) => {
  if (e.origin !== window.location.origin || e.data?.type !== 'biblio-oauth' || !waiting) return
  e.data.ok ? waiting.resolve(e.data.provider) : waiting.reject(new Error(e.data.error || 'Connexion refusée'))
  waiting = null
})

// Retour dans l'app Android par lien profond.
export async function initNativeOAuth() {
  if (!isNative()) return
  const { App } = await import('@capacitor/app')
  App.addListener('appUrlOpen', async ({ url }) => {
    if (!/oauth/.test(url)) return
    const { Browser } = await import('@capacitor/browser')
    Browser.close().catch(() => {})
    try {
      const p = await finishOAuth(url)
      waiting?.resolve(p.provider)
    } catch (e) { waiting?.reject(e) }
    waiting = null
  })
}

// Finalise la connexion : échange du code contre un jeton (dans la fenêtre de connexion, ou dans l'app).
export async function finishOAuth(fromUrl = window.location.href) {
  const pending = JSON.parse(localStorage.getItem(PENDING) || 'null')
  if (!pending) throw new Error('Aucune connexion en cours.')
  const u = new URL(fromUrl.replace(/^([a-z.]+):\/(?!\/)/, '$1://x/'))
  const q = new URLSearchParams(u.search)
  const h = new URLSearchParams(u.hash.replace(/^#/, ''))
  if ((q.get('state') || h.get('state')) !== pending.state) throw new Error('Réponse de connexion inattendue.')
  const err = q.get('error_description') || q.get('error') || h.get('error')
  if (err) throw new Error(err)
  if (h.get('access_token')) {
    setToken(pending.provider, { access: h.get('access_token'), expires: Date.now() + (Number(h.get('expires_in') || 3600) - 60) * 1000 })
    localStorage.removeItem(PENDING)
    return pending
  }
  const p = PROVIDERS_OAUTH[pending.provider]
  const body = {
    client_id: clientIdFor(pending.provider), grant_type: 'authorization_code', code: q.get('code'),
    redirect_uri: redirectUri(pending.provider), code_verifier: pending.verifier,
  }
  if (pending.provider === 'onedrive') body.scope = p.scope
  const r = await postForm(p.token, body)
  if (!r.ok) throw new Error(r.data?.error_description || r.data?.error || 'Échec de la connexion')
  setToken(pending.provider, { access: r.data.access_token, refresh: r.data.refresh_token, expires: Date.now() + ((r.data.expires_in || 3600) - 60) * 1000 })
  localStorage.removeItem(PENDING)
  return pending
}

export class AuthNeeded extends Error {
  constructor(provider) { super('Reconnexion nécessaire'); this.provider = provider; this.auth = true }
}

// Jeton valide, rafraîchi automatiquement.
export async function accessToken(provider) {
  const tok = getToken(provider)
  if (!tok) throw new AuthNeeded(provider)
  if (Date.now() < tok.expires) return tok.access
  if (!tok.refresh) { setToken(provider, null); throw new AuthNeeded(provider) }
  const p = PROVIDERS_OAUTH[provider]
  const body = { client_id: clientIdFor(provider), grant_type: 'refresh_token', refresh_token: tok.refresh }
  if (provider === 'onedrive') body.scope = p.scope
  const r = await postForm(p.token, body)
  if (!r.ok) { setToken(provider, null); throw new AuthNeeded(provider) }
  const next = { access: r.data.access_token, refresh: r.data.refresh_token || tok.refresh, expires: Date.now() + ((r.data.expires_in || 3600) - 60) * 1000 }
  setToken(provider, next)
  return next.access
}
