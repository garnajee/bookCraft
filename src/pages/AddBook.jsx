import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Page, Card, Row, Label, Switch, Spinner, Empty, useToast } from '../components/Ui'
import Icon from '../components/Icon'
import Cover, { BookTile } from '../components/Cover'
import Scanner, { decodePhoto, preloadScanner } from '../components/Scanner'
import { feedback } from '../platform'
import { lookupIsbnFast, searchBooks, refineBook } from '../api/books'
import { useCurrentLibrary, addBooks, db } from '../db'
import { isValidIsbn, cleanIsbn, to13, to10, isValid10, isValid13, isbnKey } from '../isbn'
import { DRAFT_KEY } from './BookEdit'
import { tx } from '../i18n'

export default function AddBook() {
  const [params, setParams] = useSearchParams()
  const mode = params.get('mode') || 'menu' // no mode: choice menu (the camera only starts on 'scan')
  const navigate = useNavigate()
  const toast = useToast()
  const { lib } = useCurrentLibrary()
  const [isbn, setIsbn] = useState('')
  const [q, setQ] = useState(params.get('q') || '')
  const [results, setResults] = useState(null)
  const [busy, setBusy] = useState(false)
  const [batch, setBatch] = useState(false)
  const [scanned, setScanned] = useState([])
  const [existing, setExisting] = useState(new Set())
  const pendingScans = useRef(new Set())

  useEffect(() => {
    if (!lib) return
    let cancelled = false
    db.books.where('libraryId').equals(lib.id).filter((b) => !b.deleted).toArray().then((l) => {
      if (!cancelled) setExisting(new Set(l.map((b) => isbnKey(b.isbn)).filter(Boolean)))
    })
    return () => { cancelled = true }
  }, [lib, scanned])
  useEffect(() => { preloadScanner() }, [])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (mode === 'search' && params.get('q')) runSearch(params.get('q')) }, [])

  const setMode = (m) => { setResults(null); setParams(m === 'menu' ? {} : { mode: m }, { replace: true }) }

  const addOne = async (book) => {
    if (isbnKey(book.isbn) && existing.has(isbnKey(book.isbn)) && !confirm(tx("This book is already in the library. Add it anyway?"))) return
    const [saved] = await addBooks(lib.id, [book])
    refineBook(saved.id)
    setExisting((s) => new Set([...s, isbnKey(book.isbn)].filter(Boolean)))
    feedback('success')
    toast(tx("“{0}” added", [book.title]))
    return saved
  }

  const openDraft = (book) => {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(book))
    navigate('/edit?new=1')
  }

  const onScan = async (code) => {
    const isbn = isbnKey(code)
    if (!lib || !isbn) return
    const key = `${lib.id}:${isbn}`
    if (pendingScans.current.has(key) || (!batch && pendingScans.current.size)) return
    if (batch && existing.has(isbn)) { feedback('error'); toast(tx("Already in the library")); return }
    pendingScans.current.add(key)
    if (!batch) feedback('scan')
    setBusy(true)
    try {
      const book = { ...((await lookupIsbnFast(isbn)) || { title: '' }), isbn }
      if (batch) {
        if (book.title) {
          const [saved] = await addBooks(lib.id, [book], { skipExistingIsbns: true })
          setExisting((s) => new Set([...s, isbn]))
          if (!saved) { feedback('error'); toast(tx("Already in the library")) }
          else {
            refineBook(saved.id)
            feedback('success')
            setScanned((s) => [saved, ...s])
            toast(tx("“{0}” added", [book.title]))
          }
        } else { feedback('error'); toast(tx("ISBN {0} (not found)", [isbn])) }
      } else {
        setResults([book])
      }
    } catch (e) { toast(e.message) }
    finally {
      pendingScans.current.delete(key)
      setBusy(pendingScans.current.size > 0)
    }
  }

  const runIsbn = async () => {
    const c = cleanIsbn(isbn)
    if (!isValidIsbn(c)) return toast(tx("Invalid ISBN: check the digits"))
    setBusy(true)
    try {
      const r = await lookupIsbnFast(c)
      setResults(r ? [r] : [])
    } catch (e) { toast(e.message) }
    setBusy(false)
  }

  const runSearch = async (text = q) => {
    if (!text.trim()) return
    setBusy(true)
    setResults(await searchBooks(text.trim()))
    setBusy(false)
  }

  const c = cleanIsbn(isbn)
  const isbnHint = !c ? tx("ISBN-10 or ISBN-13, with or without dashes")
    : isValid13(c) ? tx("Valid ISBN-13{0}", [to10(c) ? ` · ISBN-10 : ${to10(c)}` : ''])
      : isValid10(c) ? tx("Valid ISBN-10 · ISBN-13 : {0}", [to13(c)])
        : c.length >= 10 ? tx("Incorrect check digit") : `${c.length} digit(s)`

  if (!lib) return null
  if (lib.readOnly) return <Page title={tx('Add a book')} back><Empty title={tx('Read-only access')} /></Page>
  return (
    <Page title={tx("Add a book")} back sub={tx("In “{0}”", [lib.name])}>
      {mode === 'menu' ? (
        <>
          <Card>
            <Row icon="scan" color="#3e7bfa" title={tx("Scan with the camera")} sub={tx("Barcode of the book, one or several in a row")} chevron onClick={() => setMode('scan')} />
            <Row icon="edit" color="#24a148" title={tx("Type an ISBN")} sub={tx("ISBN-10 or ISBN-13, with or without dashes")} chevron onClick={() => setMode('isbn')} />
            <Row icon="search" color="#f2994a" title={tx("Search by title or author")} sub={tx("Title, author, keyword…")} chevron onClick={() => setMode('search')} />
            <label className="row with-icon" style={{ cursor: 'pointer' }}>
              <div className="squircle" style={{ background: '#2d9cdb' }}><Icon name="camera" /></div>
              <div className="row-body"><div className="row-title">{tx("Barcode from a gallery photo")}</div><div className="row-sub">{tx("Pick a photo from your gallery: the barcode is found automatically")}</div></div>
              <div className="row-end"><Icon name="chevron" size={18} /></div>
              <input type="file" accept="image/*" hidden onChange={async (e) => {
                const f = e.target.files[0]; e.target.value = ''
                if (!f) return
                setBusy(true)
                const code = await decodePhoto(f).catch(() => null)
                setBusy(false)
                if (code) { setMode('isbn'); onScan(code) } else { feedback('error'); toast(tx("No barcode found in this photo. Try a sharper, closer shot.")) }
              }} />
            </label>
          </Card>
          {busy && <Spinner />}
          <Label>{tx("Other ways")}</Label>
          <Card>
            <Row icon="edit" color="#9b51e0" title={tx("Manual entry")} sub={tx("Fill in the record yourself")} chevron onClick={() => openDraft({})} />
            <Row icon="upload" color="#24a148" title={tx("Bulk import")} sub={tx("CSV, Excel, Calibre, ISBN list, ebooks…")} chevron to="/import-export" />
          </Card>
        </>
      ) : <>
      <div className="tabs">
        {[['menu', tx("Menu")], ['scan', tx("Scan")], ['isbn', 'ISBN'], ['search', tx("Search")]].map(([k, l]) => (
          <button key={k} className={`tab${mode === k ? ' on' : ''}`} onClick={() => setMode(k)}>{l}</button>
        ))}
      </div>

      {mode === 'scan' && (
        <>
          <Scanner onIsbn={onScan} paused={!batch && (busy || results?.length > 0)} onClose={() => setMode('isbn')}
            footer={<>
              <Row icon="bolt" color="#f2994a" title={tx("Batch add")} sub={batch ? `${scanned.length} book(s) added` : tx("Each scanned code is added right away")} end={<Switch checked={batch} onChange={setBatch} label={tx("Batch add")} />} />
              {batch && scanned[0] && <Row title={scanned[0].title} sub={tx("Last added")} />}
            </>} />
          {!batch && results?.length > 0 && <button className="btn primary block" style={{ marginBottom: 14 }} onClick={() => setResults(null)}><Icon name="scan" size={20} /> {tx("Scan another book")}</button>}
          <Card>
            <label className="row with-icon" style={{ cursor: 'pointer' }}>
              <div className="squircle" style={{ background: '#2d9cdb' }}><Icon name="camera" /></div>
              <div className="row-body"><div className="row-title">{tx("Barcode from a gallery photo")}</div><div className="row-sub">{tx("If the live camera does not work")}</div></div>
              <input type="file" accept="image/*" hidden onChange={async (e) => {
                const f = e.target.files[0]; e.target.value = ''
                if (!f) return
                setBusy(true)
                const code = await decodePhoto(f).catch(() => null)
                setBusy(false)
                code ? onScan(code) : (feedback('error'), toast(tx("No barcode found in this photo. Try a sharper, closer shot.")))
              }} />
            </label>
            <Row icon="bolt" color="#f2994a" title={tx("Batch add")} sub={tx("Each scanned code is added right away")} end={<Switch checked={batch} onChange={setBatch} label={tx("Batch add")} />} />
          </Card>
          {batch && scanned.length > 0 && (
            <>
              <Label>{tx("Added during this scan (")}{scanned.length})</Label>
              <div className="carousel">{scanned.map((b, i) => <BookTile key={i} book={b} />)}</div>
            </>
          )}
        </>
      )}

      {mode === 'isbn' && (
        <>
          <div className="search">
            <Icon name="scan" />
            <input autoFocus inputMode="numeric" placeholder="978…" value={isbn} onChange={(e) => setIsbn(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && runIsbn()} />
            <button className="btn primary" style={{ padding: '8px 16px' }} onClick={runIsbn} disabled={!isValidIsbn(c)}>{tx("Search")}</button>
          </div>
          <div className="hint" style={{ color: c && !isValidIsbn(c) && c.length >= 10 ? 'var(--danger)' : undefined }}>{isbnHint}</div>
        </>
      )}

      {mode === 'search' && (
        <div className="search">
          <Icon name="search" />
          <input autoFocus placeholder={tx("Title, author, keyword…")} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && runSearch()} />
          <button className="btn primary" style={{ padding: '8px 16px' }} onClick={() => runSearch()}>{tx("Search")}</button>
        </div>
      )}

      {busy && <Spinner />}
      {!busy && results && results.length === 0 && (
        <Empty icon="search" title={tx("No results")} text={tx("You can enter the book yourself.")}>
          <button className="btn primary" onClick={() => openDraft({ isbn: isValidIsbn(c) ? to13(c) : '', title: mode === 'search' ? q : '' })}>{tx("Manual entry")}</button>
        </Empty>
      )}
      {!busy && results?.length > 0 && (
        <>
          <Label>{results.length} {tx("result")}{results.length > 1 ? 's' : ''}</Label>
          <div className="card">
            {results.map((b, i) => (
              <div key={i} className="row">
                <div className="list-cover" style={{ width: 56 }}><Cover book={b} /></div>
                <div className="row-body" onClick={() => openDraft(b)} style={{ cursor: 'pointer' }}>
                  <div className="row-title">{b.title || tx("Untitled")}</div>
                  <div className="row-sub">{(b.authors || []).join(', ')}{b.publishedDate ? ` · ${String(b.publishedDate).slice(0, 4)}` : ''}{b.publisher ? ` · ${b.publisher}` : ''}</div>
                  {b.isbn && <div className="row-sub">ISBN {b.isbn}{existing.has(b.isbn) ? tx(" · already in the library") : ''}</div>}
                </div>
                <button className="icon-btn" aria-label={tx("Edit before adding")} onClick={() => openDraft(b)}><Icon name="edit" /></button>
                <button className="icon-btn active" aria-label={tx("Add")} onClick={async () => { const s = await addOne(b); if (s && results.length === 1) navigate(`/book?id=${s.id}`) }}><Icon name="plus" /></button>
              </div>
            ))}
          </div>
        </>
      )}

      <Label>{tx("Other ways")}</Label>
      <Card>
        <Row icon="edit" color="#9b51e0" title={tx("Manual entry")} sub={tx("Fill in the record yourself")} chevron onClick={() => openDraft({})} />
        <Row icon="upload" color="#24a148" title={tx("Bulk import")} sub={tx("CSV, Excel, Calibre, ISBN list, ebooks…")} chevron to="/import-export" />
      </Card>
      </>}
    </Page>
  )
}
