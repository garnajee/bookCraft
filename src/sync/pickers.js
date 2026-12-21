// Sélecteurs officiels des services : la personne choisit l'emplacement dans l'interface OneDrive ou Google Drive.
import { accessToken, getToken, clientIdFor, setToken } from './oauth'
import { cfg } from '../config'
import { postForm } from '../platform'

// ---------- OneDrive File Picker v8 (fenêtre hébergée par Microsoft) ----------
async function tokenForResource(resource) {
  const tok = getToken('onedrive')
  if (!resource || /graph\.microsoft\.com/.test(resource) || !tok?.refresh) return accessToken('onedrive')
  const scope = /onedrive\.com|live\.com/.test(resource) ? 'OneDrive.ReadWrite offline_access' : `${resource.replace(/\/$/, '')}/.default offline_access`
  const r = await postForm('https://login.microsoftonline.com/common/oauth2/v2.0/token', { client_id: clientIdFor('onedrive'), grant_type: 'refresh_token', refresh_token: tok.refresh, scope })
  const j = r.data
  if (!r.ok) return accessToken('onedrive')
  if (j.refresh_token) setToken('onedrive', { ...tok, refresh: j.refresh_token })
  return j.access_token
}

export function pickOneDriveFolder() {
  return new Promise(async (resolve, reject) => {
    const channelId = Math.random().toString(36).slice(2)
    const options = {
      sdk: '8.0',
      entry: { oneDrive: { files: {} } },
      authentication: {},
      messaging: { origin: window.location.origin, channelId },
      selection: { mode: 'single' },
      typesAndSources: { mode: 'folders', pivots: { oneDrive: true, recent: false, shared: true } },
      commands: { pick: { label: 'Choisir ce dossier' } },
    }
    const win = window.open('', 'onedrive-picker', 'width=1000,height=680')
    if (!win) return reject(new Error('Fenêtre bloquée : autorisez les fenêtres pop-up.'))
    let port
    const done = (v, err) => {
      window.removeEventListener('message', onWindowMessage)
      clearInterval(watch)
      try { win.close() } catch { /* déjà fermée */ }
      err ? reject(err) : resolve(v)
    }
    const onPortMessage = async ({ data: m }) => {
      if (m.type !== 'command') return
      port.postMessage({ type: 'acknowledge', id: m.id })
      const c = m.data
      if (c.command === 'authenticate') {
        try {
          const token = await tokenForResource(c.resource)
          port.postMessage({ type: 'result', id: m.id, data: { result: 'token', token } })
        } catch (e) { port.postMessage({ type: 'result', id: m.id, data: { result: 'error', error: { code: 'unableToObtainToken', message: e.message } } }) }
      } else if (c.command === 'pick') {
        const it = c.items?.[0]
        port.postMessage({ type: 'result', id: m.id, data: { result: 'success' } })
        done(it ? { id: it.id, driveId: it.parentReference?.driveId, name: it.name || 'Dossier', isFolder: true } : null)
      } else if (c.command === 'close') {
        done(null)
      } else {
        port.postMessage({ type: 'result', id: m.id, data: { result: 'error', error: { code: 'unsupportedCommand', message: c.command } } })
      }
    }
    const onWindowMessage = (e) => {
      if (e.source !== win) return
      const m = e.data
      if (m?.type === 'initialize' && m.channelId === channelId) {
        port = e.ports[0]
        port.addEventListener('message', onPortMessage)
        port.start()
        port.postMessage({ type: 'activate' })
      }
    }
    window.addEventListener('message', onWindowMessage)
    const watch = setInterval(() => { if (win.closed) done(null) }, 800)
    try {
      const token = await tokenForResource('https://api.onedrive.com')
      const url = `https://onedrive.live.com/picker?${new URLSearchParams({ filePicker: JSON.stringify(options), locale: 'fr-fr' })}`
      const form = win.document.createElement('form')
      form.setAttribute('action', url)
      form.setAttribute('method', 'POST')
      const input = win.document.createElement('input')
      input.type = 'hidden'; input.name = 'access_token'; input.value = token
      form.appendChild(input)
      win.document.body.appendChild(form)
      form.submit()
    } catch (e) { done(null, e) }
  })
}

// ---------- Google Picker ----------
let gapiReady
function loadGapi() {
  if (!gapiReady) {
    gapiReady = new Promise((res, rej) => {
      const s = document.createElement('script')
      s.src = 'https://apis.google.com/js/api.js'
      s.onload = () => window.gapi.load('picker', { callback: res, onerror: rej })
      s.onerror = () => rej(new Error('Google Picker indisponible'))
      document.head.appendChild(s)
    })
  }
  return gapiReady
}

// mode 'folder' : choisir un dossier ; mode 'file' : retrouver le fichier d'une bibliothèque partagée.
export async function pickGoogle(mode = 'folder') {
  const token = await accessToken('gdrive')
  await loadGapi()
  const g = window.google.picker
  return new Promise((resolve) => {
    const folders = new g.DocsView(g.ViewId.FOLDERS).setIncludeFolders(true).setSelectFolderEnabled(true).setMimeTypes('application/vnd.google-apps.folder').setParent('root')
    const shared = new g.DocsView(g.ViewId.DOCS).setIncludeFolders(true).setSelectFolderEnabled(mode === 'folder').setOwnedByMe(false)
    const files = new g.DocsView(g.ViewId.DOCS).setIncludeFolders(true).setMimeTypes('application/json')
    const b = new g.PickerBuilder()
      .setOAuthToken(token)
      .setLocale('fr')
      .setTitle(mode === 'folder' ? 'Choisir le dossier de sauvegarde' : 'Choisir le fichier de la bibliothèque partagée')
      .setCallback((data) => {
        if (data.action === g.Action.PICKED) {
          const d = data.docs[0]
          resolve({ id: d.id, name: d.name, isFolder: d.mimeType === 'application/vnd.google-apps.folder' })
        } else if (data.action === g.Action.CANCEL) resolve(null)
      })
    const key = cfg('googlePickerKey') || cfg('googleBooksKey')
    if (key) b.setDeveloperKey(key)
    const appId = (clientIdFor('gdrive') || '').split('-')[0]
    if (appId) b.setAppId(appId)
    if (mode === 'folder') b.addView(folders).addView(shared)
    else b.addView(files).addView(shared)
    b.enableFeature(g.Feature.SUPPORT_DRIVES)
    b.build().setVisible(true)
  })
}
