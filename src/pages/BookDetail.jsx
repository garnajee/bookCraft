import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Page, Card, Row, Label, Stars, Sheet, Field, Switch, Empty, useToast } from '../components/Ui'
import Icon from '../components/Icon'
import Cover from '../components/Cover'
import { db, useLive, saveBook, deleteBook, myData, setMyData, othersData, averageRating } from '../db'
import { displayName } from '../profile'
import LoanSheet from '../components/LoanSheet'
import { download } from '../io/formats'

export default function BookDetail() {
  const [params] = useSearchParams()
  const id = params.get('id')
  const navigate = useNavigate()
  const toast = useToast()
  const book = useLive(() => db.books.get(id || ''), [id], undefined)
  const lib = useLive(() => (book ? db.libraries.get(book.libraryId) : undefined), [book?.libraryId])
  const file = useLive(() => db.files.get(id || ''), [id])
  const [more, setMore] = useState(false)
  const [loanOpen, setLoanOpen] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)

  if (book === undefined) return null
  if (!book || book.deleted) return <Page title="Book" back><Empty title="Book not found" /></Page>
  const ro = lib?.readOnly
  const set = (patch) => !ro && saveBook({ ...book, ...patch })
  // Read / rating / dates: specific to each user, editable even in read-only mode.
  const mine = myData(book)
  const setMine = (patch) => setMyData(book, patch)
  const others = othersData(book)
  const avg = averageRating(book)
  const nameOf = (id) => displayName(lib?.members?.[id]?.pseudo, id)

  const info = [
    ['ISBN', book.isbn], ['Publisher', book.publisher], ['Publication', book.publishedDate], ['Pages', book.pages],
    ['Format', book.format], ['Genre', book.genre], ['Language', book.language], ['Location', book.location], ['Price', book.price],
  ].filter(([, v]) => v)

  const attachEbook = async (f) => {
    if (!f) return
    await db.files.put({ bookId: book.id, name: f.name, blob: f, size: f.size })
    await set({ hasEbook: true, ebookName: f.name })
    toast('Ebook added')
  }

  const shareBook = async () => {
    const text = `${book.title}${book.authors?.length ? ` — ${book.authors.join(', ')}` : ''}${book.isbn ? ` (ISBN ${book.isbn})` : ''}`
    if (navigator.share) navigator.share({ title: book.title, text }).catch(() => {})
    else { await navigator.clipboard?.writeText(text); toast('Copied to the clipboard') }
  }

  return (
    <Page title={book.title} back actions={<button className="icon-btn" aria-label="More" onClick={() => setMore(true)}><Icon name="more" /></button>}>
      <div className="detail-hero">
        <div className="cover-wrap"><Cover book={book} /></div>
        <div style={{ minWidth: 0 }}>
          <div className="detail-author">{(book.authors || []).join(', ') || 'Unknown author'}</div>
          {book.subtitle && <div className="detail-meta">{book.subtitle}</div>}
          {book.series && <div className="detail-meta">{book.series}{book.seriesNumber ? `, volume ${book.seriesNumber}` : ''}</div>}
          <div style={{ marginTop: 10 }}><Stars value={mine.rating} onChange={(rating) => setMine({ rating })} /></div>
          {avg && (avg.count > 1 || !mine.rating) && <div className="rating-avg"><Icon name="star" size={15} /> {avg.avg.toFixed(1)} / 5 · average of {avg.count} member{avg.count > 1 ? 's' : ''}</div>}
        </div>
      </div>

      <Card>
        <Row icon="check" color="#24a148" title="Read" sub={mine.read ? (mine.readEnd ? `Finished on ${mine.readEnd}` : 'Finished') : 'Not read yet'}
          end={<Switch checked={mine.read} label="Read" onChange={(read) => setMine({ read, readEnd: read && !mine.readEnd ? new Date().toISOString().slice(0, 10) : mine.readEnd })} />} />
        <Row icon="hand" color="#f2994a" title={book.loanedTo ? `Lent to ${book.loanedTo}` : 'Lend this book'}
          sub={book.loanedTo ? `Since ${book.loanDate || '—'} · tap to mark as returned` : 'Keep track of who you lend it to'}
          onClick={ro ? undefined : () => (book.loanedTo ? set({ loanedTo: '', loanDate: '' }).then(() => toast('Book returned')) : setLoanOpen(true))} />
        {book.signed && <Row icon="edit" color="#9b51e0" title="Signed copy" />}
      </Card>

      {others.length > 0 && (
        <>
          <Label>Other members</Label>
          <Card>
            {others.map((o) => (
              <Row key={o.id} icon="user" color="#8e8e93" title={nameOf(o.id)}
                sub={[o.read ? `Read${o.readEnd ? ` on ${o.readEnd}` : ''}` : 'Not read yet', o.readStart && !o.read ? `started on ${o.readStart}` : ''].filter(Boolean).join(' · ')}
                end={o.rating ? <Stars value={o.rating} size={16} /> : ''} />
            ))}
          </Card>
        </>
      )}

      {book.description && (
        <>
          <Label>Summary</Label>
          <Card pad><Desc text={book.description} /></Card>
        </>
      )}

      {info.length > 0 && (
        <>
          <Label>Details</Label>
          <Card>{info.map(([k, v]) => <Row key={k} title={String(v)} sub={k} />)}</Card>
        </>
      )}

      {(book.shelves?.length > 0 || book.notes || book.anthology?.length > 0 || mine.readStart) && (
        <>
          <Label>Personal</Label>
          <Card>
            {book.shelves?.length > 0 && <Row title={book.shelves.join(', ')} sub="Shelves" />}
            {mine.readStart && <Row title={`${mine.readStart}${mine.readEnd ? ` → ${mine.readEnd}` : ''}`} sub="My reading" />}
            {book.notes && <Row title={<span className="desc">{book.notes}</span>} sub="Notes" />}
            {book.anthology?.length > 0 && <Row title={book.anthology.join(' · ')} sub="Contents (anthology)" />}
          </Card>
        </>
      )}

      <Label>Ebook</Label>
      <Card>
        {file ? (
          <>
            <Row icon="file" color="#2d9cdb" title={file.name} sub={`${(file.size / 1024 / 1024).toFixed(1)} MB · tap to export`} onClick={() => download(file.name, file.blob)} />
            {!ro && <Row icon="trash" color="#8e8e93" title="Remove the file" onClick={async () => { await db.files.delete(book.id); await set({ hasEbook: false, ebookName: '' }) }} />}
          </>
        ) : (
          <label className={`row with-icon${ro ? ' disabled' : ''}`} style={{ cursor: 'pointer' }}>
            <div className="squircle" style={{ background: '#2d9cdb' }}><Icon name="upload" /></div>
            <div className="row-body"><div className="row-title">Attach an ebook</div><div className="row-sub">EPUB, PDF, MOBI… (stored on this device)</div></div>
            <input type="file" hidden accept=".epub,.pdf,.mobi,.azw,.azw3,.cbz,.cbr,.fb2,.txt" onChange={(e) => attachEbook(e.target.files[0])} />
          </label>
        )}
      </Card>

      <div className="bottom-actions">
        <button onClick={() => navigate(`/edit?id=${book.id}`)} disabled={ro}><Icon name="edit" />Edit</button>
        <button onClick={shareBook}><Icon name="share" />Share</button>
        <button className="danger" onClick={() => setConfirmDel(true)} disabled={ro}><Icon name="trash" />Delete</button>
      </div>

      <Sheet open={more} onClose={() => setMore(false)}>
        <Row icon="search" color="#3e7bfa" title="Find other books by this author" onClick={() => navigate(`/add?mode=search&q=${encodeURIComponent('inauthor:' + (book.authors?.[0] || ''))}`)} />
        {book.series && <Row icon="library" color="#9b51e0" title="Complete the series" onClick={() => navigate(`/add?mode=search&q=${encodeURIComponent(book.series)}`)} />}
        {book.isbn && <Row icon="globe" color="#24a148" title="View on Open Library" onClick={() => window.open(`https://openlibrary.org/isbn/${book.isbn}`, '_blank')} />}
      </Sheet>

      <LoanSheet open={loanOpen} onClose={() => setLoanOpen(false)} lib={lib}
        onPick={async (name) => { await set({ loanedTo: name, loanDate: new Date().toISOString().slice(0, 10) }); toast(`Lent to ${name}`) }} />

      <Sheet open={confirmDel} onClose={() => setConfirmDel(false)} title="Delete this book?"
        actions={<><button className="btn text" onClick={() => setConfirmDel(false)}>Cancel</button><button className="btn text danger" onClick={async () => { await deleteBook(book.id); navigate('/', { replace: true }); toast('Book deleted') }}>Delete</button></>}>
        <div className="hint">“{book.title} ” will be removed from the library{lib?.sync ? ' and from all synced devices' : ''}.</div>
      </Sheet>
    </Page>
  )
}

function Desc({ text }) {
  const [open, setOpen] = useState(false)
  const long = text.length > 380
  return (
    <>
      <div className={`desc${long && !open ? ' clamp' : ''}`}>{text}</div>
      {long && <button className="btn text" style={{ padding: '8px 0 0' }} onClick={() => setOpen(!open)}>{open ? 'Less' : 'More'}</button>}
    </>
  )
}
