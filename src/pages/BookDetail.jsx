import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Page, Card, Row, Label, Stars, Sheet, Field, Switch, Empty, useToast } from '../components/Ui'
import Icon from '../components/Icon'
import Cover from '../components/Cover'
import { db, useLive, saveBook, deleteBook, myData, setMyData, othersData, averageRating } from '../db'
import { displayName } from '../profile'
import LoanSheet from '../components/LoanSheet'
import { download } from '../io/formats'
import { tx, txn, lang } from '../i18n'
import { cleanIsbn, to13, isValidIsbn } from '../isbn'
import { formatBookDate } from '../dates'

// Google Books page: by ISBN, else the Google volume id when the record came from Google, else a book search.
export function googleBooksUrl(book) {
  if (book.isbn) return `https://books.google.com/books?vid=ISBN${encodeURIComponent(book.isbn)}`
  if (book.source === 'google' && book.sourceId) return `https://books.google.com/books?id=${encodeURIComponent(book.sourceId)}`
  return `https://www.google.com/search?tbm=bks&q=${encodeURIComponent([book.title, book.authors?.[0]].filter(Boolean).join(' '))}`
}

// BookFinder price comparison page for the ISBN, in the app language (FR: EUR/France, EN: USD/US).
export function bookFinderUrl(book) {
  const c = cleanIsbn(book.isbn || '')
  if (!isValidIsbn(c)) return ''
  const i = to13(c)
  const [l, cur, dest] = lang === 'fr-FR' ? ['FR', 'EUR', 'FR'] : ['EN', 'USD', 'US']
  return `https://www.bookfinder.com/isbn/${i}/?isbn=${i}&language=${l}&currency=${cur}&destination=${dest}`
}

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
  if (!book || book.deleted) return <Page title={tx("Book")} back><Empty title={tx("Book not found")} /></Page>
  const ro = lib?.readOnly
  const set = (patch) => !ro && saveBook({ ...book, ...patch })
  // Read / rating / dates: specific to each user, editable even in read-only mode.
  const mine = myData(book)
  const setMine = (patch) => setMyData(book, patch)
  const others = othersData(book)
  const avg = averageRating(book)
  const nameOf = (id) => displayName(lib?.members?.[id]?.pseudo, id)

  const info = [
    ['ISBN', book.isbn], [tx("Publisher"), book.publisher], [tx("Publication"), formatBookDate(book.publishedDate, lang)], [tx("Pages"), book.pages],
    [tx("Format"), book.format], [tx("Genre"), book.genre], [tx("Language"), book.language], [tx("Location"), book.location], [tx("Price"), book.price],
  ].filter(([, v]) => v)

  const attachEbook = async (f) => {
    if (!f) return
    await db.files.put({ bookId: book.id, name: f.name, blob: f, size: f.size })
    await set({ hasEbook: true, ebookName: f.name })
    toast(tx("Ebook added"))
  }

  const shareBook = async () => {
    const text = `${book.title}${book.authors?.length ? ` — ${book.authors.join(', ')}` : ''}${book.isbn ? ` (ISBN ${book.isbn})` : ''}`
    if (navigator.share) navigator.share({ title: book.title, text }).catch(() => {})
    else { await navigator.clipboard?.writeText(text); toast(tx("Copied to the clipboard")) }
  }

  return (
    <Page title={book.title} back actions={<button className="icon-btn" aria-label={tx("More")} onClick={() => setMore(true)}><Icon name="more" /></button>}>
      <div className="detail-hero">
        <div className="cover-wrap"><Cover book={book} /></div>
        <div style={{ minWidth: 0 }}>
          <div className="detail-author">{(book.authors || []).join(', ') || tx("Unknown author")}</div>
          {book.subtitle && <div className="detail-meta">{book.subtitle}</div>}
          {book.series && <div className="detail-meta">{book.series}{book.seriesNumber ? `, ${tx('volume {0}', [book.seriesNumber])}` : ''}</div>}
          <div style={{ marginTop: 10 }}><Stars value={mine.rating} onChange={(rating) => setMine({ rating })} /></div>
          {avg && (avg.count > 1 || !mine.rating) && <div className="rating-avg"><Icon name="star" size={15} /> {avg.avg.toFixed(1)} {tx("/ 5 · average of")} {txn(avg.count, '{0} member|{0} members')}</div>}
        </div>
      </div>

      <Card>
        <Row icon="check" color="#24a148" title={tx("Read")} sub={mine.read ? (mine.readEnd ? tx("Finished on {0}", [mine.readEnd]) : tx("Finished")) : tx("Not read yet")}
          end={<Switch checked={mine.read} label={tx("Read")} onChange={(read) => setMine({ read, readEnd: read && !mine.readEnd ? new Date().toISOString().slice(0, 10) : mine.readEnd })} />} />
        <Row icon="hand" color="#f2994a" title={book.loanedTo ? tx("Lent to {0}", [book.loanedTo]) : tx("Lend this book")}
          sub={book.loanedTo ? tx("Since {0} · tap to mark as returned", [book.loanDate || '—']) : tx("Keep track of who you lend it to")}
          onClick={ro ? undefined : () => (book.loanedTo ? set({ loanedTo: '', loanDate: '' }).then(() => toast(tx("Book returned"))) : setLoanOpen(true))} />
        {book.signed && <Row icon="edit" color="#9b51e0" title={tx("Signed copy")} />}
      </Card>

      {others.length > 0 && (
        <>
          <Label>{tx("Other members")}</Label>
          <Card>
            {others.map((o) => (
              <Row key={o.id} icon="user" color="#8e8e93" title={nameOf(o.id)}
                sub={[o.read ? (o.readEnd ? tx('Read on {0}', [o.readEnd]) : tx('Read')) : tx("Not read yet"), o.readStart && !o.read ? tx("started on {0}", [o.readStart]) : ''].filter(Boolean).join(' · ')}
                end={o.rating ? <Stars value={o.rating} size={16} /> : ''} />
            ))}
          </Card>
        </>
      )}

      {book.description && (
        <>
          <Label>{tx("Summary")}</Label>
          <Card pad><Desc text={book.description} /></Card>
        </>
      )}

      {info.length > 0 && (
        <>
          <Label>{tx("Details")}</Label>
          <div className="info-list"><Card>{info.map(([k, v]) => <Row key={k} title={String(v)} sub={k} />)}</Card></div>
        </>
      )}

      {(book.shelves?.length > 0 || book.notes || book.anthology?.length > 0 || mine.readStart) && (
        <>
          <Label>{tx("Personal")}</Label>
          <div className="info-list"><Card>
            {book.shelves?.length > 0 && <Row title={book.shelves.join(', ')} sub={tx("Shelves")} />}
            {mine.readStart && <Row title={`${mine.readStart}${mine.readEnd ? ` → ${mine.readEnd}` : ''}`} sub={tx("My reading")} />}
            {book.notes && <Row title={<span className="desc">{book.notes}</span>} sub={tx("Notes")} />}
            {book.anthology?.length > 0 && <Row title={book.anthology.join(' · ')} sub={tx("Contents (anthology)")} />}
          </Card></div>
        </>
      )}

      <Label>{tx("Ebook")}</Label>
      <Card>
        {file ? (
          <>
            <Row icon="file" color="#2d9cdb" title={file.name} sub={tx("{0} MB · tap to export", [(file.size / 1024 / 1024).toFixed(1)])} onClick={() => download(file.name, file.blob)} />
            {!ro && <Row icon="trash" color="#8e8e93" title={tx("Remove the file")} onClick={async () => { await db.files.delete(book.id); await set({ hasEbook: false, ebookName: '' }) }} />}
          </>
        ) : (
          <label className={`row with-icon${ro ? ' disabled' : ''}`} style={{ cursor: 'pointer' }}>
            <div className="squircle" style={{ background: '#2d9cdb' }}><Icon name="upload" /></div>
            <div className="row-body"><div className="row-title">{tx("Attach an ebook")}</div><div className="row-sub">{tx("EPUB, PDF, MOBI… (stored on this device)")}</div></div>
            <input type="file" hidden accept=".epub,.pdf,.mobi,.azw,.azw3,.cbz,.cbr,.fb2,.txt" onChange={(e) => attachEbook(e.target.files[0])} />
          </label>
        )}
      </Card>

      <div className="bottom-actions">
        <button onClick={() => navigate(`/edit?id=${book.id}`)} disabled={ro}><Icon name="edit" />{tx("Edit")}</button>
        <button onClick={shareBook}><Icon name="share" />{tx("Share")}</button>
        <button className="danger" onClick={() => setConfirmDel(true)} disabled={ro}><Icon name="trash" />{tx("Delete")}</button>
      </div>

      <Sheet open={more} onClose={() => setMore(false)}>
        <Row icon="search" color="#3e7bfa" title={tx("Find other books by this author")} onClick={() => navigate(`/add?mode=search&q=${encodeURIComponent('inauthor:' + (book.authors?.[0] || ''))}`)} />
        {book.series && <Row icon="library" color="#9b51e0" title={tx("Complete the series")} onClick={() => navigate(`/add?mode=search&q=${encodeURIComponent(book.series)}`)} />}
        <Row icon="globe" color="#3e7bfa" title={tx("View on Google Books")} onClick={() => window.open(googleBooksUrl(book), '_blank', 'noopener')} />
        {bookFinderUrl(book) && <Row icon="globe" color="#3e7bfa" title={tx("View on BookFinder")} onClick={() => window.open(bookFinderUrl(book), '_blank', 'noopener')} />}
        {book.isbn && <Row icon="globe" color="#24a148" title={tx("View on Open Library")} onClick={() => window.open(`https://openlibrary.org/isbn/${book.isbn}`, '_blank')} />}
      </Sheet>

      <LoanSheet open={loanOpen} onClose={() => setLoanOpen(false)} lib={lib}
        onPick={async (name) => { await set({ loanedTo: name, loanDate: new Date().toISOString().slice(0, 10) }); toast(tx("Lent to {0}", [name])) }} />

      <Sheet open={confirmDel} onClose={() => setConfirmDel(false)} title={tx("Delete this book?")}
        actions={<><button className="btn text" onClick={() => setConfirmDel(false)}>{tx("Cancel")}</button><button className="btn text danger" onClick={async () => { await deleteBook(book.id); navigate('/', { replace: true }); toast(tx("Book deleted")) }}>{tx("Delete")}</button></>}>
        <div className="hint">“{book.title} {tx("” will be removed from the library")}{lib?.sync ? tx(" and from all synced devices") : ''}.</div>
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
      {long && <button className="btn text" style={{ padding: '8px 0 0' }} onClick={() => setOpen(!open)}>{open ? tx("Less") : tx("More")}</button>}
    </>
  )
}
