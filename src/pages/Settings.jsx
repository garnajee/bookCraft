import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { QrCode, QrScanButton } from '../components/Qr'
import { Page, Card, Row, Label, Sheet, Field, Switch, Bell, timeAgo, useToast } from '../components/Ui'
import { useProfile, setProfile, displayName, profileCode, readProfileCode, getProfile } from '../profile'
import { cacheStats, clearCoverCache, trimCoverCache, coverFormat } from '../covers'
import { getBorrowers, saveBorrowers } from '../components/LoanSheet'
import { useUnreadCount, checkGithubRelease } from '../notifications'
import UpdateBanner, { useUpdate, openUpdate, useUpdaterState, updateStatus } from '../components/UpdateBanner'
import { feedback, isNative } from '../platform'
import { APP_VERSION } from '../config'
import { hasActiveAccess } from '../sync/invitations'
import Icon from '../components/Icon'
import { useLive, db, createLibrary, updateLibrary, deleteLibrary, setCurrentLibraryId, getCurrentLibraryId, pickColor } from '../db'
import { PROVIDER_INFO, isConnected, getProvider, getDavAccount, setDavAccount } from '../sync/providers'
import { startOAuth, setToken, APP_SCHEME, clientIdFor } from '../sync/oauth'
import { cfg, getSettings, saveSettings } from '../config'
import { tx, txn, LANGUAGES } from '../i18n'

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
  return name || tx("Connected")
}

