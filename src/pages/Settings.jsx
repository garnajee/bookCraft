import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Page, Card, Row, Label, Sheet, Field, Switch, Bell, timeAgo, useToast } from '../components/Ui'
import { useProfile, setProfile, displayName, profileCode, readProfileCode, getProfile } from '../profile'
import { cacheStats, clearCoverCache, trimCoverCache, coverFormat } from '../covers'
import { getBorrowers, saveBorrowers } from '../components/LoanSheet'
import { useUnreadCount } from '../notifications'
import { feedback } from '../platform'
import { APP_VERSION } from '../config'
import Icon from '../components/Icon'
import { useLive, db, createLibrary, updateLibrary, deleteLibrary, setCurrentLibraryId, getCurrentLibraryId, pickColor } from '../db'
import { PROVIDER_INFO, isConnected, getProvider, getDavAccount, setDavAccount } from '../sync/providers'
import { startOAuth, setToken, APP_SCHEME, clientIdFor } from '../sync/oauth'
import { cfg, getSettings, saveSettings } from '../config'

const COLORS = ['#3e7bfa', '#f2994a', '#27ae60', '#eb5757', '#9b51e0', '#2d9cdb', '#e2b93b', '#4f4f4f']

export function useAccounts() {
  const [, force] = useState(0)
  useEffect(() => {
    const h = () => force((x) => x + 1)
    window.addEventListener('accounts', h)
    return () => window.removeEventListener('accounts', h)
  }, [])
  return Object.fromEntries(Object.keys(PROVIDER_INFO).map((p) => [p, isConnected(p)]))
}

function AccountName({ provider }) {
  const key = `biblio.account.${provider}`
  const [name, setName] = useState(localStorage.getItem(key) || '')
  useEffect(() => {
    getProvider(provider).account().then((a) => {
      const n = [a.name, a.detail].filter(Boolean).join(' · ')
      localStorage.setItem(key, n)
      setName(n)
    }).catch(() => {})
  }, [provider, key])
  return name || 'Connecté'
}

