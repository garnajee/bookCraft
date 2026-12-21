import { useEffect, useState } from 'react'
import { Sheet, Label, Row, Switch } from './Ui'
import Icon from './Icon'
import { db } from '../db'
import { displayName, me } from '../profile'

// Personnes à qui l'on prête : une liste enregistrée + les noms récemment utilisés.
const KEY = 'biblio.borrowers'
export function getBorrowers() {
  try { return { list: [], recent: [], ...JSON.parse(localStorage.getItem(KEY)) } } catch { return { list: [], recent: [] } }
}
export function saveBorrowers(b) { localStorage.setItem(KEY, JSON.stringify(b)) }
export function rememberBorrower(name, keep) {
  const b = getBorrowers()
  b.recent = [{ name, at: Date.now() }, ...b.recent.filter((r) => r.name !== name)].slice(0, 12)
  if (keep && !b.list.includes(name)) b.list = [...b.list, name].sort((x, y) => x.localeCompare(y, 'fr'))
  saveBorrowers(b)
}

export default function LoanSheet({ open, onClose, onPick, lib }) {
  const [name, setName] = useState('')
  const [keep, setKeep] = useState(true)
  const [b, setB] = useState(getBorrowers())
  const [fromBooks, setFromBooks] = useState([])
  useEffect(() => {
    if (!open) return
    setB(getBorrowers())
    setName('')
    // Noms déjà utilisés dans cette bibliothèque (y compris par les autres membres).
    db.books.where('libraryId').equals(lib?.id || '').toArray().then((l) => setFromBooks([...new Set(l.map((x) => x.loanedTo).filter(Boolean))]))
  }, [open, lib?.id])

  const members = Object.entries(lib?.members || {}).filter(([id]) => id !== me()).map(([id, m]) => displayName(m.pseudo, id))
  const recent = [...new Set([...b.recent.map((r) => r.name), ...fromBooks])].slice(0, 10)
  const pick = (n) => { rememberBorrower(n, keep && n === name.trim()); onPick(n); onClose() }

  return (
    <Sheet open={open} onClose={onClose} title="Prêter à…"
      actions={<><button className="btn text" onClick={onClose}>Annuler</button><button className="btn text" disabled={!name.trim()} onClick={() => pick(name.trim())}>Prêter</button></>}>
      <div style={{ padding: '0 20px 8px' }}>
        <div className="search" style={{ background: 'var(--bg)', marginBottom: 8 }}>
          <Icon name="user" />
          <input placeholder="Nom de la personne" value={name} onChange={(e) => setName(e.target.value)} list="borrowers-list" onKeyDown={(e) => e.key === 'Enter' && name.trim() && pick(name.trim())} />
          <datalist id="borrowers-list">{[...b.list, ...recent].map((n) => <option key={n} value={n} />)}</datalist>
        </div>
      </div>
      {name.trim() && !b.list.includes(name.trim()) && (
        <Row title="Ajouter à ma liste de personnes" end={<Switch checked={keep} onChange={setKeep} label="Ajouter à ma liste" />} />
      )}
      {recent.length > 0 && (
        <>
          <Label>Récents</Label>
          <div className="chips" style={{ padding: '0 20px 8px', flexWrap: 'wrap' }}>
            {recent.map((n) => <button key={n} className="chip" onClick={() => pick(n)}>{n}</button>)}
          </div>
        </>
      )}
      {b.list.length > 0 && (
        <>
          <Label>Ma liste</Label>
          {b.list.map((n) => <Row key={n} icon="user" color="#f2994a" title={n} onClick={() => pick(n)} />)}
        </>
      )}
      {members.length > 0 && (
        <>
          <Label>Membres de la bibliothèque</Label>
          {members.map((n) => <Row key={n} icon="users" color="#24a148" title={n} onClick={() => pick(n)} />)}
        </>
      )}
    </Sheet>
  )
}
