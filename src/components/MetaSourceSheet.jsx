import { useEffect, useState } from 'react'
import { Sheet, Spinner, Label } from './Ui'
import Cover from './Cover'
import { candidatesByIsbn, searchBooks, SOURCES, sourceOrder, olCoverByIsbn } from '../api/books'
import { verifyCover } from '../covers'
import { isValidIsbn, cleanIsbn, to13 } from '../isbn'

const FIELDS = [
  ['title', 'Titre'], ['subtitle', 'Sous-titre'], ['authors', 'Auteurs'], ['publisher', 'Éditeur'],
  ['publishedDate', 'Date'], ['pages', 'Pages'], ['genre', 'Genre'], ['language', 'Langue'], ['isbn', 'ISBN'], ['description', 'Résumé'],
]
const show = (v) => (Array.isArray(v) ? v.join(', ') : v ? String(v) : '')

// Choix de la source des métadonnées, champ par champ, et de la couverture parmi celles qui existent vraiment.
export default function MetaSourceSheet({ open, onClose, book, onApply }) {
  const [cands, setCands] = useState(null)
  const [pick, setPick] = useState({})
  const [covers, setCovers] = useState(null)
  const [cover, setCover] = useState('')
  const sources = sourceOrder()

  useEffect(() => {
    if (!open) return
    let alive = true
    setCands(null)
    setCovers(null)
    ;(async () => {
      const isbn = cleanIsbn(book.isbn)
      let c = {}
      if (isValidIsbn(isbn)) c = await candidatesByIsbn(isbn)
      else if (book.title) {
        const res = await searchBooks(`${book.title} ${(book.authors || [])[0] || ''}`)
        for (const s of Object.keys(SOURCES)) c[s] = res.find((r) => r.source === s) || null
      }
      if (!alive) return
      setCands(c)
      const sel = {}
      for (const [k] of FIELDS) sel[k] = sources.find((s) => show(c[s]?.[k])) || null
      setPick(sel)
      const urls = [...new Set([book.cover, ...sources.flatMap((s) => c[s]?.covers || [c[s]?.cover]), isValidIsbn(isbn) ? olCoverByIsbn(to13(isbn)) : ''].filter(Boolean))]
      const ok = []
      for (const u of urls) if (await verifyCover(u)) ok.push(u)
      if (!alive) return
      setCovers(ok)
      setCover(ok[0] || '')
    })()
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, book.isbn, book.title])

  const all = (s) => setPick(Object.fromEntries(FIELDS.map(([k]) => [k, show(cands[s]?.[k]) ? s : pick[k]])))
  const apply = () => {
    const patch = {}
    for (const [k] of FIELDS) if (pick[k] && cands[pick[k]]?.[k]) patch[k] = cands[pick[k]][k]
    if (cover) patch.cover = cover
    onApply(patch)
    onClose()
  }

  return (
    <Sheet open={open} onClose={onClose} title="Source des informations"
      actions={<><button className="btn text" onClick={onClose}>Annuler</button><button className="btn text" disabled={!cands} onClick={apply}>Appliquer</button></>}>
      {!cands ? <><Spinner /><div className="center muted">Interrogation de Google Books et Open Library…</div></> : (
        <>
          <div className="btn-row" style={{ padding: '0 20px 10px' }}>
            {sources.map((s) => <button key={s} className="btn" disabled={!cands[s]} onClick={() => all(s)}>Tout depuis {SOURCES[s]}</button>)}
          </div>
          <Label>Couverture (seules celles qui s’affichent vraiment sont proposées)</Label>
          {covers === null ? <Spinner /> : covers.length === 0 ? <div className="hint">Aucune image trouvée : une couverture sera générée avec le titre.</div> : (
            <div className="cover-choices">
              {covers.map((u) => (
                <button key={u} className={`cover-choice${cover === u ? ' on' : ''}`} onClick={() => setCover(u)} aria-label="Choisir cette couverture">
                  <Cover book={{ cover: u, title: book.title }} eager />
                </button>
              ))}
            </div>
          )}
          <Label>Touchez la valeur à garder</Label>
          <div className="src-grid" style={{ padding: '0 16px' }}>
            <div className="h" />
            {sources.map((s) => <div key={s} className="h">{SOURCES[s]}{!cands[s] && ' (rien)'}</div>)}
            {FIELDS.map(([k, label]) => (
              <Row3 key={k} label={label}>
                {sources.map((s) => {
                  const v = show(cands[s]?.[k])
                  return (
                    <div key={s} className={`src-cell${pick[k] === s ? ' on' : ''}${v ? '' : ' empty'}`} onClick={() => v && setPick({ ...pick, [k]: s })}>
                      {v ? (k === 'description' ? v.slice(0, 140) + (v.length > 140 ? '…' : '') : v) : '—'}
                    </div>
                  )
                })}
              </Row3>
            ))}
          </div>
        </>
      )}
    </Sheet>
  )
}

const Row3 = ({ label, children }) => <><div className="k">{label}</div>{children}</>