export function WebDavSheet({ open, onClose, onDone }) {
  const toast = useToast()
  const cur = getDavAccount() || {}
  const [url, setUrl] = useState(cur.url || '')
  const [user, setUser] = useState(cur.user || '')
  const [password, setPassword] = useState(cur.password || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const fullUrl = () => {
    let u = url.trim()
    if (u && !/^https?:\/\//.test(u)) u = 'https://' + u
    // For Nextcloud, the WebDAV address is completed from the server address.
    if (u && !/remote\.php|\/dav|webdav/i.test(u) && user) u = u.replace(/\/$/, '') + `/remote.php/dav/files/${encodeURIComponent(user)}/`
    return u
  }
  const test = async () => {
    setBusy(true)
    setError(null)
    const acc = { url: fullUrl(), user: user.trim(), password }
    try {
      await getProvider('webdav', acc).list({ path: '' })
      setDavAccount(acc)
      toast(tx("WebDAV connection successful"))
      onDone?.()
      onClose()
    } catch (e) {
      setError(e.kind ? e : { message: e.message, kind: /401|refused/i.test(e.message) ? 'auth' : 'other' })
    }
    setBusy(false)
  }
  return (
    <Sheet open={open} onClose={onClose} title={tx("WebDAV / Nextcloud")}
      actions={<><button className="btn text" onClick={onClose}>{tx("Cancel")}</button><button className="btn text" onClick={test} disabled={busy || !url}>{busy ? tx("Test…") : tx("Sign in")}</button></>}>
      <div style={{ padding: '0 8px' }}>
        <Field label={tx("Server address")} value={url} onChange={setUrl} placeholder="https://cloud.example.com" />
        <Field label={tx("Username")} value={user} onChange={setUser} />
        <Field label={tx("App password")} type="password" value={password} onChange={setPassword} />
      </div>
      <div className="hint" style={{ paddingTop: 8 }}>
        {tx("Nextcloud: create an app password in Settings › Security. The full WebDAV address (…/remote.php/dav/files/user/) is worked out automatically.")}
        {cfg('davProxy') ? tx(" The Docker server relay is active.") : ''}
      </div>
      {error && (
        <div className="hint" style={{ color: 'var(--danger)', paddingTop: 4 }}>
          {error.message}
          {error.kind === 'cors' && (
            <ul style={{ color: 'var(--text2)', margin: '8px 0 0', paddingLeft: 18 }}>
              <li>{tx("Easiest: use the Android app, which is not affected.")}</li>
              <li>{tx("Docker: set")} <code>DAV_PROXY_TARGET={(() => { try { return new URL(fullUrl()).origin } catch { return 'https://your-cloud' } })()}</code> {tx("in the docker-compose")} <code>.env</code> {tx("and restart.")}</li>
              <li>{tx("Nextcloud: install the")} <b>WebAppPassword</b> {tx("app and add")} <code>{window.location.origin}</code> {tx("as an allowed origin.")}</li>
            </ul>
          )}
        </div>
      )}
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
  const update = useUpdate()
  const installState = useUpdaterState()
  const [checking, setChecking] = useState(false)
  useEffect(() => { cacheStats().then(setStats); coverFormat().then(setFmt) }, [])

  // The nickname is shared with library members (synced automatically afterwards).
  const savePseudo = async () => {
    const p = pseudo.trim().slice(0, 30)
    if (!p) return toast(tx("Choose a nickname"))
    setProfile({ pseudo: p })
    for (const l of await db.libraries.toArray()) {
      const previous = l.members?.[getProfile().id]
      if (previous?.removedAt) continue
      const members = { ...(l.members || {}), [getProfile().id]: { ...previous, pseudo: p, role: previous?.role || (l.role === 'follower' ? 'follower' : 'owner'), updatedAt: Date.now() } }
      await db.libraries.update(l.id, { members })
      if (l.sync) window.dispatchEvent(new CustomEvent('library-changed', { detail: l.id }))
    }
    setPseudoOpen(false)
    toast(tx("You are now {0}", [displayName(p, getProfile().id)]))
  }
  // Same identity on another device: reading and ratings are tied to this profile.
  const importProfile = async (scanned) => {
    try {
      const j = readProfileCode(typeof scanned === 'string' ? scanned : codeIn)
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
          if (m[old] && !m[old].removedAt) {
            if (!m[j.id]?.removedAt) m[j.id] = { ...(m[j.id] || m[old]), pseudo: j.pseudo || m[j.id]?.pseudo || m[old].pseudo, updatedAt: Date.now() }
            delete m[old]
          }
          await db.libraries.update(l.id, { members: m })
        }
      }
      setProfile({ id: j.id, pseudo: j.pseudo })
      setCodeOpen(false)
      toast(tx("Profile restored"))
    } catch (e) { toast(e.message || tx("Invalid code")) }
  }

  const applyTheme = (t) => {
    setTheme(t)
    saveSettings({ theme: t })
    if (t === 'system') delete document.documentElement.dataset.theme
    else document.documentElement.dataset.theme = t
  }

  const connect = async (p) => {
    if (p === 'webdav') return setDav(true)
    if (!clientIdFor(p)) return toast(tx("Signing in to {0} is not enabled in this version of the app yet.", [PROVIDER_INFO[p].label]))
    try { await startOAuth(p); toast(`${PROVIDER_INFO[p].label} connected`) } catch (e) { toast(e.message) }
  }
  const disconnect = (p) => {
    if (p === 'webdav') setDavAccount(null)
    else setToken(p, null)
    localStorage.removeItem(`biblio.account.${p}`)
    toast(tx("Account disconnected"))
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
    <Page title={tx("Settings")} actions={<Bell />}>
      <UpdateBanner />
      <Label>{tx("My profile")}</Label>
      <Card>
        <Row icon="user" color="#3e7bfa" title={profile.pseudo ? displayName(profile.pseudo, profile.id) : tx("Choose a nickname")}
          sub={profile.pseudo ? tx("Visible to the members of your shared libraries · tap to change") : tx("So members know who they share with")}
          chevron onClick={() => { setPseudo(profile.pseudo || ''); setPseudoOpen(true) }} />
        <Row icon="copy" color="#8e8e93" title={tx("Use my profile on another device")} sub={tx("Profile code to copy or paste")} chevron onClick={() => { setCodeIn(''); setCodeOpen(true) }} />
      </Card>
      <div className="hint">{tx("The nickname can be changed at any time and several people can have the same one: the code #")}{profile.id.replace(/-/g, '').slice(0, 4).toUpperCase()}{tx(", unique to your profile, tells them apart.")}</div>

      <Label>{tx("Libraries")}</Label>
      <Card>
        {libs.map((l) => (
          <Row key={l.id} icon={l.role === 'follower' ? 'users' : 'library'} color={l.color} title={l.name}
            sub={[l.role === 'follower' ? tx("Shared by {0}", [l.owner || tx('another user')]) : l.followers?.length ? txn(l.followers.length, '{0} follower|{0} followers') : tx("Personal"),
              l.sync ? `${PROVIDER_INFO[l.sync.provider].label}, ${tx('synced {0}', [timeAgo(l.sync.lastSync)])}` : tx("Not synced")].join(' · ')}
            chevron onClick={() => { setLibSel(l.id); setName(l.name) }} />
        ))}
        <Row icon="plus" color="#8e8e93" title={tx("New library")} onClick={() => { setName(''); setNewLib(true) }} />
        <Row icon="users" color="#24a148" title={tx("Join a shared library")} sub={tx("With the code received from the owner")} chevron to="/share?join=1" />
      </Card>

      <Label>{tx("Cloud accounts")}</Label>
      <Card>
        {Object.entries(PROVIDER_INFO).map(([p, info]) => (
          <Row key={p} icon="cloud" color={info.color} title={info.label}
            sub={accounts[p] ? <AccountName provider={p} /> : p === 'webdav' || clientIdFor(p) ? tx("Not connected") : tx("Not available in this version yet")} subAccent={accounts[p]}
            end={accounts[p] ? <button className="btn text" onClick={() => disconnect(p)}>{tx("Disconnect")}</button> : <button className="btn text" disabled={p !== 'webdav' && !clientIdFor(p)} onClick={() => connect(p)}>{tx("Sign in")}</button>} />
        ))}
      </Card>
      <div className="hint">{tx("Free: your books are saved in your own cloud. “Sign in” opens the official Microsoft, Google or Dropbox page; nothing else to enter.")}</div>

      <Label>{tx("Scanning and adding")}</Label>
      <Card>
        <Row icon="volume" color="#f2994a" title={tx("Sound when a book is added")} end={<Switch checked={prefs.sound !== false} onChange={(v) => { setPref({ sound: v }); v && feedback('success') }} label={tx("Sound")} />} />
        <Row icon="vibrate" color="#9b51e0" title={tx("Haptic feedback (vibration)")} end={<Switch checked={prefs.haptics !== false} onChange={(v) => { setPref({ haptics: v }); v && feedback('scan') }} label={tx("Vibration")} />} />
      </Card>

      <Label>{tx("Book information")}</Label>
      <Card>
        <div className="tabs" style={{ margin: 4 }}>
          {[['google', tx("Google Books first")], ['openlibrary', tx("Open Library first")], ['bookfinder', tx("BookFinder first")]].map(([v, l]) => (
            <button key={v} className={`tab${(prefs.metaSource || 'google') === v ? ' on' : ''}`} onClick={() => setPref({ metaSource: v })}>{l}</button>
          ))}
        </div>
      </Card>
      <div className="hint">{tx("Missing fields are completed by the other sources and every cover is verified before being kept. On a book: Edit › “Choose the information source”.")}</div>

      <Label>{tx("Covers")}</Label>
      <Card>
        <Row icon="image" color="#2d9cdb" title={tx("Maximum cache size")} sub={stats ? tx("{0} images · {1} MB used · format {2}", [stats.count, (stats.bytes / 1048576).toFixed(1), fmt]) : '…'}
          end={<select className="input" style={{ width: 96, padding: '8px 10px' }} value={prefs.coverCacheMB || 40} onChange={(e) => { setPref({ coverCacheMB: Number(e.target.value) }); trimCoverCache().then(() => cacheStats().then(setStats)) }}>
            {[10, 20, 40, 80, 150].map((n) => <option key={n} value={n}>{n} {tx("MB")}</option>)}
          </select>} />
        <Row icon="trash" color="#8e8e93" title={tx("Clear the cover cache")} sub={tx("Images will be downloaded again when needed")} onClick={async () => { await clearCoverCache(); setStats(await cacheStats()); toast(tx("Cache cleared")) }} />
      </Card>

      <Label>{tx("Loans")}</Label>
      <Card>
        <Row icon="users" color="#f2994a" title={tx("My list of people")} sub={borrowers.list.length ? borrowers.list.join(', ') : tx("No one saved yet")} chevron onClick={() => setPeople(true)} />
      </Card>

      <Label>{tx("Notifications")}</Label>
      <Card>
        <Row icon="bell" color="#e5484d" title={tx("Notification centre")} sub={unread ? txn(unread, '{0} unread|{0} unread') : tx('Announcements, updates, sync')} chevron to="/notifications" />
      </Card>

      <Label>{tx("Appearance")}</Label>
      <Card>
        <div className="tabs" style={{ margin: 4 }}>
          {[['system', tx("System")], ['light', tx("Light")], ['dark', tx("Dark")]].map(([v, l]) => (
            <button key={v} className={`tab${theme === v ? ' on' : ''}`} onClick={() => applyTheme(v)}>{l}</button>
          ))}
        </div>
      </Card>
      <Label>{tx("Language")}</Label>
      <Card>
        <div className="tabs" style={{ margin: 4 }}>
          {LANGUAGES.map(([v, l]) => (
            <button key={v} className={`tab${(getSettings().lang || 'system') === v ? ' on' : ''}`}
              onClick={() => { saveSettings({ lang: v === 'system' ? '' : v }); window.location.reload() }}>{v === 'system' ? tx(l) : l}</button>
          ))}
        </div>
      </Card>

      <Label>{tx("Advanced")}</Label>
      <Card>
        {isNative() && <Row icon="download" color="#24a148" title={tx('Updates require your confirmation')} sub={tx('You are notified when a version is available. Tap Update to download and install it.')} />}
        <Row icon="key" color="#4f4f4f" title={tx("Developer options")} sub={tx("For the app publisher only: built-in IDs, GitHub repository, notifications")} chevron onClick={openKeys} />
        <Row icon="download" color="#24a148" title={update ? tx("Update to {0}", [update.version]) : tx("Check for updates")}
          sub={checking ? tx("Checking GitHub…") : updateStatus(installState) || (update ? tx("You have {0} · tap to {1} it", [APP_VERSION, update.apk ? 'update' : 'view']) : tx("Version {0} · new versions are also announced automatically", [APP_VERSION]))}
          onClick={async () => {
            if (update) return openUpdate(update)
            setChecking(true)
            try { const u = await checkGithubRelease({ force: true }); toast(u ? tx("Version {0} is available", [u.version]) : tx("You have the latest version")) } catch (e) { toast(e.message) }
            setChecking(false)
          }} />
        <Row icon="info" color="#8e8e93" title={tx("About")} sub={tx("BookCraft {0} · book catalogue with cloud sync", [APP_VERSION])} onClick={() => window.open(`https://github.com/${cfg('githubRepo')}`, '_blank', 'noopener')} />
      </Card>

      {/* Library details */}
      <Sheet open={!!sel} onClose={() => setLibSel(null)} title={sel?.name}>
        {sel && (
          <>
            <div style={{ padding: '0 8px' }}>
              <Field label={tx("Name")} value={name} onChange={setName} />
            </div>
            <div className="chips" style={{ padding: '10px 24px' }}>
              {COLORS.map((c) => (
                <button key={c} aria-label={`Colour ${c}`} className="chip" style={{ width: 34, height: 34, padding: 0, background: c, borderColor: sel.color === c ? 'var(--text)' : 'transparent', borderWidth: 3 }} onClick={() => updateLibrary(sel.id, { color: c })} />
              ))}
            </div>
            {name.trim() && name !== sel.name && <Row icon="check" color="#3e7bfa" title={tx("Rename")} onClick={() => updateLibrary(sel.id, { name: name.trim() }).then(() => toast(tx("Renamed")))} />}
            <Row icon="library" color={sel.color} title={tx("Open")} onClick={() => { setCurrentLibraryId(sel.id); navigate('/') }} />
            {sel.role !== 'follower' && <Row icon="cloud" color="#0364b8" title={tx("Cloud sync")} sub={sel.sync ? PROVIDER_INFO[sel.sync.provider].label : tx("Choose the cloud and the folder")} chevron to={`/cloud?lib=${sel.id}`} />}
            <Row icon="users" color="#24a148" title={sel.role === 'follower' ? tx("Sharing") : tx("Share with followers")} sub={sel.role === 'follower' ? tx('Owner: {0}', [sel.owner || '—']) : txn(sel.followers?.length || 0, '{0} follower|{0} followers')} chevron to={`/share?lib=${sel.id}`} />
            <Row icon="trash" color="#e5484d" danger title={sel.role === 'follower' ? tx("Leave this library") : tx("Delete from this device")}
              sub={sel.sync ? tx("The file in the cloud is kept") : tx("The books will be lost")}
              onClick={async () => {
                if (sel.role !== 'follower' && hasActiveAccess(sel)) return toast(tx('Revoke active sharing accesses before deleting this library from the owner’s device.'))
                if (libs.length < 2) return toast(tx("Keep at least one library"))
                if (!confirm(tx("Delete “{0}” from this device?", [sel.name]))) return
                await deleteLibrary(sel.id)
                if (getCurrentLibraryId() === sel.id) setCurrentLibraryId(libs.find((l) => l.id !== sel.id).id)
                setLibSel(null)
              }} />
          </>
        )}
      </Sheet>

      <Sheet open={newLib} onClose={() => setNewLib(false)} title={tx("New library")}
        actions={<><button className="btn text" onClick={() => setNewLib(false)}>{tx("Cancel")}</button><button className="btn text" disabled={!name.trim()} onClick={async () => { const l = await createLibrary(name.trim()); setNewLib(false); setCurrentLibraryId(l.id); toast(tx("Library created")) }}>{tx("Create")}</button></>}>
        <div style={{ padding: '0 8px' }}><Field label={tx("Name")} value={name} onChange={setName} autoFocus placeholder={tx("E.g.: Family library")} /></div>
        {name && <div className="hint" style={{ paddingTop: 10 }}><span className="sync-dot" style={{ background: pickColor(name) }} /> {tx("You can then sync and share it.")}</div>}
      </Sheet>

      <WebDavSheet open={dav} onClose={() => setDav(false)} />

      <Sheet open={pseudoOpen} onClose={() => setPseudoOpen(false)} title={tx("My nickname")}
        actions={<><button className="btn text" onClick={() => setPseudoOpen(false)}>{tx("Cancel")}</button><button className="btn text" onClick={savePseudo}>{tx("Save")}</button></>}>
        <div style={{ padding: '0 8px' }}><Field label={tx("Nickname")} value={pseudo} onChange={setPseudo} autoFocus placeholder={tx("E.g.: Marie")} /></div>
        <div className="hint" style={{ paddingTop: 10 }}>{tx("You will appear as")} <b>{displayName(pseudo.trim(), profile.id)}</b>.</div>
      </Sheet>

      <Sheet open={codeOpen} onClose={() => setCodeOpen(false)} title={tx("Profile on another device")}
        actions={<><button className="btn text" onClick={() => setCodeOpen(false)}>{tx("Close")}</button><button className="btn text" disabled={!codeIn.trim()} onClick={() => importProfile()}>{tx("Use this code")}</button></>}>
        <div style={{ padding: '0 24px' }}>
          <div className="hint" style={{ padding: '0 0 8px' }}>{tx("On the other device, paste this code to be recognised as the same person (your reading and ratings follow you):")}</div>
          <QrCode text={profileCode()} title={tx("Profile code")} />
          <div className="code-box" onClick={() => navigator.clipboard?.writeText(profileCode()).then(() => toast(tx("Code copied")))}>{profileCode()}</div>
          <div className="hint" style={{ padding: '14px 0 8px' }}>{tx("Or paste the code from another device here:")}</div>
          <textarea className="input" style={{ background: 'var(--bg)', borderRadius: 14, minHeight: 70 }} value={codeIn} onChange={(e) => setCodeIn(e.target.value)} placeholder="PRO1.…" />
          <QrScanButton prefix="PRO1." style={{ marginTop: 10 }} onCode={(c) => importProfile(c)} />
        </div>
      </Sheet>

      <Sheet open={people} onClose={() => setPeople(false)} title={tx("People I lend to")}>
        <div style={{ padding: '0 20px 8px', display: 'flex', gap: 8 }}>
          <input className="input" style={{ background: 'var(--bg)' }} placeholder={tx("Add a person")} value={newPerson} onChange={(e) => setNewPerson(e.target.value)} />
          <button className="btn primary" disabled={!newPerson.trim()} onClick={() => { const b = { ...borrowers, list: [...new Set([...borrowers.list, newPerson.trim()])].sort((x, y) => x.localeCompare(y, 'fr')) }; saveBorrowers(b); setBorrowers(b); setNewPerson('') }}>{tx("Add")}</button>
        </div>
        {borrowers.list.map((n) => (
          <Row key={n} icon="user" color="#f2994a" title={n} end={<button className="icon-btn" aria-label={`Remove ${n}`} onClick={() => { const b = { ...borrowers, list: borrowers.list.filter((x) => x !== n) }; saveBorrowers(b); setBorrowers(b) }}><Icon name="close" /></button>} />
        ))}
      </Sheet>

      <Sheet open={keys} onClose={() => setKeys(false)} title={tx("Developer options")}
        actions={<><button className="btn text" onClick={() => setKeys(false)}>{tx("Cancel")}</button><button className="btn text" onClick={() => { saveSettings(k); setKeys(false); toast(tx("Saved")) }}>{tx("Save")}</button></>}>
        <div className="dev-opts">
          <Label>{tx("Google Books")}</Label>
          <div className="dev-group"><div className="hint">{tx("Book search and metadata.")}</div>
            <Field label={tx("Google Books API key (overrides the built-in key)")} value={k.googleBooksKey} onChange={(v) => setK({ ...k, googleBooksKey: v })} />
          </div>
          <Label>{tx("OneDrive")}</Label>
          <div className="dev-group"><div className="hint">{tx("Sync through Microsoft OneDrive.")}</div>
            <Field label={tx("OneDrive: application (client) ID")} value={k.onedriveClientId} onChange={(v) => setK({ ...k, onedriveClientId: v })} placeholder="xxxxxxxx-xxxx-…" />
          </div>
          <Label>{tx("Google Drive")}</Label>
          <div className="dev-group"><div className="hint">{tx("Sync through Google Drive (web and Android).")}</div>
            <Field label={tx("Google Drive: OAuth client ID")} value={k.googleClientId} onChange={(v) => setK({ ...k, googleClientId: v })} placeholder="….apps.googleusercontent.com" />
            <Field label={tx("Google Picker: API key (if different)")} value={k.googlePickerKey} onChange={(v) => setK({ ...k, googlePickerKey: v })} />
            <Field label={tx("Google Drive in the Android app: native client ID (iOS type)")} value={k.googleNativeClientId} onChange={(v) => setK({ ...k, googleNativeClientId: v })} />
          </div>
          <Label>{tx("Dropbox")}</Label>
          <div className="dev-group"><div className="hint">{tx("Sync through Dropbox.")}</div>
            <Field label={tx("Dropbox : App key")} value={k.dropboxAppKey} onChange={(v) => setK({ ...k, dropboxAppKey: v })} />
          </div>
          <Label>{tx("GitHub and updates")}</Label>
          <div className="dev-group"><div className="hint">{tx("Where new versions and the documentation come from.")}</div>
            <Field label={tx("GitHub repository (account/repo): new versions and messages")} value={k.githubRepo} onChange={(v) => setK({ ...k, githubRepo: v.trim() })} placeholder={cfg('githubRepo') || 'account/repo'} />
            <Field label={tx("Documentation address (GitHub repository)")} value={k.docsUrl} onChange={(v) => setK({ ...k, docsUrl: v })} placeholder="https://github.com/…/blob/main" />
          </div>
          <Label>{tx("Notifications")}</Label>
          <div className="dev-group"><div className="hint">{tx("Message feed shown in the app.")}</div>
            <Field label={tx("Notification feed (JSON)")} value={k.notificationsUrl} onChange={(v) => setK({ ...k, notificationsUrl: v })} placeholder="/notifications.json" />
          </div>
        </div>
        <div className="hint" style={{ paddingTop: 10 }}>
          {tx("These settings are normally built into the app by the publisher (.env file at build time, or docker-compose): users have nothing to enter. Here they are used to test or override these values on this device. See docs/publisher.md.")}
        </div>
      </Sheet>
    </Page>
  )
}
