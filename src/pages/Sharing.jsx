import { useEffect, useState } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { Page, Card, Row, Label, Sheet, Field, Empty, Spinner, useToast } from '../components/Ui'
import Icon from '../components/Icon'
import FolderPicker from '../components/FolderPicker'
import { db, useLive, updateLibrary, setCurrentLibraryId, now, pickColor } from '../db'
import { PROVIDER_INFO, getProvider, isConnected } from '../sync/providers'
import { startOAuth } from '../sync/oauth'
import { pickGoogle } from '../sync/pickers'
import { syncLibrary, makeInvite, readInvite, decodeSyncFile } from '../sync/engine'
import { useAccounts, WebDavSheet } from './Settings'
import { displayName, me } from '../profile'

const PENDING_CODE = 'biblio.join.code'
const isRoot = (f) => !f || f.id === '' || f.id === 'root' || f.path === '' || f.path === '/'

export default function Sharing() {
  const [params] = useSearchParams()
  if (params.get('join')) return <Join />
  return <Owner libId={params.get('lib')} />
}

// ---------- Côté propriétaire ----------
function Owner({ libId }) {
  const toast = useToast()
  const navigate = useNavigate()
  const lib = useLive(() => db.libraries.get(libId || ''), [libId])
  const [add, setAdd] = useState(false)
  const [who, setWho] = useState('')
  const [role, setRole] = useState('write')
  const [busy, setBusy] = useState(false)
  const [code, setCode] = useState('')

  if (lib === undefined) return null
  if (!lib) return <Page title="Partage" back="/reglages"><Empty title="Bibliothèque introuvable" /></Page>

  if (lib.role === 'follower') {
    return (
      <Page title="Partage" back="/reglages" sub={lib.name}>
        <Card>
          <Row icon="user" color="#24a148" title={lib.owner || 'Propriétaire'} sub="Propriétaire : la base est enregistrée sur son cloud" />
          <Row icon="cloud" color={PROVIDER_INFO[lib.sync?.provider]?.color} title={PROVIDER_INFO[lib.sync?.provider]?.label || '—'} sub={lib.readOnly ? 'Accès en lecture seule' : 'Vous pouvez ajouter et modifier des livres'} />
        </Card>
        <Members lib={lib} />
        {lib.followers?.length > 0 && (
          <>
            <Label>Accès cloud accordés</Label>
            <Card>{lib.followers.map((f) => <Row key={f.who} icon="user" color="#8e8e93" title={f.who} sub={f.role === 'read' ? 'Lecture seule' : 'Lecture et écriture'} />)}</Card>
          </>
        )}
      </Page>
    )
  }

  const s = lib.sync
  const p = s ? getProvider(s.provider, s.creds) : null
  const isDav = s?.provider === 'webdav'

  const share = async (publicLink) => {
    setBusy(true)
    try {
      if (!s.file) await syncLibrary(lib.id)
      const fresh = await db.libraries.get(lib.id)
      const r = await p.share(fresh.sync.folder, fresh.sync.file, publicLink ? '' : who.trim(), role)
      const follower = { who: publicLink ? 'Lien public' : who.trim(), role, permissionId: r.permissionId || '', addedAt: now(), via: fresh.sync.provider }
      const followers = [...(fresh.followers || []).filter((f) => f.who !== follower.who), follower]
      await updateLibrary(lib.id, { followers })
      const extra = { role }
      if (publicLink && r.token) extra.publicDav = { url: `${r.server}/public.php/webdav/`, user: r.token }
      setCode(makeInvite({ ...fresh, followers }, extra))
      setAdd(false)
      setWho('')
      toast(publicLink ? 'Lien de partage créé' : `${follower.who} a été invité`)
    } catch (e) { toast(e.message) }
    setBusy(false)
  }

  const remove = async (f) => {
    if (!confirm(`Retirer ${f.who} de la bibliothèque ?`)) return
    try { await p.unshare(s.folder, f.permissionId) } catch (e) { toast(`Accès à retirer aussi depuis ${PROVIDER_INFO[s.provider].label} : ${e.message}`) }
    await updateLibrary(lib.id, { followers: (lib.followers || []).filter((x) => x.who !== f.who) })
  }

  const shareCode = async (c) => {
    const text = `Rejoins ma bibliothèque « ${lib.name} » : dans l’app Bibliothèque › Réglages › Rejoindre une bibliothèque partagée, colle ce code :\n\n${c}`
    if (navigator.share) navigator.share({ title: 'Bibliothèque partagée', text }).catch(() => {})
    else { await navigator.clipboard?.writeText(c); toast('Code copié') }
  }

  return (
    <Page title="Partage" back="/reglages" sub={lib.name}>
      {!s ? (
        <Empty icon="cloud" title="Activez d’abord la synchronisation" text="La bibliothèque partagée est enregistrée sur votre cloud : vos abonnés y lisent et écrivent la même base.">
          <button className="btn primary" onClick={() => navigate(`/cloud?lib=${lib.id}`)}>Choisir un cloud</button>
        </Empty>
      ) : (
        <>
          {isRoot(s.folder) && (
            <Card pad><div className="muted">Pour partager, la bibliothèque doit être dans un dossier dédié (pas à la racine de votre cloud), car c’est ce dossier qui est partagé.</div>
              <button className="btn primary mt" onClick={() => navigate(`/cloud?lib=${lib.id}`)}>Choisir un dossier</button></Card>
          )}
          <Label>Abonnés</Label>
          <Card>
            <Row icon="user" color={lib.color} title={lib.owner || 'Vous'} sub="Propriétaire · base enregistrée sur votre cloud" />
            {(lib.followers || []).map((f) => (
              <Row key={f.who} icon={f.who === 'Lien public' ? 'link' : 'user'} color="#24a148" title={f.who}
                sub={`${f.role === 'read' ? 'Lecture seule' : 'Lecture et écriture'} · depuis le ${new Date(f.addedAt).toLocaleDateString('fr-FR')}`}
                end={<button className="icon-btn" aria-label={`Retirer ${f.who}`} onClick={() => remove(f)}><Icon name="close" /></button>} />
            ))}
            <Row icon="plus" color="#3e7bfa" title="Ajouter un abonné" onClick={() => setAdd(true)} disabled={isRoot(s.folder)} />
            {isDav && <Row icon="link" color="#0082c9" title="Créer un lien de partage (sans compte)" sub="Nextcloud : l’abonné n’a pas besoin de compte" onClick={() => share(true)} disabled={isRoot(s.folder) || busy} />}
          </Card>
          <Members lib={lib} />
          <Card>
            <Row icon="share" color="#9b51e0" title="Code d’invitation" sub="À envoyer à vos abonnés pour qu’ils rejoignent la bibliothèque" chevron onClick={() => setCode(makeInvite(lib, { role: 'write' }))} />
          </Card>
          <div className="hint">L’abonné reçoit l’accès au dossier sur {PROVIDER_INFO[s.provider].label}, puis colle le code dans son application. Chacun peut ensuite ajouter, modifier et prêter des livres : tout est fusionné à chaque synchronisation.</div>
        </>
      )}

      <Sheet open={add} onClose={() => setAdd(false)} title="Ajouter un abonné"
        actions={<><button className="btn text" onClick={() => setAdd(false)}>Annuler</button><button className="btn text" disabled={!who.trim() || busy} onClick={() => share(false)}>{busy ? 'Envoi…' : 'Inviter'}</button></>}>
        <div style={{ padding: '0 8px' }}>
          <Field label={isDav ? 'Nom d’utilisateur Nextcloud' : `Adresse e-mail du compte ${PROVIDER_INFO[s?.provider]?.label || ''}`} value={who} onChange={setWho} autoFocus />
          <Field label="Droits" value={role} onChange={setRole} options={[{ value: 'write', label: 'Lecture et écriture' }, { value: 'read', label: 'Lecture seule' }]} />
        </div>
      </Sheet>

      <Sheet open={!!code} onClose={() => setCode('')} title="Code d’invitation"
        actions={<><button className="btn text" onClick={() => setCode('')}>Fermer</button><button className="btn text" onClick={() => shareCode(code)}>Envoyer</button></>}>
        <div style={{ padding: '0 24px' }}>
          <div className="code-box">{code}</div>
          <div className="hint" style={{ padding: '10px 0 0' }}>Votre abonné colle ce code dans Réglages › Rejoindre une bibliothèque partagée.</div>
        </div>
      </Sheet>
    </Page>
  )
}

