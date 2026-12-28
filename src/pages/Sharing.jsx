import { useEffect, useState } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { QrCode, QrScanButton } from '../components/Qr'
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
import { tx } from '../i18n'
import { accessInvite, createLibraryAccess, changeLibraryAccess, joinLibrary, removeLibraryOwner } from '../sync/sharing'
import { activeOwners, isLibraryOwner } from '../sync/members'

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
  const [qrAccess, setQrAccess] = useState(false)

  if (lib === undefined) return null
  if (!lib) return <Page title={tx("Sharing")} back="/settings"><Empty title={tx("Library not found")} /></Page>

  if (!isLibraryOwner(lib)) {
    return (
      <Page title={tx("Sharing")} back="/settings" sub={lib.name}>
        <Card>
          <Row icon="user" color="#24a148" title={lib.owner || tx("Owner")} sub={tx("Owner: the database is saved in their cloud")} />
          <Row icon="cloud" color={PROVIDER_INFO[lib.sync?.provider]?.color} title={PROVIDER_INFO[lib.sync?.provider]?.label || '—'} sub={lib.readOnly ? tx("Read-only access") : tx("You can add and edit books")} />
          {lib.sync?.accessBlocked && <Row icon="close" color="#e5484d" title={tx('Shared access is unavailable: it may be paused, revoked or expired.')} sub={tx('Ask the owner to resume your access or send a new invitation.')} />}
          <Row icon="refresh" color="#3e7bfa" title={busy ? tx('Syncing…') : tx('Sync now')} disabled={busy} onClick={async () => {
            setBusy(true)
            try { await syncLibrary(lib.id); toast(tx('Synced')) } catch (e) { toast(e.message) }
            setBusy(false)
          }} />
        </Card>
        <Members lib={lib} />
        {lib.followers?.length > 0 && (
          <>
            <Label>{tx("Cloud access granted")}</Label>
            <Card>{lib.followers.map((f) => <Row key={f.who} icon="user" color="#8e8e93" title={f.who} sub={f.role === 'read' ? tx("Read only") : tx("Read and write")} />)}</Card>
          </>
        )}
      </Page>
    )
  }

  const s = lib.sync
  const p = s ? getProvider(s.provider, s.creds) : null
  const isDav = s?.provider === 'webdav'

  const share = async () => {
    setBusy(true)
    try {
      if (!s.file) await syncLibrary(lib.id)
      const fresh = await db.libraries.get(lib.id)
      const r = await p.share(fresh.sync.folder, fresh.sync.file, who.trim(), role)
      const follower = { who: who.trim(), role, permissionId: r.permissionId || '', addedAt: now(), via: fresh.sync.provider }
      const followers = [...(fresh.followers || []).filter((f) => f.who !== follower.who), follower]
      await updateLibrary(lib.id, { followers })
      setCode(makeInvite({ ...fresh, followers }, { role }))
      setAdd(false)
      setWho('')
      toast(tx("{0} has been invited", [follower.who]))
    } catch (e) { toast(e.message) }
    setBusy(false)
  }

  const remove = async (f) => {
    if (!confirm(tx("Remove {0} from the library?", [f.who]))) return
    setBusy(true)
    try {
      await p.unshare(s.folder, f.permissionId)
      await updateLibrary(lib.id, { followers: (lib.followers || []).filter((x) => x.permissionId !== f.permissionId) })
    } catch (e) { toast(e.message) }
    setBusy(false)
  }

  const manage = async (f, action) => {
    if (action === 'revoke' && !confirm(tx('Revoke access for {0}? This QR code will stop working permanently.', [f.who]))) return
    setBusy(true)
    try {
      await changeLibraryAccess(lib.id, f.accessId, action)
      toast(tx(action === 'pause' ? 'Access paused' : action === 'resume' ? 'Access resumed' : 'Access removed'))
    } catch (e) { toast(e.message) }
    setBusy(false)
  }

  const createQr = async () => {
    setBusy(true)
    try {
      setCode(await createLibraryAccess(lib.id, who, role))
      setQrAccess(false); setWho('')
    } catch (e) { toast(e.message) }
    setBusy(false)
  }

  const shareCode = async (c) => {
    const text = tx("Join my library “{0}”: in the BookCraft app › Settings › Join a shared library, paste this code:\n\n{1}", [lib.name, c])
    if (navigator.share) navigator.share({ title: tx("Shared library"), text }).catch(() => {})
    else { await navigator.clipboard?.writeText(c); toast(tx("Code copied")) }
  }

  return (
    <Page title={tx("Sharing")} back="/settings" sub={lib.name}>
      {!s ? (
        <Empty icon="cloud" title={tx("Turn on sync first")} text={tx("The shared library is saved in your cloud: your followers read and write the same database.")}>
          <button className="btn primary" onClick={() => navigate(`/cloud?lib=${lib.id}`)}>{tx("Choose a cloud")}</button>
        </Empty>
      ) : (
        <>
          {!isDav && isRoot(s.folder) && (
            <Card pad><div className="muted">{tx("To share, the library must be in a dedicated folder (not at the root of your cloud), because that folder is what gets shared.")}</div>
              <button className="btn primary mt" onClick={() => navigate(`/cloud?lib=${lib.id}`)}>{tx("Choose a folder")}</button></Card>
          )}
          <Label>{tx("Followers")}</Label>
          <Card>
            <Row icon="user" color={lib.color} title={lib.owner || tx("You")} sub={tx("Owner · database saved in your cloud")} />
            {(lib.followers || []).map((f) => (
              <Row className="sharing-access-row" key={f.accessId || f.permissionId || f.who} icon={f.kind === 'link' ? 'link' : 'user'} color={f.state === 'active' || !f.state ? '#24a148' : '#8e8e93'} title={f.who}
                sub={`${f.role === 'read' ? tx("Read only") : tx("Read and write")} · ${tx(f.state === 'paused' ? 'Paused' : f.state === 'revoked' ? 'Revoked' : 'Active')}`}
                end={f.kind === 'link' ? <div className="sharing-access-actions">
                  {f.state === 'active' && s.shareLinks?.[f.accessId] && <button className="btn text" disabled={busy} aria-label={tx('QR code for {0}', [f.who])} onClick={() => { try { setCode(accessInvite(lib, f.accessId)) } catch (e) { toast(e.message) } }}>QR</button>}
                  {f.state !== 'revoked' && s.shareLinks?.[f.accessId] && <button className="btn text" disabled={busy} aria-label={tx(f.state === 'paused' ? 'Resume access for {0}' : 'Pause access for {0}', [f.who])} onClick={() => manage(f, f.state === 'paused' ? 'resume' : 'pause')}>{tx(f.state === 'paused' ? 'Resume' : 'Pause')}</button>}
                  <button className="btn text" disabled={busy} aria-label={tx(f.state === 'revoked' ? 'Remove access for {0}' : 'Revoke access for {0}', [f.who])} onClick={() => manage(f, f.state === 'revoked' ? 'remove' : 'revoke')}>{tx(f.state === 'revoked' ? 'Delete' : 'Revoke')}</button>
                </div> : <button className="icon-btn" disabled={busy} aria-label={`Remove ${f.who}`} onClick={() => remove(f)}><Icon name="close" /></button>} />
            ))}
            {isDav ? <Row icon="scan" color="#0082c9" title={tx('Create a QR invitation')} sub={tx('A separate access for each person. No cloud account needed to join.')} onClick={() => { setWho(''); setRole('write'); setQrAccess(true) }} disabled={busy} />
              : <Row icon="plus" color="#3e7bfa" title={tx("Add a follower")} onClick={() => setAdd(true)} disabled={isRoot(s.folder)} />}
          </Card>
          <Members lib={lib} />
          {!isDav && <Card>
            <Row icon="share" color="#9b51e0" title={tx("Invitation code")} sub={tx("Send it to your followers so they can join the library")} chevron onClick={() => setCode(makeInvite(lib, { role: 'write' }))} />
          </Card>}
          <div className="hint">{isDav ? tx('Send each person their own QR code. You can pause, resume or revoke each access independently. Revocation stops future syncs; previously downloaded books remain on their device.') : <>{tx("The follower gets access to the folder on")} {PROVIDER_INFO[s.provider].label}{tx(", then pastes the code into their app. Everyone can then add, edit and lend books: everything is merged at each sync.")}</>}</div>
        </>
      )}

      <Sheet open={qrAccess} onClose={() => !busy && setQrAccess(false)} title={tx('Create a QR invitation')}
        actions={<><button className="btn text" disabled={busy} onClick={() => setQrAccess(false)}>{tx('Cancel')}</button><button className="btn text" disabled={!who.trim() || busy} onClick={createQr}>{busy ? tx('Creating…') : tx('Create')}</button></>}>
        <div style={{ padding: '0 8px' }}>
          <Field label={tx('Name for this access')} value={who} onChange={setWho} autoFocus placeholder={tx('E.g.: Marie’s phone')} />
          <Field label={tx('Permissions')} value={role} onChange={setRole} options={[{ value: 'write', label: tx('Read and write') }, { value: 'read', label: tx('Read only') }]} />
          <div className="hint">{tx('Only this library file is shared. Your Nextcloud login and other files stay private.')}</div>
        </div>
      </Sheet>

      <Sheet open={add} onClose={() => setAdd(false)} title={tx("Add a follower")}
        actions={<><button className="btn text" onClick={() => setAdd(false)}>{tx("Cancel")}</button><button className="btn text" disabled={!who.trim() || busy} onClick={share}>{busy ? tx("Sending…") : tx("Invite")}</button></>}>
        <div style={{ padding: '0 8px' }}>
          <Field label={isDav ? tx("Nextcloud username") : tx("Follower’s email address · {0}", [PROVIDER_INFO[s?.provider]?.label || ''])} value={who} onChange={setWho} autoFocus />
          <Field label={tx("Permissions")} value={role} onChange={setRole} options={[{ value: 'write', label: tx("Read and write") }, { value: 'read', label: tx("Read only") }]} />
        </div>
      </Sheet>

      <Sheet open={!!code} onClose={() => setCode('')} title={tx("Invitation code")}
        actions={<><button className="btn text" onClick={() => setCode('')}>{tx("Close")}</button><button className="btn text" onClick={() => shareCode(code)}>{tx("Send")}</button></>}>
        <div style={{ padding: '0 24px' }}>
          <QrCode text={code} title={tx("Invitation code")} />
          <div className="code-box">{code}</div>
          <div className="hint" style={{ padding: '10px 0 0' }}>{tx("Your follower pastes this code in Settings › Join a shared library.")}</div>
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
    try { await startOAuth(invite.provider); toast(tx("Account connected")) } catch (e) { toast(e.message) }
  }

  const join = async () => {
    setStep('joining')
    try {
      const id = await joinLibrary(code)
      sessionStorage.removeItem(PENDING_CODE)
      setCurrentLibraryId(id)
      toast(tx("You joined “{0}”", [invite.name]))
      navigate('/')
    } catch (e) {
      toast(e.message)
      setStep(invite.publicDav ? 'code' : 'locate')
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
      if (data.app !== 'bibliotheque') throw new Error(tx("This file is not a library"))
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
      toast(tx("“{0}” restored", [L.name]))
      navigate('/')
    } catch (e) { toast(e.message) }
  }

  return (
    <Page title={tx("Join")} back="/settings" sub={tx("Library shared by another user")}>
      {step === 'code' && (
        <>
          <Card pad>
            <textarea className="input" style={{ minHeight: 110, padding: 0, borderRadius: 0 }} placeholder={tx("Paste the invitation code here (BIB1.…)")} value={code} onChange={(e) => setCode(e.target.value)} />
          </Card>
          <QrScanButton prefix="BIB1." style={{ marginBottom: 14 }} onCode={(c) => { try { readInvite(c); setCode(c) } catch { toast(tx("Code not recognised")) } }} />
          {code && !invite && <div className="hint" style={{ color: 'var(--danger)' }}>{tx("Code not recognised")}</div>}
          {invite && (
            <Card>
              <Row icon="library" color={pickColor(invite.name)} title={invite.name} sub={tx("Shared by {0} · {1}{2}", [invite.owner || tx('a user'), PROVIDER_INFO[invite.provider].label, invite.role === 'read' ? tx(' · read only') : ''])} />
              {invite.publicDav && <Row icon="check" color="#24a148" title={tx('No cloud account needed')} sub={tx('Scan, then join. The owner manages your access.')} />}
              {needsAccount ? (
                <Row icon="cloud" color={PROVIDER_INFO[invite.provider].color} title={tx("Sign in to {0}", [PROVIDER_INFO[invite.provider].label])} sub={tx("With the account that received the invitation")} chevron onClick={connect} />
              ) : (
                <Row icon="check" color="#24a148" title={tx("Join the library")} onClick={join} />
              )}
            </Card>
          )}
          <Label>{tx("Another device")}</Label>
          <Card>
            <Row icon="refresh" color="#3e7bfa" title={tx("Find a library in my cloud")} sub={tx("Open the file of an already synced library")} chevron onClick={() => setStep('find')} />
          </Card>
        </>
      )}

      {step === 'joining' && <Spinner />}

      {step === 'locate' && invite && (
        <>
          <div className="hint">{tx("Open the shared folder and tap the file")} <b>{invite.fileName}</b>.</div>
          {invite.provider === 'gdrive' && (
            <Card><Row icon="globe" color="#1fa463" title={tx("Open the Google Drive picker")} chevron onClick={async () => { const f = await pickGoogle('file'); if (f) located({ folder: { id: 'shared', name: tx("Shared") }, file: f }) }} /></Card>
          )}
          <FolderPicker provider={invite.provider} creds={invite.publicDav} mode="file" fileName={invite.fileName} onPick={(r) => r.file && located(r)} />
        </>
      )}

      {step === 'find' && (
        findProvider ? (
          <>
            <div className="hint">{tx("Open the folder chosen when setting up sync and tap the bibliotheque-….json file.")}</div>
            <FolderPicker provider={findProvider} mode="file" onPick={(r) => r.file && adopt(r)} />
          </>
        ) : (
          <Card>
            {Object.entries(PROVIDER_INFO).map(([p, info]) => (
              <Row key={p} icon="cloud" color={info.color} title={info.label} sub={isConnected(p) ? tx("Connected") : tx("Connect this account first (Settings › Cloud accounts)")}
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
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const list = Object.entries(lib.members || {}).filter(([, m]) => !m.removedAt).sort((a, b) => (a[1].role === 'owner' ? -1 : 1) - (b[1].role === 'owner' ? -1 : 1))
  if (!list.length) return null
  return (
    <>
      <Label>{tx("Members")}</Label>
      <Card>
        {list.map(([id, m]) => (
          <Row className="sharing-access-row" key={id} icon="user" color={m.role === 'owner' ? lib.color : '#24a148'} title={`${displayName(m.pseudo, id)}${id === me() ? ` (${tx('You')})` : ''}`}
            sub={m.role === 'owner' ? tx('Owner') : tx('Member')}
            end={isLibraryOwner(lib) && m.role === 'owner' && id !== me() && activeOwners(lib).length > 1 ? <button className="btn text" disabled={busy}
              aria-label={tx('Remove owner {0}', [displayName(m.pseudo, id)])} onClick={async () => {
                if (!confirm(tx('Remove {0} from this library? Their owner membership will be removed.', [displayName(m.pseudo, id)]))) return
                setBusy(true)
                try { await removeLibraryOwner(lib.id, id); toast(tx('Owner removed')) } catch (e) { toast(e.message) }
                setBusy(false)
              }}>{tx('Remove owner')}</button> : undefined} />
        ))}
      </Card>
      <div className="hint">{tx(lib.readOnly ? 'Your reading and ratings stay on this device with read-only access.' : "Everyone sees who read which book and everyone’s ratings; only your own reading and ratings can be changed by you.")}</div>
    </>
  )
}
