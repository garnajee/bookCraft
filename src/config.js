// Réglages : valeurs saisies dans l'app > config.js (Docker) > variables de build.
const runtime = (typeof window !== 'undefined' && window.APP_CONFIG) || {}
const LS_KEY = 'biblio.settings'

/* global __APP_VERSION__ */
export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0'

const DEFAULTS = {
  googleBooksKey: import.meta.env.VITE_GOOGLE_BOOKS_KEY || '',
  // Identifiants d'application de l'éditeur, intégrés à la construction : l'utilisateur n'a rien à saisir,
  // il clique sur « Se connecter » et se connecte sur la page officielle du service.
  onedriveClientId: import.meta.env.VITE_ONEDRIVE_CLIENT_ID || '',
  googleClientId: import.meta.env.VITE_GOOGLE_CLIENT_ID || '',
  googleNativeClientId: import.meta.env.VITE_GOOGLE_NATIVE_CLIENT_ID || '',
  dropboxAppKey: import.meta.env.VITE_DROPBOX_APP_KEY || '',
  // Dépôt GitHub (compte/depot) : nouvelles versions (releases/tags) et messages de l'auteur.
  githubRepo: import.meta.env.VITE_GITHUB_REPO || 'garnajee/bookCraft',
  githubBranch: import.meta.env.VITE_GITHUB_BRANCH || 'main',
  notifyPublicKey: import.meta.env.VITE_NOTIFY_PUBLIC_KEY || '',
  // Adresse de la documentation (dépôt GitHub) et du flux de notifications : à renseigner quand le dépôt sera publié.
  docsUrl: import.meta.env.VITE_DOCS_URL || 'https://github.com/garnajee/bookCraft/blob/main',
  notificationsUrl: import.meta.env.VITE_NOTIFICATIONS_URL || '/notifications.json',
}

export function getSettings() {
  try { return JSON.parse(localStorage.getItem(LS_KEY)) || {} } catch { return {} }
}
export function saveSettings(patch) {
  const s = { ...getSettings(), ...patch }
  localStorage.setItem(LS_KEY, JSON.stringify(s))
  window.dispatchEvent(new Event('settings'))
  return s
}
export function cfg(name) {
  const s = getSettings()
  if (s[name]) return s[name]
  if (runtime[name]) return runtime[name]
  return DEFAULTS[name] || ''
}
export const appOrigin = () => window.location.origin
