import { useState } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { Page, Card, Row, Label, Empty, Sheet, timeAgo, useToast } from '../components/Ui'
import Icon from '../components/Icon'
import FolderPicker from '../components/FolderPicker'
import { db, useLive, updateLibrary } from '../db'
import { PROVIDER_INFO, getProvider } from '../sync/providers'
import { startOAuth, clientIdFor } from '../sync/oauth'
import { pickOneDriveFolder, pickGoogle } from '../sync/pickers'
import { syncLibrary, syncFileName, findExistingLibraries, adoptExistingLibrary, retireSyncFile } from '../sync/engine'
import { useAccounts, WebDavSheet } from './Settings'
import { tx, txn } from '../i18n'
import { hasActiveAccess } from '../sync/invitations'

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
  const [found, setFound] = useState(null) // { folder, owner, list } : library files already in the chosen folder
  const [sel, setSel] = useState(0)
  const [askDelete, setAskDelete] = useState(false)

  if (lib === undefined) return null
  if (!lib) return <Page title={tx("Sync")} back="/settings"><Empty title={tx("Library not found")} /></Page>
  if (lib.role === 'follower') return <Page title={tx('Sync')} back="/settings" sub={lib.name}><Card>
    <Row icon="users" color="#24a148" title={tx('Sharing')} sub={tx('The owner manages this library’s cloud connection.')} chevron to={`/share?lib=${lib.id}`} />
  </Card></Page>

  const choose = async (p) => {
    if (hasActiveAccess(lib)) return toast(tx('Revoke active sharing accesses before changing or disconnecting cloud sync.'))
    if (accounts[p]) return setProvider(p)
    if (p === 'webdav') return setDav(true)
    if (!clientIdFor(p)) return toast(tx("Signing in to {0} is not enabled in this version of the app yet.", [PROVIDER_INFO[p].label]))
    try { await startOAuth(p); setProvider(p) } catch (e) { toast(e.message) }
  }

  const closeFound = () => { setFound(null); setSel(0); setAskDelete(false) }

  const useFolder = async (folder, owner = '', existing = null) => {
    if (!folder) return
    if (hasActiveAccess(lib)) return toast(tx('Revoke active sharing accesses before changing or disconnecting cloud sync.'))
    setBusy(true)
    try {
      if (!existing) {
        try { const a = await getProvider(provider).account(); owner = a.detail || a.name } catch { /* facultatif */ }
        // A library file is already there: ask before creating a second one.
        const list = await findExistingLibraries(lib, provider, folder).catch(() => [])
        if (list.length) { setFound({ folder, owner, list }); setBusy(false); return }
      }
      await updateLibrary(lib.id, { owner, sync: { provider, folder, fileName: syncFileName(lib), file: null, etag: '', lastSync: 0 } })
      await syncLibrary(lib.id)
      toast(tx("Sync enabled"))
      setProvider(null)
    } catch (e) { toast(e.message) }
    setBusy(false)
  }

  // "Use this library" / "Start fresh" on the file found in the folder.
  const resolveFound = async (action) => {
    const { folder, owner, list } = found
    const cand = list[sel] || list[0]
    closeFound()
    setBusy(true)
    try {
      if (action === 'use') {
        const id = await adoptExistingLibrary(lib.id, provider, folder, cand, owner)
        toast(tx("“{0}” restored", [cand.libName || cand.name]))
        setProvider(null)
        navigate(`/cloud?lib=${id}`, { replace: true })
      } else {
        await retireSyncFile(provider, cand, { remove: action === 'delete' })
        await useFolder(folder, owner, true)
      }
    } catch (e) { toast(e.message) }
    setBusy(false)
  }

  const official = async () => {
    try {
      const f = provider === 'onedrive' ? await pickOneDriveFolder() : await pickGoogle('folder')
      if (f) useFolder(f)
    } catch (e) { toast(tx("{0} — use the browser below", [e.message])) }
  }

  const s = lib.sync
  return (
    <Page title={tx("Sync")} back="/settings" sub={lib.name}>
      {s && !provider && (
        <>
          <Label>{tx("Current sync")}</Label>
          <Card>
            <Row icon="cloud" color={PROVIDER_INFO[s.provider].color} title={PROVIDER_INFO[s.provider].label}
              sub={tx("Folder “{0}” · {1} · last sync {2}", [s.folder?.name || s.folder?.path || 'root', s.fileName, timeAgo(s.lastSync)])} />
            <Row icon="refresh" color="#3e7bfa" title={busy ? tx("Syncing…") : tx("Sync now")} onClick={async () => {
              setBusy(true)
              try { await syncLibrary(lib.id); toast(tx("Synced")) } catch (e) { toast(e.message) }
              setBusy(false)
            }} />
            <Row icon="folder" color="#f2b33d" title={tx("Change location")} onClick={() => hasActiveAccess(lib) ? toast(tx('Revoke active sharing accesses before changing or disconnecting cloud sync.')) : setProvider(s.provider)} />
            <Row icon="users" color="#24a148" title={tx("Share with followers")} chevron to={`/share?lib=${lib.id}`} />
            <Row icon="close" color="#e5484d" danger title={tx("Stop syncing")} sub={tx("Books stay on this device and in the cloud")}
              onClick={() => hasActiveAccess(lib) ? toast(tx('Revoke active sharing accesses before changing or disconnecting cloud sync.')) : updateLibrary(lib.id, { sync: null }).then(() => toast(tx("Sync stopped")))} />
          </Card>
        </>
      )}

      {!provider && (
        <>
          <Label>{s ? tx("Change service") : tx("Where should this library be saved?")}</Label>
          <Card>
            {Object.entries(PROVIDER_INFO).map(([p, info]) => (
              <Row key={p} icon="cloud" color={info.color} title={info.label}
                sub={accounts[p] ? tx("Connected · choose the folder") : p === 'webdav' ? tx("Nextcloud, ownCloud, Synology, Koofr…") : tx("Sign in on the official page")}
                chevron onClick={() => choose(p)} />
            ))}
          </Card>
          <div className="hint">{tx("The library file is saved in your cloud. Followers you share it with access it directly: the shared database stays with you.")}</div>
        </>
      )}

      {provider && (
        <>
          <Label>{tx("Choose the folder ·")} {PROVIDER_INFO[provider].label}</Label>
          {(provider === 'onedrive' || provider === 'gdrive') && (
            <Card>
              <Row icon="globe" color={PROVIDER_INFO[provider].color} title={tx("Open the picker: {0}", [PROVIDER_INFO[provider].label])}
                sub={tx("Choose the location directly in the service’s interface")} chevron onClick={official} />
            </Card>
          )}
          {busy ? <div className="spinner" /> : <FolderPicker provider={provider} onPick={({ folder }) => useFolder(folder)} />}
          <button className="btn text mt" onClick={() => setProvider(null)}><Icon name="back" size={18} /> {tx("Another service")}</button>
        </>
      )}

      <Sheet open={!!found} onClose={closeFound} title={askDelete ? tx("Delete the existing file?") : tx("A library already exists here")}
        actions={<button className="btn text" onClick={askDelete ? () => setAskDelete(false) : closeFound}>{tx("Cancel")}</button>}>
        {found && (askDelete ? (
          <>
            <div className="hint">{tx("“{0}” will be permanently deleted from your cloud. This cannot be undone.", [(found.list[sel] || found.list[0]).name])}</div>
            <Card><Row icon="close" color="#e5484d" danger title={tx("Delete and start fresh")} onClick={() => resolveFound('delete')} /></Card>
          </>
        ) : (
          <>
            <div className="hint">{tx("This folder already contains a BookCraft library. Use it, or start from a clean one?")}</div>
            <Card>
              {found.list.map((c, i) => (
                <Row key={c.name} icon={i === sel ? 'check' : 'library'} color={i === sel ? '#24a148' : '#8e8e93'} title={c.libName || c.name}
                  sub={`${txn(c.books, "{0} book|{0} books")} · ${tx("saved {0}", [timeAgo(c.savedAt)])} · ${c.name}`} onClick={() => setSel(i)} />
              ))}
            </Card>
            <Card>
              <Row icon="check" color="#24a148" title={tx("Use this library")} sub={tx("Import it and use it for future syncs. Books on this device are kept and merged in.")} onClick={() => resolveFound('use')} />
              <Row icon="refresh" color="#3e7bfa" title={tx("Start fresh")} sub={tx("The existing file is renamed as a backup, then a new empty library is created.")} onClick={() => resolveFound('backup')} />
              <Row icon="close" color="#e5484d" danger title={tx("Delete it and start fresh")} onClick={() => setAskDelete(true)} />
            </Card>
          </>
        ))}
      </Sheet>
      <WebDavSheet open={dav} onClose={() => setDav(false)} onDone={() => setProvider('webdav')} />
      {!s && !provider && <button className="btn text" onClick={() => navigate('/settings')}>{tx("Later")}</button>}
    </Page>
  )
}
