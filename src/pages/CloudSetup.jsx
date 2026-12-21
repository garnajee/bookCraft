import { useState } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { Page, Card, Row, Label, Empty, timeAgo, useToast } from '../components/Ui'
import Icon from '../components/Icon'
import FolderPicker from '../components/FolderPicker'
import { db, useLive, updateLibrary } from '../db'
import { PROVIDER_INFO, getProvider } from '../sync/providers'
import { startOAuth, clientIdFor } from '../sync/oauth'
import { pickOneDriveFolder, pickGoogle } from '../sync/pickers'
import { syncLibrary, syncFileName } from '../sync/engine'
import { useAccounts, WebDavSheet } from './Settings'

export default function CloudSetup() {
  const [params] = useSearchParams()
  const libId = params.get('lib')
  const navigate = useNavigate()
  const toast = useToast()
  const lib = useLive(() => db.libraries.get(libId || ''), [libId])
  const accounts = useAccounts()
  const [provider, setProvider] = useState(params.get('provider') || null)
  const [dav, setDav] = useState(false)
  const [busy, setBusy] = useState(false)

  if (lib === undefined) return null
  if (!lib) return <Page title="Sync" back="/settings"><Empty title="Library not found" /></Page>

  const choose = async (p) => {
    if (accounts[p]) return setProvider(p)
    if (p === 'webdav') return setDav(true)
    if (!clientIdFor(p)) return toast(`Signing in to ${PROVIDER_INFO[p].label} is not enabled in this version of the app yet.`)
    try { await startOAuth(p); setProvider(p) } catch (e) { toast(e.message) }
  }

  const useFolder = async (folder) => {
    if (!folder) return
    setBusy(true)
    try {
      let owner = ''
      try { const a = await getProvider(provider).account(); owner = a.detail || a.name } catch { /* facultatif */ }
      await updateLibrary(lib.id, { owner, sync: { provider, folder, fileName: syncFileName(lib), file: null, etag: '', lastSync: 0 } })
      await syncLibrary(lib.id)
      toast('Sync enabled')
      setProvider(null)
    } catch (e) { toast(e.message) }
    setBusy(false)
  }

  const official = async () => {
    try {
      const f = provider === 'onedrive' ? await pickOneDriveFolder() : await pickGoogle('folder')
      if (f) useFolder(f)
    } catch (e) { toast(`${e.message} — use the browser below`) }
  }

  const s = lib.sync
  return (
    <Page title="Sync" back="/settings" sub={lib.name}>
      {s && !provider && (
        <>
          <Label>Current sync</Label>
          <Card>
            <Row icon="cloud" color={PROVIDER_INFO[s.provider].color} title={PROVIDER_INFO[s.provider].label}
              sub={`Folder “${s.folder?.name || s.folder?.path || 'root'}” · ${s.fileName} · last sync ${timeAgo(s.lastSync)}`} />
            <Row icon="refresh" color="#3e7bfa" title={busy ? 'Syncing…' : 'Sync now'} onClick={async () => {
              setBusy(true)
              try { await syncLibrary(lib.id); toast('Synced') } catch (e) { toast(e.message) }
              setBusy(false)
            }} />
            <Row icon="folder" color="#f2b33d" title="Change location" onClick={() => setProvider(s.provider)} />
            <Row icon="users" color="#24a148" title="Share with followers" chevron to={`/share?lib=${lib.id}`} />
            <Row icon="close" color="#e5484d" danger title="Stop syncing" sub="Books stay on this device and in the cloud"
              onClick={() => updateLibrary(lib.id, { sync: null }).then(() => toast('Sync stopped'))} />
          </Card>
        </>
      )}

      {!provider && (
        <>
          <Label>{s ? 'Change service' : 'Where should this library be saved?'}</Label>
          <Card>
            {Object.entries(PROVIDER_INFO).map(([p, info]) => (
              <Row key={p} icon="cloud" color={info.color} title={info.label}
                sub={accounts[p] ? 'Connected · choose the folder' : p === 'webdav' ? 'Nextcloud, ownCloud, Synology, Koofr…' : 'Sign in on the official page'}
                chevron onClick={() => choose(p)} />
            ))}
          </Card>
          <div className="hint">The library file is saved in your cloud. Followers you share it with access it directly: the shared database stays with you.</div>
        </>
      )}

      {provider && (
        <>
          <Label>Choose the folder · {PROVIDER_INFO[provider].label}</Label>
          {(provider === 'onedrive' || provider === 'gdrive') && (
            <Card>
              <Row icon="globe" color={PROVIDER_INFO[provider].color} title={`Open the picker: ${PROVIDER_INFO[provider].label}`}
                sub="Choose the location directly in the service’s interface" chevron onClick={official} />
            </Card>
          )}
          {busy ? <div className="spinner" /> : <FolderPicker provider={provider} onPick={({ folder }) => useFolder(folder)} />}
          <button className="btn text mt" onClick={() => setProvider(null)}><Icon name="back" size={18} /> Another service</button>
        </>
      )}

      <WebDavSheet open={dav} onClose={() => setDav(false)} onDone={() => setProvider('webdav')} />
      {!s && !provider && <button className="btn text" onClick={() => navigate('/settings')}>Later</button>}
    </Page>
  )
}