export function WebDavSheet({ open, onClose, onDone }) {
  const toast = useToast()
  const cur = getDavAccount() || {}
  const [url, setUrl] = useState(cur.url || '')
  const [user, setUser] = useState(cur.user || '')
  const [password, setPassword] = useState(cur.password || '')
  const [busy, setBusy] = useState(false)
  const fullUrl = () => {
    let u = url.trim()
    if (u && !/^https?:\/\//.test(u)) u = 'https://' + u
    // Pour Nextcloud, on complète l'adresse WebDAV à partir de l'adresse du serveur.
    if (u && !/remote\.php|\/dav|webdav/i.test(u) && user) u = u.replace(/\/$/, '') + `/remote.php/dav/files/${encodeURIComponent(user)}/`
    return u
  }
  const test = async () => {
    setBusy(true)
    const acc = { url: fullUrl(), user: user.trim(), password }
    try {
      await getProvider('webdav', acc).list({ path: '' })
      setDavAccount(acc)
      toast('Connexion WebDAV réussie')
      onDone?.()
      onClose()
    } catch (e) {
      toast(`${e.message}${/fetch/i.test(e.message) ? ' (adresse injoignable ou CORS : voir l’aide)' : ''}`)
    }
    setBusy(false)
  }
  return (
    <Sheet open={open} onClose={onClose} title="WebDAV / Nextcloud"
      actions={<><button className="btn text" onClick={onClose}>Annuler</button><button className="btn text" onClick={test} disabled={busy || !url}>{busy ? 'Test…' : 'Se connecter'}</button></>}>
      <div style={{ padding: '0 8px' }}>
        <Field label="Adresse du serveur" value={url} onChange={setUrl} placeholder="https://cloud.exemple.fr" />
        <Field label="Utilisateur" value={user} onChange={setUser} />
        <Field label="Mot de passe d’application" type="password" value={password} onChange={setPassword} />
      </div>
      <div className="hint" style={{ paddingTop: 8 }}>
        Nextcloud : créez un mot de passe d’application dans Paramètres › Sécurité. L’adresse WebDAV complète (…/remote.php/dav/files/utilisateur/) est déduite automatiquement.
        {cfg('davProxy') ? ' Le relais du serveur Docker est actif.' : ''}
      </div>
    </Sheet>
  )
}

export default function Settings() {
  const navigate = useNavigate()
  const toast = useToast()
  const libs = useLive(() => db.libraries.toArray(), [], [])
  const accounts = useAccounts()
  const [libSel, setLibSel] = useState(null)
  const [newLib, setNewLib] = useState(false)
  const [name, setName] = useState('')
  const [dav, setDav] = useState(false)
  const [keys, setKeys] = useState(false)
  const [theme, setTheme] = useState(getSettings().theme || 'system')
  const [k, setK] = useState({})
  const profile = useProfile()
  const [pseudoOpen, setPseudoOpen] = useState(false)
  const [pseudo, setPseudo] = useState('')
  const [codeOpen, setCodeOpen] = useState(false)
  const [codeIn, setCodeIn] = useState('')
  const [prefs, setPrefs] = useState(getSettings())
  const setPref = (patch) => setPrefs(saveSettings(patch))
  const [stats, setStats] = useState(null)
  const [fmt, setFmt] = useState('')
  const [people, setPeople] = useState(false)
  const [borrowers, setBorrowers] = useState(getBorrowers())
  const [newPerson, setNewPerson] = useState('')
  const unread = useUnreadCount()
  useEffect(() => { cacheStats().then(setStats); coverFormat().then(setFmt) }, [])

  // Le pseudo est partagé avec les membres des bibliothèques (synchro automatique ensuite).
  const savePseudo = async () => {
    const p = pseudo.trim().slice(0, 30)
    if (!p) return toast('Choisissez un pseudo')
    setProfile({ pseudo: p })
    for (const l of await db.libraries.toArray()) {
      const members = { ...(l.members || {}), [getProfile().id]: { pseudo: p, role: l.role === 'follower' ? 'follower' : 'owner', updatedAt: Date.now() } }
      await db.libraries.update(l.id, { members })
      if (l.sync) window.dispatchEvent(new CustomEvent('library-changed', { detail: l.id }))
    }
    setPseudoOpen(false)
    toast(`Vous êtes maintenant ${displayName(p, getProfile().id)}`)
  }
  // Même identité sur un autre appareil : les lectures et notes sont rattachées à ce profil.
  const importProfile = async () => {
    try {
      const j = readProfileCode(codeIn)
      const old = getProfile().id
      if (j.id !== old) {
        const books = (await db.books.toArray()).filter((b) => b.userData?.[old])
        for (const b of books) {
          const ud = { ...b.userData }
          if (!ud[j.id] || (ud[old].updatedAt || 0) > (ud[j.id].updatedAt || 0)) ud[j.id] = ud[old]
          delete ud[old]
          await db.books.update(b.id, { userData: ud })
        }
        for (const l of await db.libraries.toArray()) {
          const m = { ...(l.members || {}) }
          if (m[old]) { m[j.id] = { ...m[old], pseudo: j.pseudo || m[old].pseudo, updatedAt: Date.now() }; delete m[old] }
          await db.libraries.update(l.id, { members: m })
        }
      }
      setProfile({ id: j.id, pseudo: j.pseudo })
      setCodeOpen(false)
      toast('Profil récupéré')
    } catch (e) { toast(e.message || 'Code invalide') }
  }

  const applyTheme = (t) => {
    setTheme(t)
    saveSettings({ theme: t })
    if (t === 'system') delete document.documentElement.dataset.theme
    else document.documentElement.dataset.theme = t
  }

  const connect = async (p) => {
    if (p === 'webdav') return setDav(true)
    if (!clientIdFor(p)) return toast(`La connexion ${PROVIDER_INFO[p].label} n’est pas encore activée dans cette version de l’app.`)
    try { await startOAuth(p); toast(`${PROVIDER_INFO[p].label} connecté`) } catch (e) { toast(e.message) }
  }
  const disconnect = (p) => {
    if (p === 'webdav') setDavAccount(null)
    else setToken(p, null)
    localStorage.removeItem(`biblio.account.${p}`)
    toast('Compte déconnecté')
  }

  const openKeys = () => {
    setK({
      googleBooksKey: getSettings().googleBooksKey || '', onedriveClientId: cfg('onedriveClientId'), googleClientId: cfg('googleClientId'),
      dropboxAppKey: cfg('dropboxAppKey'), googlePickerKey: getSettings().googlePickerKey || '', googleNativeClientId: cfg('googleNativeClientId'),
      docsUrl: getSettings().docsUrl || '', notificationsUrl: getSettings().notificationsUrl || '', githubRepo: getSettings().githubRepo || '',
    })
    setKeys(true)
  }

  const sel = libs.find((l) => l.id === libSel)

  return (
    <Page title="Réglages" actions={<Bell />}>
      <Label>Mon profil</Label>
      <Card>
        <Row icon="user" color="#3e7bfa" title={profile.pseudo ? displayName(profile.pseudo, profile.id) : 'Choisir un pseudo'}
          sub={profile.pseudo ? 'Visible par les membres de vos bibliothèques partagées · toucher pour modifier' : 'Pour que les membres sachent avec qui ils partagent'}
          chevron onClick={() => { setPseudo(profile.pseudo || ''); setPseudoOpen(true) }} />
        <Row icon="copy" color="#8e8e93" title="Utiliser mon profil sur un autre appareil" sub="Code de profil à copier ou à coller" chevron onClick={() => { setCodeIn(''); setCodeOpen(true) }} />
      </Card>
      <div className="hint">Le pseudo peut être changé à tout moment et plusieurs personnes peuvent avoir le même : le code #{profile.id.replace(/-/g, '').slice(0, 4).toUpperCase()}, propre à votre profil, les distingue.</div>

      <Label>Bibliothèques</Label>
      <Card>
        {libs.map((l) => (
          <Row key={l.id} icon={l.role === 'follower' ? 'users' : 'library'} color={l.color} title={l.name}
            sub={[l.role === 'follower' ? `Partagée par ${l.owner || 'un autre utilisateur'}` : l.followers?.length ? `${l.followers.length} abonné(s)` : 'Personnelle',
              l.sync ? `${PROVIDER_INFO[l.sync.provider].label}, synchro ${timeAgo(l.sync.lastSync)}` : 'Non synchronisée'].join(' · ')}
            chevron onClick={() => { setLibSel(l.id); setName(l.name) }} />
        ))}
        <Row icon="plus" color="#8e8e93" title="Nouvelle bibliothèque" onClick={() => { setName(''); setNewLib(true) }} />
        <Row icon="users" color="#24a148" title="Rejoindre une bibliothèque partagée" sub="Avec le code reçu du propriétaire" chevron to="/partage?join=1" />
      </Card>

      <Label>Comptes cloud</Label>
      <Card>
        {Object.entries(PROVIDER_INFO).map(([p, info]) => (
          <Row key={p} icon="cloud" color={info.color} title={info.label}
            sub={accounts[p] ? <AccountName provider={p} /> : p === 'webdav' || clientIdFor(p) ? 'Non connecté' : 'Pas encore disponible dans cette version'} subAccent={accounts[p]}
            end={accounts[p] ? <button className="btn text" onClick={() => disconnect(p)}>Déconnecter</button> : <button className="btn text" disabled={p !== 'webdav' && !clientIdFor(p)} onClick={() => connect(p)}>Se connecter</button>} />
        ))}
      </Card>
      <div className="hint">Gratuit : vos livres sont enregistrés dans votre propre cloud. « Se connecter » ouvre la page officielle de Microsoft, Google ou Dropbox ; rien d’autre à saisir.</div>

      <Label>Scan et ajout</Label>
      <Card>
        <Row icon="volume" color="#f2994a" title="Son à l’ajout d’un livre" end={<Switch checked={prefs.sound !== false} onChange={(v) => { setPref({ sound: v }); v && feedback('success') }} label="Son" />} />
        <Row icon="vibrate" color="#9b51e0" title="Retour haptique (vibration)" end={<Switch checked={prefs.haptics !== false} onChange={(v) => { setPref({ haptics: v }); v && feedback('scan') }} label="Vibration" />} />
      </Card>

      <Label>Informations des livres</Label>
      <Card>
        <div className="tabs" style={{ margin: 4 }}>
          {[['google', 'Google Books d’abord'], ['openlibrary', 'Open Library d’abord']].map(([v, l]) => (
            <button key={v} className={`tab${(prefs.metaSource || 'google') === v ? ' on' : ''}`} onClick={() => setPref({ metaSource: v })}>{l}</button>
          ))}
        </div>
      </Card>
      <div className="hint">Les champs manquants sont complétés par l’autre source et chaque couverture est vérifiée avant d’être gardée. Sur la fiche d’un livre : Modifier › « Choisir la source des informations ».</div>

      <Label>Couvertures</Label>
      <Card>
        <Row icon="image" color="#2d9cdb" title="Taille maximale du cache" sub={stats ? `${stats.count} images · ${(stats.bytes / 1048576).toFixed(1)} Mo utilisés · format ${fmt}` : '…'}
          end={<select className="input" style={{ width: 96, padding: '8px 10px' }} value={prefs.coverCacheMB || 40} onChange={(e) => { setPref({ coverCacheMB: Number(e.target.value) }); trimCoverCache().then(() => cacheStats().then(setStats)) }}>
            {[10, 20, 40, 80, 150].map((n) => <option key={n} value={n}>{n} Mo</option>)}
          </select>} />
        <Row icon="trash" color="#8e8e93" title="Vider le cache des couvertures" sub="Les images seront retéléchargées au besoin" onClick={async () => { await clearCoverCache(); setStats(await cacheStats()); toast('Cache vidé') }} />
      </Card>

      <Label>Prêts</Label>
      <Card>
        <Row icon="users" color="#f2994a" title="Ma liste de personnes" sub={borrowers.list.length ? borrowers.list.join(', ') : 'Aucune personne enregistrée'} chevron onClick={() => setPeople(true)} />
      </Card>

      <Label>Notifications</Label>
      <Card>
        <Row icon="bell" color="#e5484d" title="Centre de notifications" sub={unread ? `${unread} non lue(s)` : 'Annonces, mises à jour, synchronisation'} chevron to="/notifications" />
      </Card>

      <Label>Apparence</Label>
      <Card>
        <div className="tabs" style={{ margin: 4 }}>
          {[['system', 'Système'], ['light', 'Clair'], ['dark', 'Sombre']].map(([v, l]) => (
            <button key={v} className={`tab${theme === v ? ' on' : ''}`} onClick={() => applyTheme(v)}>{l}</button>
          ))}
        </div>
      </Card>

      <Label>Avancé</Label>
      <Card>
        <Row icon="key" color="#4f4f4f" title="Options développeur" sub="Réservé à l’éditeur de l’app : identifiants intégrés, dépôt GitHub, notifications" chevron onClick={openKeys} />
        <Row icon="info" color="#8e8e93" title="À propos" sub={`Bibliothèque ${APP_VERSION} · catalogue de livres avec synchronisation cloud`} />
      </Card>

      {/* Détail d'une bibliothèque */}
      <Sheet open={!!sel} onClose={() => setLibSel(null)} title={sel?.name}>
        {sel && (
          <>
            <div style={{ padding: '0 8px' }}>
              <Field label="Nom" value={name} onChange={setName} />
            </div>
            <div className="chips" style={{ padding: '10px 24px' }}>
              {COLORS.map((c) => (
                <button key={c} aria-label={`Couleur ${c}`} className="chip" style={{ width: 34, height: 34, padding: 0, background: c, borderColor: sel.color === c ? 'var(--text)' : 'transparent', borderWidth: 3 }} onClick={() => updateLibrary(sel.id, { color: c })} />
              ))}
            </div>
            {name.trim() && name !== sel.name && <Row icon="check" color="#3e7bfa" title="Renommer" onClick={() => updateLibrary(sel.id, { name: name.trim() }).then(() => toast('Renommée'))} />}
            <Row icon="library" color={sel.color} title="Ouvrir" onClick={() => { setCurrentLibraryId(sel.id); navigate('/') }} />
            {sel.role !== 'follower' && <Row icon="cloud" color="#0364b8" title="Synchronisation cloud" sub={sel.sync ? PROVIDER_INFO[sel.sync.provider].label : 'Choisir le cloud et le dossier'} chevron to={`/cloud?lib=${sel.id}`} />}
            <Row icon="users" color="#24a148" title={sel.role === 'follower' ? 'Partage' : 'Partager avec des abonnés'} sub={sel.role === 'follower' ? `Propriétaire : ${sel.owner || '—'}` : `${sel.followers?.length || 0} abonné(s)`} chevron to={`/partage?lib=${sel.id}`} />
            <Row icon="trash" color="#e5484d" danger title={sel.role === 'follower' ? 'Quitter cette bibliothèque' : 'Supprimer de cet appareil'}
              sub={sel.sync ? 'Le fichier sur le cloud est conservé' : 'Les livres seront perdus'}
              onClick={async () => {
                if (libs.length < 2) return toast('Gardez au moins une bibliothèque')
                if (!confirm(`Supprimer « ${sel.name} » de cet appareil ?`)) return
                await deleteLibrary(sel.id)
                if (getCurrentLibraryId() === sel.id) setCurrentLibraryId(libs.find((l) => l.id !== sel.id).id)
                setLibSel(null)
              }} />
          </>
        )}
      </Sheet>

      <Sheet open={newLib} onClose={() => setNewLib(false)} title="Nouvelle bibliothèque"
        actions={<><button className="btn text" onClick={() => setNewLib(false)}>Annuler</button><button className="btn text" disabled={!name.trim()} onClick={async () => { const l = await createLibrary(name.trim()); setNewLib(false); setCurrentLibraryId(l.id); toast('Bibliothèque créée') }}>Créer</button></>}>
        <div style={{ padding: '0 8px' }}><Field label="Nom" value={name} onChange={setName} autoFocus placeholder="Ex. : Bibliothèque familiale" /></div>
        {name && <div className="hint" style={{ paddingTop: 10 }}><span className="sync-dot" style={{ background: pickColor(name) }} /> Vous pourrez ensuite la synchroniser et la partager.</div>}
      </Sheet>

      <WebDavSheet open={dav} onClose={() => setDav(false)} />

      <Sheet open={pseudoOpen} onClose={() => setPseudoOpen(false)} title="Mon pseudo"
        actions={<><button className="btn text" onClick={() => setPseudoOpen(false)}>Annuler</button><button className="btn text" onClick={savePseudo}>Enregistrer</button></>}>
        <div style={{ padding: '0 8px' }}><Field label="Pseudo" value={pseudo} onChange={setPseudo} autoFocus placeholder="Ex. : Marie" /></div>
        <div className="hint" style={{ paddingTop: 10 }}>Vous apparaîtrez comme <b>{displayName(pseudo.trim(), profile.id)}</b>.</div>
      </Sheet>

      <Sheet open={codeOpen} onClose={() => setCodeOpen(false)} title="Profil sur un autre appareil"
        actions={<><button className="btn text" onClick={() => setCodeOpen(false)}>Fermer</button><button className="btn text" disabled={!codeIn.trim()} onClick={importProfile}>Utiliser ce code</button></>}>
        <div style={{ padding: '0 24px' }}>
          <div className="hint" style={{ padding: '0 0 8px' }}>Sur l’autre appareil, collez ce code pour y être reconnu comme la même personne (vos lectures et notes vous suivent) :</div>
          <div className="code-box" onClick={() => navigator.clipboard?.writeText(profileCode()).then(() => toast('Code copié'))}>{profileCode()}</div>
          <div className="hint" style={{ padding: '14px 0 8px' }}>Ou collez ici le code d’un autre appareil :</div>
          <textarea className="input" style={{ background: 'var(--bg)', borderRadius: 14, minHeight: 70 }} value={codeIn} onChange={(e) => setCodeIn(e.target.value)} placeholder="PRO1.…" />
        </div>
      </Sheet>

      <Sheet open={people} onClose={() => setPeople(false)} title="Personnes à qui je prête">
        <div style={{ padding: '0 20px 8px', display: 'flex', gap: 8 }}>
          <input className="input" style={{ background: 'var(--bg)' }} placeholder="Ajouter une personne" value={newPerson} onChange={(e) => setNewPerson(e.target.value)} />
          <button className="btn primary" disabled={!newPerson.trim()} onClick={() => { const b = { ...borrowers, list: [...new Set([...borrowers.list, newPerson.trim()])].sort((x, y) => x.localeCompare(y, 'fr')) }; saveBorrowers(b); setBorrowers(b); setNewPerson('') }}>Ajouter</button>
        </div>
        {borrowers.list.map((n) => (
          <Row key={n} icon="user" color="#f2994a" title={n} end={<button className="icon-btn" aria-label={`Retirer ${n}`} onClick={() => { const b = { ...borrowers, list: borrowers.list.filter((x) => x !== n) }; saveBorrowers(b); setBorrowers(b) }}><Icon name="close" /></button>} />
        ))}
      </Sheet>

      <Sheet open={keys} onClose={() => setKeys(false)} title="Options développeur"
        actions={<><button className="btn text" onClick={() => setKeys(false)}>Annuler</button><button className="btn text" onClick={() => { saveSettings(k); setKeys(false); toast('Enregistré') }}>Enregistrer</button></>}>
        <div style={{ padding: '0 8px' }}>
          <Field label="Clé API Google Books (facultatif : utilisée seulement si Google refuse sans clé)" value={k.googleBooksKey} onChange={(v) => setK({ ...k, googleBooksKey: v })} />
          <Field label="OneDrive : ID d’application (client)" value={k.onedriveClientId} onChange={(v) => setK({ ...k, onedriveClientId: v })} placeholder="xxxxxxxx-xxxx-…" />
          <Field label="Google Drive : ID client OAuth" value={k.googleClientId} onChange={(v) => setK({ ...k, googleClientId: v })} placeholder="….apps.googleusercontent.com" />
          <Field label="Google Picker : clé API (si différente)" value={k.googlePickerKey} onChange={(v) => setK({ ...k, googlePickerKey: v })} />
          <Field label="Dropbox : App key" value={k.dropboxAppKey} onChange={(v) => setK({ ...k, dropboxAppKey: v })} />
          <Field label="Google Drive dans l’app Android : ID client natif (type iOS)" value={k.googleNativeClientId} onChange={(v) => setK({ ...k, googleNativeClientId: v })} />
          <Field label="Adresse de la documentation (dépôt GitHub)" value={k.docsUrl} onChange={(v) => setK({ ...k, docsUrl: v })} placeholder="https://github.com/…/blob/main" />
          <Field label="Dépôt GitHub (compte/depot) : nouvelles versions et messages" value={k.githubRepo} onChange={(v) => setK({ ...k, githubRepo: v.trim() })} placeholder={cfg('githubRepo') || 'compte/depot'} />
          <Field label="Flux de notifications (JSON)" value={k.notificationsUrl} onChange={(v) => setK({ ...k, notificationsUrl: v })} placeholder="/notifications.json" />
        </div>
        <div className="hint" style={{ paddingTop: 10 }}>
          Ces réglages sont normalement intégrés à l’app par l’éditeur (fichier .env à la construction, ou docker-compose) : les utilisateurs n’ont rien à saisir. Ils servent ici à tester ou à remplacer ces valeurs sur cet appareil. Voir docs/editeur.md.
        </div>
      </Sheet>
    </Page>
  )
}
