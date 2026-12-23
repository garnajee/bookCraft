import { useEffect, useState } from 'react'
import { Sheet, Spinner, Label } from './Ui'
import Cover from './Cover'
import { candidatesByIsbn, searchBooks, SOURCES, sourceOrder, olCoverByIsbn, abeCoverByIsbn } from '../api/books'
import { verifyCover } from '../covers'
import { isValidIsbn, cleanIsbn, to13 } from '../isbn'
import { tx, lang } from '../i18n'
import { formatBookDate } from '../dates'

const FIELDS = [
  ['title', tx("Title")], ['subtitle', tx("Subtitle")], ['authors', tx("Authors")], ['publisher', tx("Publisher")],
  ['publishedDate', tx("Date")], ['pages', tx("Pages")], ['genre', tx("Genre")], ['language', tx("Language")], ['isbn', 'ISBN'], ['description', tx("Summary")],
]
const show = (v) => (Array.isArray(v) ? v.join(', ') : v ? String(v) : '')

// Choice of the metadata source, field by field, and of the cover among those that really exist.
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
      const urls = [...new Set([book.cover, ...sources.flatMap((s) => c[s]?.covers || [c[s]?.cover]), isValidIsbn(isbn) ? abeCoverByIsbn(to13(isbn)) : '', isValidIsbn(isbn) ? olCoverByIsbn(to13(isbn)) : ''].filter(Boolean))]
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
    <Sheet open={open} onClose={onClose} title={tx("Information source")}
      actions={<><button className="btn text" onClick={onClose}>{tx("Cancel")}</button><button className="btn text" disabled={!cands} onClick={apply}>{tx("Apply")}</button></>}>
      {!cands ? <><Spinner /><div className="center muted">{tx("Asking the book information sources…")}</div></> : (
        <>
          <div className="btn-row" style={{ padding: '0 20px 10px' }}>
            {sources.map((s) => <button key={s} className="btn" disabled={!cands[s]} onClick={() => all(s)}>{tx("All from")} {SOURCES[s]}</button>)}
          </div>
          <Label>{tx("Cover (only covers that really display are offered)")}</Label>
          {covers === null ? <Spinner /> : covers.length === 0 ? <div className="hint">{tx("No image found: a cover will be generated from the title.")}</div> : (
            <div className="cover-choices">
              {covers.map((u) => (
                <button key={u} className={`cover-choice${cover === u ? ' on' : ''}`} onClick={() => setCover(u)} aria-label={tx("Choose this cover")}>
                  <Cover book={{ cover: u, title: book.title }} eager />
                </button>
              ))}
            </div>
          )}
          <Label>{tx("Tap the value to keep")}</Label>
          <div className="src-table" tabIndex={0} role="region" aria-label={tx("Compare information sources")}>
            <div className="src-grid" style={{ gridTemplateColumns: `92px repeat(${sources.length}, minmax(132px, 1fr))`, minWidth: 124 + sources.length * 132, padding: '0 16px' }}>
              <div className="h" />
              {sources.map((s) => <div key={s} className="h">{SOURCES[s]}{!cands[s] && ` (${tx("No results")})`}</div>)}
              {FIELDS.map(([k, label]) => (
                <SourceRow key={k} label={label}>
                  {sources.map((s) => {
                    const v = k === 'publishedDate' ? formatBookDate(cands[s]?.[k], lang) : show(cands[s]?.[k])
                    return (
                      <div key={s} className={`src-cell${pick[k] === s ? ' on' : ''}${v ? '' : ' empty'}`} onClick={() => v && setPick({ ...pick, [k]: s })}>
                        {v ? (k === 'description' ? v.slice(0, 140) + (v.length > 140 ? '…' : '') : v) : '—'}
                      </div>
                    )
                  })}
                </SourceRow>
              ))}
            </div>
          </div>
        </>
      )}
    </Sheet>
  )
}

const SourceRow = ({ label, children }) => <><div className="k">{label}</div>{children}</>
