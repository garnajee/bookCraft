import { useEffect, useState } from 'react'
import { Row, Spinner, Sheet, Field } from './Ui'
import Icon from './Icon'
import { getProvider } from '../sync/providers'

// Explorateur de dossiers du cloud connecté : naviguer, créer un dossier, choisir l'emplacement.
// mode 'file' : permet aussi de toucher un fichier .json (rejoindre une bibliothèque partagée).
export default function FolderPicker({ provider, creds, onPick, mode = 'folder', fileName }) {
  const p = getProvider(provider, creds)
  const [trail, setTrail] = useState([p.root()])
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  const [newOpen, setNewOpen] = useState(false)
  const [newName, setNewName] = useState('Bibliothèque')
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

  const shared = provider === 'onedrive' ? { id: '__shared', name: 'Partagés avec moi' } : provider === 'gdrive' ? { id: 'shared', name: 'Partagés avec moi' } : null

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
            sub={!it.isFolder && fileName && it.name === fileName ? 'Fichier de la bibliothèque' : undefined}
            chevron={it.isFolder}
            onClick={() => (it.isFolder ? setTrail([...trail, it]) : onPick({ folder: current, file: it }))} />
        ))}
        {items && !items.length && !error && <div className="hint" style={{ paddingTop: 14 }}>Dossier vide</div>}
        {error && <div className="hint" style={{ paddingTop: 14, color: 'var(--danger)' }}>{error}</div>}
      </div>
      <div className="btn-row" style={{ justifyContent: 'space-between' }}>
        {current.id !== '__shared' && current.id !== 'shared' ? (
          <button className="btn" onClick={() => setNewOpen(true)}><Icon name="folderPlus" size={20} /> Nouveau dossier</button>
        ) : <span />}
        {mode === 'folder' && current.id !== '__shared' && current.id !== 'shared' && (
          <button className="btn primary" onClick={() => onPick({ folder: current })}><Icon name="check" size={20} /> Choisir « {current.name} »</button>
        )}
      </div>
      <Sheet open={newOpen} onClose={() => setNewOpen(false)} title="Nouveau dossier"
        actions={<><button className="btn text" onClick={() => setNewOpen(false)}>Annuler</button><button className="btn text" onClick={create} disabled={!newName.trim()}>Créer</button></>}>
        <div style={{ padding: '0 8px' }}><Field label="Nom du dossier" value={newName} onChange={setNewName} autoFocus /></div>
      </Sheet>
    </div>
  )
}
