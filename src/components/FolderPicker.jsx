import { useEffect, useState } from 'react'
import { Row, Spinner, Sheet, Field } from './Ui'
import Icon from './Icon'
import { getProvider } from '../sync/providers'
import { tx } from '../i18n'

// Folder browser for the connected cloud: navigate, create a folder, choose the location.
// mode 'file': also lets you tap a .json file (to join a shared library).
export default function FolderPicker({ provider, creds, onPick, mode = 'folder', fileName }) {
  const p = getProvider(provider, creds)
  const [trail, setTrail] = useState([p.root()])
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  const [newOpen, setNewOpen] = useState(false)
  const [newName, setNewName] = useState(tx("Library"))
  const current = trail[trail.length - 1]

  const load = async () => {
    setItems(null)
    setError('')
    try {
      if (current.id === '__shared') {
        setItems((await p.sharedWithMe()).filter((i) => i.isFolder || /\.json(\.gz)?$/i.test(i.name)))
      } else {
        const list = await p.list(current)
        setItems(list.filter((i) => i.isFolder || (mode === 'file' && /\.json(\.gz)?$/i.test(i.name))).sort((a, b) => (b.isFolder - a.isFolder) || a.name.localeCompare(b.name)))
      }
    } catch (e) {
      setError(e.message)
      setItems([])
    }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [current])

  const create = async () => {
    try {
      const f = await p.mkdir(current, newName.trim())
      setNewOpen(false)
      setTrail([...trail, { ...f, isFolder: true }])
    } catch (e) { setError(e.message) }
  }

  const shared = provider === 'onedrive' ? { id: '__shared', name: tx("Shared with me") } : provider === 'gdrive' ? { id: 'shared', name: tx("Shared with me") } : null

  return (
    <div>
      <div className="crumbs">
        {trail.map((t, i) => (
          <span key={i} style={{ display: 'contents' }}>
            {i > 0 && <Icon name="chevron" size={14} />}
            <button onClick={() => setTrail(trail.slice(0, i + 1))}>{t.name}</button>
          </span>
        ))}
      </div>
      <div className="card">
        {trail.length === 1 && shared && <Row icon="users" color="#8e8e93" title={shared.name} chevron onClick={() => setTrail([...trail, shared])} />}
        {items === null ? <Spinner /> : items.map((it) => (
          <Row key={it.id || it.path} icon={it.isFolder ? 'folder' : 'file'} color={it.isFolder ? '#f2b33d' : '#8e8e93'} title={it.name}
            sub={!it.isFolder && fileName && it.name === fileName ? tx("Library file") : undefined}
            chevron={it.isFolder}
            onClick={() => (it.isFolder ? setTrail([...trail, it]) : onPick({ folder: current, file: it }))} />
        ))}
        {items && !items.length && !error && <div className="hint" style={{ paddingTop: 14 }}>{tx("Empty folder")}</div>}
        {error && <div className="hint" style={{ paddingTop: 14, color: 'var(--danger)' }}>{error}</div>}
      </div>
      <div className="btn-row" style={{ justifyContent: 'space-between' }}>
        {current.id !== '__shared' && current.id !== 'shared' ? (
          <button className="btn" onClick={() => setNewOpen(true)}><Icon name="folderPlus" size={20} /> {tx("New folder")}</button>
        ) : <span />}
        {mode === 'folder' && current.id !== '__shared' && current.id !== 'shared' && (
          <button className="btn primary" onClick={() => onPick({ folder: current })}><Icon name="check" size={20} /> {tx("Choose “")}{current.name}”</button>
        )}
      </div>
      <Sheet open={newOpen} onClose={() => setNewOpen(false)} title={tx("New folder")}
        actions={<><button className="btn text" onClick={() => setNewOpen(false)}>{tx("Cancel")}</button><button className="btn text" onClick={create} disabled={!newName.trim()}>{tx("Create")}</button></>}>
        <div style={{ padding: '0 8px' }}><Field label={tx("Folder name")} value={newName} onChange={setNewName} autoFocus /></div>
      </Sheet>
    </div>
  )
}
