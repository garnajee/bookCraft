import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Page, Card, Label, Field, Row, Switch, Stars, Empty, useToast } from '../components/Ui'
import Icon from '../components/Icon'
import Cover from '../components/Cover'
import { db, EMPTY_BOOK, saveBook, useCurrentLibrary, myData, setMyData, useLive } from '../db'
import MetaSourceSheet from '../components/MetaSourceSheet'
import LoanSheet from '../components/LoanSheet'
import CoverCropper from '../components/CoverCropper'
import { lookupIsbn } from '../api/books'
import { shrinkImage } from '../io/formats'
import { isValidIsbn, cleanIsbn, to13 } from '../isbn'
import { tx, lang } from '../i18n'
import { formatBookDate, normalizeBookDate } from '../dates'

export const DRAFT_KEY = 'biblio.draft'

export default function BookEdit() {
  const [params] = useSearchParams()
  const id = params.get('id')
  const navigate = useNavigate()
  const toast = useToast()
  const { lib } = useCurrentLibrary()
  const [b, setB] = useState(null)
  const [busy, setBusy] = useState(false)
  const [mine, setMine] = useState(myData(null))
  const [srcOpen, setSrcOpen] = useState(false)
  const [loanOpen, setLoanOpen] = useState(false)
  const [cropFile, setCropFile] = useState(null)
  const targetLib = useLive(() => db.libraries.get(b?.libraryId || lib?.id || ''), [b?.libraryId, lib?.id])

  useEffect(() => {
    if (id) db.books.get(id).then((x) => { setB({ ...EMPTY_BOOK, ...x }); setMine(myData(x)) })
    else {
      let draft = {}
      try { draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY)) || {} } catch { /* vide */ }
      const { read, rating, readStart, readEnd, ...rest } = draft
      setB({ ...EMPTY_BOOK, ...rest })
      setMine({ read: !!read, rating: rating || 0, readStart: readStart || '', readEnd: readEnd || '' })
    }
  }, [id])
  if (!b || !lib) return null
  if (targetLib?.readOnly) return <Page title={tx('Edit')} back><Empty title={tx('Read-only access')} /></Page>

  const set = (k) => (v) => setB((x) => ({ ...x, [k]: v }))
  const isbnOk = !b.isbn || isValidIsbn(b.isbn)

  const fill = async () => {
    setBusy(true)
    try {
      const r = await lookupIsbn(b.isbn)
      if (!r) toast(tx("No record found for this ISBN"))
      else {
        setB((x) => {
          const out = { ...x }
          for (const [k, v] of Object.entries(r)) if (v && (!out[k] || (Array.isArray(out[k]) && !out[k].length))) out[k] = v
          return out
        })
        toast(tx("Record completed"))
      }
    } catch (e) { toast(e.message) }
    setBusy(false)
  }

  const save = async () => {
    if (!b.title.trim()) return toast(tx("The title is required"))
    const isbn = cleanIsbn(b.isbn)
    const split = (t) => t.split(',').map((x) => x.trim()).filter(Boolean)
    const { authorsText, shelvesText, ...rest } = b
    rest.publishedDate = normalizeBookDate(rest.publishedDate, lang)
    const saved = await saveBook({ ...rest, authors: authorsText != null ? split(authorsText) : b.authors, shelves: shelvesText != null ? split(shelvesText) : b.shelves, anthology: (b.anthology || []).map((x) => x.trim()).filter(Boolean), isbn: isValidIsbn(isbn) ? to13(isbn) : b.isbn, libraryId: b.libraryId || lib.id })
    const before = id ? myData(await db.books.get(saved.id)) : myData(null)
    if (JSON.stringify(before) !== JSON.stringify(mine)) await setMyData(saved, mine)
    sessionStorage.removeItem(DRAFT_KEY)
    toast(id ? tx("Changes saved") : tx("Book added"))
    navigate(`/book?id=${saved.id}`, { replace: true })
  }

  // Cover photo: cropping with automatic corner detection.
  const photo = (f) => { if (f) setCropFile(f) }
  const setM = (k) => (v) => setMine((m) => ({ ...m, [k]: v }))

  return (
    <Page title={id ? tx("Edit") : tx("New book")} back
      actions={<button className="btn text" onClick={save}>{tx("Save")}</button>}>
      <div className="detail-hero" style={{ alignItems: 'center' }}>
        <div className="cover-wrap" style={{ width: 110 }}><Cover book={b} /></div>
        <div className="btn-row" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
          <label className="btn"><Icon name="camera" size={20} /> {tx("Cover photo")}
            <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { photo(e.target.files[0]); e.target.value = '' }} />
          </label>
          <label className="btn text"><Icon name="image" size={20} /> {tx("From the gallery")}
            <input type="file" accept="image/*" hidden onChange={(e) => { photo(e.target.files[0]); e.target.value = '' }} />
          </label>
          {b.cover && <button className="btn text" onClick={() => set('cover')('')}>{tx("Remove the image")}</button>}
        </div>
      </div>

      <Card>
        <Field label={tx("Title *")} value={b.title} onChange={set('title')} />
        <Field label={tx("Subtitle")} value={b.subtitle} onChange={set('subtitle')} />
        <Field label={tx("Authors (comma-separated)")} value={b.authorsText ?? (b.authors || []).join(', ')} onChange={set('authorsText')} />
        <div className="field-grid">
          <Field label={tx("Series")} value={b.series} onChange={set('series')} />
          <Field label={tx("Volume")} value={b.seriesNumber} onChange={set('seriesNumber')} inputMode="decimal" />
        </div>
      </Card>

      <Card>
        <Field label={isbnOk ? tx("ISBN-10 or ISBN-13") : tx("ISBN (invalid check digit)")} value={b.isbn} onChange={set('isbn')} inputMode="numeric" />
        {b.isbn && isbnOk && <Row icon="bolt" color="#3e7bfa" title={busy ? tx("Searching…") : tx("Fill in empty fields")} sub={tx("Uses your preferred information source, completed by the others")} onClick={busy ? undefined : fill} />}
        {(b.isbn || b.title) && <Row icon="swap" color="#9b51e0" title={tx("Choose the information source")} sub={tx("Compare information sources and choose the cover")} chevron onClick={() => setSrcOpen(true)} />}
        <Field label={tx("Cover image address")} value={b.cover?.startsWith('data:') ? tx("(saved photo)") : b.cover} onChange={set('cover')} />
      </Card>

      <Label>{tx("Publication")}</Label>
      <Card>
        <div className="field-grid">
          <Field label={tx("Publisher")} value={b.publisher} onChange={set('publisher')} />
          <Field label={tx("Date")} value={formatBookDate(b.publishedDate, lang)} onChange={set('publishedDate')} placeholder={tx(lang === 'fr-FR' ? 'DD/MM/YYYY' : 'MM/DD/YYYY')} />
          <Field label={tx("Pages")} value={b.pages} onChange={set('pages')} inputMode="numeric" />
          <Field label={tx("Format")} value={b.format} onChange={set('format')} options={['', tx("Paperback"), tx("Hardcover"), tx("Pocket"), tx("Comic"), 'Ebook', tx("Audiobook"), tx("Magazine"), tx("Other")]} />
          <Field label={tx("Genre")} value={b.genre} onChange={set('genre')} />
          <Field label={tx("Language")} value={b.language} onChange={set('language')} />
          <Field label={tx("Location")} value={b.location} onChange={set('location')} />
          <Field label={tx("Price")} value={b.price} onChange={set('price')} />
        </div>
        <Field label={tx("Summary")} value={b.description} onChange={set('description')} multiline />
      </Card>

      <Label>{tx("My reading (visible to other members, editable only by me)")}</Label>
      <Card>
        <Row title={tx("My rating")} end={<Stars value={mine.rating} onChange={setM('rating')} />} />
        <Row title={tx("Read")} end={<Switch checked={mine.read} onChange={setM('read')} label={tx("Read")} />} />
        <div className="field-grid">
          <Field label={tx("Started reading")} type="date" value={mine.readStart} onChange={setM('readStart')} />
          <Field label={tx("Finished reading")} type="date" value={mine.readEnd} onChange={setM('readEnd')} />
        </div>
      </Card>

      <Label>{tx("Copy")}</Label>
      <Card>
        <Row title={tx("Signed copy")} end={<Switch checked={b.signed} onChange={set('signed')} label={tx("Signed")} />} />
        <Field label={tx("Shelves (comma-separated)")} value={b.shelvesText ?? (b.shelves || []).join(', ')} onChange={set('shelvesText')} />
        <Row title={b.loanedTo ? tx("Lent to {0}", [b.loanedTo]) : tx("Not lent")} sub={b.loanedTo ? tx("Tap to change") : tx("Choose a person")} chevron onClick={() => setLoanOpen(true)}
          end={b.loanedTo ? <button className="btn text" onClick={(e) => { e.stopPropagation(); setB((x) => ({ ...x, loanedTo: '', loanDate: '' })) }}>{tx("Returned")}</button> : undefined} />
        <Field label={tx("Anthology contents (one title per line)")} value={(b.anthology || []).join('\n')} onChange={(v) => set('anthology')(v.split('\n'))} multiline />
        <Field label={tx("Notes")} value={b.notes} onChange={set('notes')} multiline />
      </Card>

      {lib.shelves?.length > 0 && (
        <div className="chips">
          {lib.shelves.map((s) => (
            <button key={s} className={`chip${b.shelves?.includes(s) ? ' on' : ''}`} onClick={() => setB((x) => { const cur = x.shelves || []; const next = cur.includes(s) ? cur.filter((y) => y !== s) : [...cur, s]; return { ...x, shelves: next, shelvesText: next.join(', ') } })}>{s}</button>
          ))}
        </div>
      )}
      <button className="btn primary block mt" onClick={save}>{tx("Save")}</button>
      {cropFile && <CoverCropper file={cropFile} onCancel={() => setCropFile(null)} onDone={(url) => { set('cover')(url); setCropFile(null) }} />}
      <MetaSourceSheet open={srcOpen} onClose={() => setSrcOpen(false)} book={b} onApply={(patch) => setB((x) => ({ ...x, ...patch, authorsText: undefined }))} />
      <LoanSheet open={loanOpen} onClose={() => setLoanOpen(false)} lib={lib} onPick={(n) => setB((x) => ({ ...x, loanedTo: n, loanDate: new Date().toISOString().slice(0, 10) }))} />
    </Page>
  )
}
