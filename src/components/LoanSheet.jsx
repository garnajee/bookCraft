import { useEffect, useState } from 'react'
import { Sheet, Label, Row, Switch } from './Ui'
import Icon from './Icon'
import { db } from '../db'
import { displayName, me } from '../profile'
import { tx } from '../i18n'

// People you lend to: a saved list + recently used names.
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
    // Names already used in this library (including by other members).
    db.books.where('libraryId').equals(lib?.id || '').toArray().then((l) => setFromBooks([...new Set(l.map((x) => x.loanedTo).filter(Boolean))]))
  }, [open, lib?.id])

  const members = Object.entries(lib?.members || {}).filter(([id]) => id !== me()).map(([id, m]) => displayName(m.pseudo, id))
  const recent = [...new Set([...b.recent.map((r) => r.name), ...fromBooks])].slice(0, 10)
  const pick = (n) => { rememberBorrower(n, keep && n === name.trim()); onPick(n); onClose() }

  return (
    <Sheet open={open} onClose={onClose} title={tx("Lend to…")}
      actions={<><button className="btn text" onClick={onClose}>{tx("Cancel")}</button><button className="btn text" disabled={!name.trim()} onClick={() => pick(name.trim())}>{tx("Lend")}</button></>}>
      <div style={{ padding: '0 20px 8px' }}>
        <div className="search" style={{ background: 'var(--bg)', marginBottom: 8 }}>
          <Icon name="user" />
          <input placeholder={tx("Person’s name")} value={name} onChange={(e) => setName(e.target.value)} list="borrowers-list" onKeyDown={(e) => e.key === 'Enter' && name.trim() && pick(name.trim())} />
          <datalist id="borrowers-list">{[...b.list, ...recent].map((n) => <option key={n} value={n} />)}</datalist>
        </div>
      </div>
      {name.trim() && !b.list.includes(name.trim()) && (
        <Row title={tx("Add to my list of people")} end={<Switch checked={keep} onChange={setKeep} label={tx("Add to my list")} />} />
      )}
      {recent.length > 0 && (
        <>
          <Label>{tx("Recent")}</Label>
          <div className="chips" style={{ padding: '0 20px 8px', flexWrap: 'wrap' }}>
            {recent.map((n) => <button key={n} className="chip" onClick={() => pick(n)}>{n}</button>)}
          </div>
        </>
      )}
      {b.list.length > 0 && (
        <>
          <Label>{tx("My list")}</Label>
          {b.list.map((n) => <Row key={n} icon="user" color="#f2994a" title={n} onClick={() => pick(n)} />)}
        </>
      )}
      {members.length > 0 && (
        <>
          <Label>{tx("Library members")}</Label>
          {members.map((n) => <Row key={n} icon="users" color="#24a148" title={n} onClick={() => pick(n)} />)}
        </>
      )}
    </Sheet>
  )
}
