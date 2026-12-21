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
  if (!lib) return <Page title="Synchronisation" back="/reglages"><Empty title="Bibliothèque introuvable" /></Page>

  const choose = async (p) => {
    if (accounts[p]) return setProvider(p)
    if (p === 'webdav') return setDav(true)
    if (!clientIdFor(p)) return toast(`La connexion ${PROVIDER_INFO[p].label} n’est pas encore activée dans cette version de l’app.`)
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
      toast('Synchronisation activée')
      setProvider(null)
    } catch (e) { toast(e.message) }
    setBusy(false)
  }

  const official = async () => {
    try {
      const f = provider === 'onedrive' ? await pickOneDriveFolder() : await pickGoogle('folder')
      if (f) useFolder(f)
    } catch (e) { toast(`${e.message} — utilisez l’explorateur ci-dessous`) }
  }

  const s = lib.sync
  return (
    <Page title="Synchronisation" back="/reglages" sub={lib.name}>
      {s && !provider && (
        <>
          <Label>Synchronisation actuelle</Label>
          <Card>
            <Row icon="cloud" color={PROVIDER_INFO[s.provider].color} title={PROVIDER_INFO[s.provider].label}
              sub={`Dossier « ${s.folder?.name || s.folder?.path || 'racine'} » · ${s.fileName} · dernière synchro ${timeAgo(s.lastSync)}`} />
            <Row icon="refresh" color="#3e7bfa" title={busy ? 'Synchronisation…' : 'Synchroniser maintenant'} onClick={async () => {
              setBusy(true)
              try { await syncLibrary(lib.id); toast('Synchronisé') } catch (e) { toast(e.message) }
              setBusy(false)
            }} />
            <Row icon="folder" color="#f2b33d" title="Changer d’emplacement" onClick={() => setProvider(s.provider)} />
            <Row icon="users" color="#24a148" title="Partager avec des abonnés" chevron to={`/partage?lib=${lib.id}`} />
            <Row icon="close" color="#e5484d" danger title="Arrêter la synchronisation" sub="Les livres restent sur cet appareil et sur le cloud"
              onClick={() => updateLibrary(lib.id, { sync: null }).then(() => toast('Synchronisation arrêtée'))} />
          </Card>
        </>
      )}

      {!provider && (
        <>
          <Label>{s ? 'Changer de service' : 'Où enregistrer cette bibliothèque ?'}</Label>
          <Card>
            {Object.entries(PROVIDER_INFO).map(([p, info]) => (
              <Row key={p} icon="cloud" color={info.color} title={info.label}
                sub={accounts[p] ? 'Connecté · choisir le dossier' : p === 'webdav' ? 'Nextcloud, ownCloud, Synology, Koofr…' : 'Se connecter sur la page officielle'}
                chevron onClick={() => choose(p)} />
            ))}
          </Card>
          <div className="hint">Le fichier de la bibliothèque est enregistré sur votre cloud. Les abonnés à qui vous la partagez y accèdent directement : la base partagée reste chez vous.</div>
        </>
      )}

      {provider && (
        <>
          <Label>Choisissez le dossier · {PROVIDER_INFO[provider].label}</Label>
          {(provider === 'onedrive' || provider === 'gdrive') && (
            <Card>
              <Row icon="globe" color={PROVIDER_INFO[provider].color} title={`Ouvrir le sélecteur ${PROVIDER_INFO[provider].label}`}
                sub="Choisissez l’emplacement directement dans l’interface du service" chevron onClick={official} />
            </Card>
          )}
          {busy ? <div className="spinner" /> : <FolderPicker provider={provider} onPick={({ folder }) => useFolder(folder)} />}
          <button className="btn text mt" onClick={() => setProvider(null)}><Icon name="back" size={18} /> Autre service</button>
        </>
      )}

      <WebDavSheet open={dav} onClose={() => setDav(false)} onDone={() => setProvider('webdav')} />
      {!s && !provider && <button className="btn text" onClick={() => navigate('/reglages')}>Plus tard</button>}
    </Page>
  )
}