// ---------- Côté abonné ----------
function Join() {
  const toast = useToast()
  const navigate = useNavigate()
  const accounts = useAccounts()
  const [code, setCode] = useState(sessionStorage.getItem(PENDING_CODE) || '')
  const [invite, setInvite] = useState(null)
  const [step, setStep] = useState('code') // code | joining | locate | find
  const [findProvider, setFindProvider] = useState(null)
  const [dav, setDav] = useState(false)

  useEffect(() => {
    try { setInvite(code.trim() ? readInvite(code) : null) } catch { setInvite(null) }
  }, [code])

  const needsAccount = invite && !invite.publicDav && !accounts[invite.provider]

  const connect = async () => {
    sessionStorage.setItem(PENDING_CODE, code)
    if (invite.provider === 'webdav') return setDav(true)
    try { await startOAuth(invite.provider); toast('Compte connecté') } catch (e) { toast(e.message) }
  }

  const join = async () => {
    setStep('joining')
    const existing = await db.libraries.get(invite.id)
    if (existing) { setCurrentLibraryId(invite.id); sessionStorage.removeItem(PENDING_CODE); return navigate('/') }
    let folder = invite.folder
    let file = invite.file
    let creds
    if (invite.publicDav) { creds = invite.publicDav; folder = { path: '', name: invite.name }; file = { path: invite.fileName, name: invite.fileName } }
    else if (invite.provider === 'webdav' || invite.provider === 'dropbox') {
      // Le dossier partagé apparaît à la racine du compte de l'abonné.
      const last = (invite.folder?.path || '').split('/').filter(Boolean).pop() || ''
      folder = { path: invite.provider === 'dropbox' ? `/${last}` : last, name: last }
      file = null
    }
    await db.libraries.put({
      id: invite.id, name: invite.name, role: 'follower', readOnly: invite.role === 'read', owner: invite.owner,
      color: pickColor(invite.name), shelves: [], followers: [], createdAt: now(), updatedAt: 0,
      sync: { provider: invite.provider, folder, file, fileName: invite.fileName, creds, etag: '', lastSync: 0 },
    })
    try {
      await syncLibrary(invite.id)
      sessionStorage.removeItem(PENDING_CODE)
      setCurrentLibraryId(invite.id)
      toast(`Vous avez rejoint « ${invite.name} »`)
      navigate('/')
    } catch (e) {
      toast(`Fichier non trouvé automatiquement : ${e.message}`)
      setStep('locate')
    }
  }

  const located = async ({ folder, file }) => {
    const lib = await db.libraries.get(invite.id)
    await db.libraries.update(invite.id, { sync: { ...lib.sync, folder, file, fileName: file?.name || lib.sync.fileName } })
    try {
      await syncLibrary(invite.id)
      sessionStorage.removeItem(PENDING_CODE)
      setCurrentLibraryId(invite.id)
      navigate('/')
    } catch (e) { toast(e.message) }
  }

  // Nouvel appareil : retrouver sa propre bibliothèque déjà sur le cloud.
  const adopt = async ({ folder, file }) => {
    try {
      const p = getProvider(findProvider)
      const r = await p.read(file)
      const data = await decodeSyncFile(r.bytes)
      if (data.app !== 'bibliotheque') throw new Error('Ce fichier n’est pas une bibliothèque')
      const L = data.library
      let me = ''
      try { const a = await p.account(); me = a.detail || a.name } catch { /* facultatif */ }
      const mine = !L.owner || L.owner === me
      await db.libraries.put({
        ...L, role: mine ? 'owner' : 'follower', updatedAt: 0, followers: L.followers || [], shelves: L.shelves || [],
        sync: { provider: findProvider, folder, file, fileName: file.name, etag: '', lastSync: 0 },
      })
      await syncLibrary(L.id)
      setCurrentLibraryId(L.id)
      toast(`« ${L.name} » récupérée`)
      navigate('/')
    } catch (e) { toast(e.message) }
  }

  return (
    <Page title="Rejoindre" back="/reglages" sub="Bibliothèque partagée par un autre utilisateur">
      {step === 'code' && (
        <>
          <Card pad>
            <textarea className="input" style={{ minHeight: 110, padding: 0, borderRadius: 0 }} placeholder="Collez ici le code d’invitation (BIB1.…)" value={code} onChange={(e) => setCode(e.target.value)} />
          </Card>
          {code && !invite && <div className="hint" style={{ color: 'var(--danger)' }}>Code non reconnu</div>}
          {invite && (
            <Card>
              <Row icon="library" color={pickColor(invite.name)} title={invite.name} sub={`Partagée par ${invite.owner || 'un utilisateur'} · ${PROVIDER_INFO[invite.provider].label}${invite.role === 'read' ? ' · lecture seule' : ''}`} />
              {needsAccount ? (
                <Row icon="cloud" color={PROVIDER_INFO[invite.provider].color} title={`Se connecter à ${PROVIDER_INFO[invite.provider].label}`} sub="Avec le compte qui a reçu l’invitation" chevron onClick={connect} />
              ) : (
                <Row icon="check" color="#24a148" title="Rejoindre la bibliothèque" onClick={join} />
              )}
            </Card>
          )}
          <Label>Autre appareil</Label>
          <Card>
            <Row icon="refresh" color="#3e7bfa" title="Retrouver une bibliothèque sur mon cloud" sub="Ouvrir le fichier d’une bibliothèque déjà synchronisée" chevron onClick={() => setStep('find')} />
          </Card>
        </>
      )}

      {step === 'joining' && <Spinner />}

      {step === 'locate' && invite && (
        <>
          <div className="hint">Ouvrez le dossier partagé et touchez le fichier <b>{invite.fileName}</b>.</div>
          {invite.provider === 'gdrive' && (
            <Card><Row icon="globe" color="#1fa463" title="Ouvrir le sélecteur Google Drive" chevron onClick={async () => { const f = await pickGoogle('file'); if (f) located({ folder: { id: 'shared', name: 'Partagés' }, file: f }) }} /></Card>
          )}
          <FolderPicker provider={invite.provider} creds={invite.publicDav} mode="file" fileName={invite.fileName} onPick={(r) => r.file && located(r)} />
        </>
      )}

      {step === 'find' && (
        findProvider ? (
          <>
            <div className="hint">Ouvrez le dossier choisi lors de la synchronisation et touchez le fichier bibliotheque-….json.</div>
            <FolderPicker provider={findProvider} mode="file" onPick={(r) => r.file && adopt(r)} />
          </>
        ) : (
          <Card>
            {Object.entries(PROVIDER_INFO).map(([p, info]) => (
              <Row key={p} icon="cloud" color={info.color} title={info.label} sub={isConnected(p) ? 'Connecté' : 'Connectez d’abord ce compte (Réglages › Comptes cloud)'}
                chevron disabled={!isConnected(p)} onClick={() => setFindProvider(p)} />
            ))}
          </Card>
        )
      )}

      <WebDavSheet open={dav} onClose={() => setDav(false)} />
    </Page>
  )
}

// Membres connus de la bibliothèque (pseudo#code), mis à jour à chaque synchronisation.
function Members({ lib }) {
  const list = Object.entries(lib.members || {}).sort((a, b) => (a[1].role === 'owner' ? -1 : 1) - (b[1].role === 'owner' ? -1 : 1))
  if (!list.length) return null
  return (
    <>
      <Label>Membres</Label>
      <Card>
        {list.map(([id, m]) => (
          <Row key={id} icon="user" color={m.role === 'owner' ? lib.color : '#24a148'} title={`${displayName(m.pseudo, id)}${id === me() ? ' (vous)' : ''}`}
            sub={m.role === 'owner' ? 'Créateur · la base est sur son cloud' : 'Membre'} />
        ))}
      </Card>
      <div className="hint">Chacun voit qui a lu quel livre et les notes de chacun ; seules vos propres lectures et notes sont modifiables par vous.</div>
    </>
  )
}
