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

// ---------- Owner side ----------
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
  if (!lib) return <Page title="Sharing" back="/settings"><Empty title="Library not found" /></Page>

  if (lib.role === 'follower') {
    return (
      <Page title="Sharing" back="/settings" sub={lib.name}>
        <Card>
          <Row icon="user" color="#24a148" title={lib.owner || 'Owner'} sub="Owner: the database is saved in their cloud" />
          <Row icon="cloud" color={PROVIDER_INFO[lib.sync?.provider]?.color} title={PROVIDER_INFO[lib.sync?.provider]?.label || '—'} sub={lib.readOnly ? 'Read-only access' : 'You can add and edit books'} />
        </Card>
        <Members lib={lib} />
        {lib.followers?.length > 0 && (
          <>
            <Label>Cloud access granted</Label>
            <Card>{lib.followers.map((f) => <Row key={f.who} icon="user" color="#8e8e93" title={f.who} sub={f.role === 'read' ? 'Read only' : 'Read and write'} />)}</Card>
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
      const follower = { who: publicLink ? 'Public link' : who.trim(), role, permissionId: r.permissionId || '', addedAt: now(), via: fresh.sync.provider }
      const followers = [...(fresh.followers || []).filter((f) => f.who !== follower.who), follower]
      await updateLibrary(lib.id, { followers })
      const extra = { role }
      if (publicLink && r.token) extra.publicDav = { url: `${r.server}/public.php/webdav/`, user: r.token }
      setCode(makeInvite({ ...fresh, followers }, extra))
      setAdd(false)
      setWho('')
      toast(publicLink ? 'Share link created' : `${follower.who} has been invited`)
    } catch (e) { toast(e.message) }
    setBusy(false)
  }

  const remove = async (f) => {
    if (!confirm(`Remove ${f.who} from the library?`)) return
    try { await p.unshare(s.folder, f.permissionId) } catch (e) { toast(`Access must also be removed from ${PROVIDER_INFO[s.provider].label} : ${e.message}`) }
    await updateLibrary(lib.id, { followers: (lib.followers || []).filter((x) => x.who !== f.who) })
  }

  const shareCode = async (c) => {
    const text = `Join my library “${lib.name}”: in the BookCraft app › Settings › Join a shared library, paste this code:\n\n${c}`
    if (navigator.share) navigator.share({ title: 'Shared library', text }).catch(() => {})
    else { await navigator.clipboard?.writeText(c); toast('Code copied') }
  }

  return (
    <Page title="Sharing" back="/settings" sub={lib.name}>
      {!s ? (
        <Empty icon="cloud" title="Turn on sync first" text="The shared library is saved in your cloud: your followers read and write the same database.">
          <button className="btn primary" onClick={() => navigate(`/cloud?lib=${lib.id}`)}>Choose a cloud</button>
        </Empty>
      ) : (
        <>
          {isRoot(s.folder) && (
            <Card pad><div className="muted">To share, the library must be in a dedicated folder (not at the root of your cloud), because that folder is what gets shared.</div>
              <button className="btn primary mt" onClick={() => navigate(`/cloud?lib=${lib.id}`)}>Choose a folder</button></Card>
          )}
          <Label>Followers</Label>
          <Card>
            <Row icon="user" color={lib.color} title={lib.owner || 'You'} sub="Owner · database saved in your cloud" />
            {(lib.followers || []).map((f) => (
              <Row key={f.who} icon={f.who === 'Public link' ? 'link' : 'user'} color="#24a148" title={f.who}
                sub={`${f.role === 'read' ? 'Read only' : 'Read and write'} · since ${new Date(f.addedAt).toLocaleDateString()}`}
                end={<button className="icon-btn" aria-label={`Remove ${f.who}`} onClick={() => remove(f)}><Icon name="close" /></button>} />
            ))}
            <Row icon="plus" color="#3e7bfa" title="Add a follower" onClick={() => setAdd(true)} disabled={isRoot(s.folder)} />
            {isDav && <Row icon="link" color="#0082c9" title="Create a share link (no account needed)" sub="Nextcloud: the follower does not need an account" onClick={() => share(true)} disabled={isRoot(s.folder) || busy} />}
          </Card>
          <Members lib={lib} />
          <Card>
            <Row icon="share" color="#9b51e0" title="Invitation code" sub="Send it to your followers so they can join the library" chevron onClick={() => setCode(makeInvite(lib, { role: 'write' }))} />
          </Card>
          <div className="hint">The follower gets access to the folder on {PROVIDER_INFO[s.provider].label}, then pastes the code into their app. Everyone can then add, edit and lend books: everything is merged at each sync.</div>
        </>
      )}

      <Sheet open={add} onClose={() => setAdd(false)} title="Add a follower"
        actions={<><button className="btn text" onClick={() => setAdd(false)}>Cancel</button><button className="btn text" disabled={!who.trim() || busy} onClick={() => share(false)}>{busy ? 'Sending…' : 'Invite'}</button></>}>
        <div style={{ padding: '0 8px' }}>
          <Field label={isDav ? 'Nextcloud username' : `Follower’s email address · ${PROVIDER_INFO[s?.provider]?.label || ''}`} value={who} onChange={setWho} autoFocus />
          <Field label="Permissions" value={role} onChange={setRole} options={[{ value: 'write', label: 'Read and write' }, { value: 'read', label: 'Read only' }]} />
        </div>
      </Sheet>

      <Sheet open={!!code} onClose={() => setCode('')} title="Invitation code"
        actions={<><button className="btn text" onClick={() => setCode('')}>Close</button><button className="btn text" onClick={() => shareCode(code)}>Send</button></>}>
        <div style={{ padding: '0 24px' }}>
          <div className="code-box">{code}</div>
          <div className="hint" style={{ padding: '10px 0 0' }}>Your follower pastes this code in Settings › Join a shared library.</div>
        </div>
      </Sheet>
    </Page>
  )
}

// ---------- Follower side ----------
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
    try { await startOAuth(invite.provider); toast('Account connected') } catch (e) { toast(e.message) }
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
      // The shared folder appears at the root of the follower’s account.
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
      toast(`You joined “${invite.name}”`)
      navigate('/')
    } catch (e) {
      toast(`File not found automatically: ${e.message}`)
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

  // New device: find your own library already in the cloud.
  const adopt = async ({ folder, file }) => {
    try {
      const p = getProvider(findProvider)
      const r = await p.read(file)
      const data = await decodeSyncFile(r.bytes)
      if (data.app !== 'bibliotheque') throw new Error('This file is not a library')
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
      toast(`“${L.name}” restored`)
      navigate('/')
    } catch (e) { toast(e.message) }
  }

  return (
    <Page title="Join" back="/settings" sub="Library shared by another user">
      {step === 'code' && (
        <>
          <Card pad>
            <textarea className="input" style={{ minHeight: 110, padding: 0, borderRadius: 0 }} placeholder="Paste the invitation code here (BIB1.…)" value={code} onChange={(e) => setCode(e.target.value)} />
          </Card>
          {code && !invite && <div className="hint" style={{ color: 'var(--danger)' }}>Code not recognised</div>}
          {invite && (
            <Card>
              <Row icon="library" color={pickColor(invite.name)} title={invite.name} sub={`Shared by ${invite.owner || 'a user'} · ${PROVIDER_INFO[invite.provider].label}${invite.role === 'read' ? ' · read only' : ''}`} />
              {needsAccount ? (
                <Row icon="cloud" color={PROVIDER_INFO[invite.provider].color} title={`Sign in to ${PROVIDER_INFO[invite.provider].label}`} sub="With the account that received the invitation" chevron onClick={connect} />
              ) : (
                <Row icon="check" color="#24a148" title="Join the library" onClick={join} />
              )}
            </Card>
          )}
          <Label>Another device</Label>
          <Card>
            <Row icon="refresh" color="#3e7bfa" title="Find a library in my cloud" sub="Open the file of an already synced library" chevron onClick={() => setStep('find')} />
          </Card>
        </>
      )}

      {step === 'joining' && <Spinner />}

      {step === 'locate' && invite && (
        <>
          <div className="hint">Open the shared folder and tap the file <b>{invite.fileName}</b>.</div>
          {invite.provider === 'gdrive' && (
            <Card><Row icon="globe" color="#1fa463" title="Open the Google Drive picker" chevron onClick={async () => { const f = await pickGoogle('file'); if (f) located({ folder: { id: 'shared', name: 'Shared' }, file: f }) }} /></Card>
          )}
          <FolderPicker provider={invite.provider} creds={invite.publicDav} mode="file" fileName={invite.fileName} onPick={(r) => r.file && located(r)} />
        </>
      )}

      {step === 'find' && (
        findProvider ? (
          <>
            <div className="hint">Open the folder chosen when setting up sync and tap the bibliotheque-….json file.</div>
            <FolderPicker provider={findProvider} mode="file" onPick={(r) => r.file && adopt(r)} />
          </>
        ) : (
          <Card>
            {Object.entries(PROVIDER_INFO).map(([p, info]) => (
              <Row key={p} icon="cloud" color={info.color} title={info.label} sub={isConnected(p) ? 'Connected' : 'Connect this account first (Settings › Cloud accounts)'}
                chevron disabled={!isConnected(p)} onClick={() => setFindProvider(p)} />
            ))}
          </Card>
        )
      )}

      <WebDavSheet open={dav} onClose={() => setDav(false)} />
    </Page>
  )
}

// Known library members (nickname#code), updated at each sync.
function Members({ lib }) {
  const list = Object.entries(lib.members || {}).sort((a, b) => (a[1].role === 'owner' ? -1 : 1) - (b[1].role === 'owner' ? -1 : 1))
  if (!list.length) return null
  return (
    <>
      <Label>Members</Label>
      <Card>
        {list.map(([id, m]) => (
          <Row key={id} icon="user" color={m.role === 'owner' ? lib.color : '#24a148'} title={`${displayName(m.pseudo, id)}${id === me() ? ' (you)' : ''}`}
            sub={m.role === 'owner' ? 'Creator · the database is in their cloud' : 'Member'} />
        ))}
      </Card>
      <div className="hint">Everyone sees who read which book and everyone’s ratings; only your own reading and ratings can be changed by you.</div>
    </>
  )
}
