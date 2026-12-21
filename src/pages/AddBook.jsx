import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Page, Card, Row, Label, Switch, Spinner, Empty, useToast } from '../components/Ui'
import Icon from '../components/Icon'
import Cover, { BookTile } from '../components/Cover'
import Scanner, { decodePhoto, preloadScanner } from '../components/Scanner'
import { feedback } from '../platform'
import { lookupIsbnFast, searchBooks, refineBook } from '../api/books'
import { useCurrentLibrary, addBooks, db } from '../db'
import { isValidIsbn, cleanIsbn, to13, to10, isValid10, isValid13 } from '../isbn'
import { DRAFT_KEY } from './BookEdit'

export default function AddBook() {
  const [params, setParams] = useSearchParams()
  const mode = params.get('mode') || 'scan'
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

  useEffect(() => {
    if (!lib) return
    db.books.where('libraryId').equals(lib.id).filter((b) => !b.deleted).toArray().then((l) => setExisting(new Set(l.map((b) => b.isbn).filter(Boolean))))
  }, [lib, scanned])
  useEffect(() => { preloadScanner() }, [])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (mode === 'search' && params.get('q')) runSearch(params.get('q')) }, [])

  const setMode = (m) => { setResults(null); setParams({ mode: m }, { replace: true }) }

  const addOne = async (book) => {
    if (book.isbn && existing.has(book.isbn) && !confirm('Ce livre est déjà dans la bibliothèque. L’ajouter quand même ?')) return
    const [saved] = await addBooks(lib.id, [book])
    refineBook(saved.id)
    setExisting((s) => new Set([...s, book.isbn]))
    feedback('success')
    toast(`« ${book.title} » ajouté`)
    return saved
  }

  const openDraft = (book) => {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(book))
    navigate('/edition?new=1')
  }

  const onScan = async (code) => {
    if (!batch) feedback('scan')
    setBusy(true)
    try {
      const book = (await lookupIsbnFast(code)) || { title: '', isbn: code }
      if (batch) {
        if (existing.has(code)) { feedback('error'); toast('Déjà dans la bibliothèque') }
        else if (book.title) { const [sv] = await addBooks(lib.id, [book]); refineBook(sv.id); feedback('success'); setScanned((s) => [book, ...s]); toast(`« ${book.title} » ajouté`) }
        else { feedback('error'); setScanned((s) => [{ ...book, title: `ISBN ${code} (introuvable)` }, ...s]) }
      } else {
        setResults([book])
      }
    } catch (e) { toast(e.message) }
    setBusy(false)
  }

  const runIsbn = async () => {
    const c = cleanIsbn(isbn)
    if (!isValidIsbn(c)) return toast('ISBN invalide : vérifiez les chiffres')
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
  const isbnHint = !c ? 'ISBN-10 ou ISBN-13, avec ou sans tirets'
    : isValid13(c) ? `ISBN-13 valide${to10(c) ? ` · ISBN-10 : ${to10(c)}` : ''}`
      : isValid10(c) ? `ISBN-10 valide · ISBN-13 : ${to13(c)}`
        : c.length >= 10 ? 'Clé de contrôle incorrecte' : `${c.length} chiffre(s)`

  if (!lib) return null
  return (
    <Page title="Ajouter un livre" back sub={`Dans « ${lib.name} »`}>
      <div className="tabs">
        {[['scan', 'Scanner'], ['isbn', 'ISBN'], ['search', 'Recherche']].map(([k, l]) => (
          <button key={k} className={`tab${mode === k ? ' on' : ''}`} onClick={() => setMode(k)}>{l}</button>
        ))}
      </div>

      {mode === 'scan' && (
        <>
          <Scanner onIsbn={onScan} paused={!batch && (busy || results?.length > 0)} onClose={() => setMode('isbn')}
            footer={<>
              <Row icon="bolt" color="#f2994a" title="Ajout en rafale" sub={batch ? `${scanned.length} livre(s) ajouté(s)` : 'Chaque code scanné est ajouté directement'} end={<Switch checked={batch} onChange={setBatch} label="Ajout en rafale" />} />
              {batch && scanned[0] && <Row title={scanned[0].title} sub="Dernier ajout" />}
            </>} />
          {!batch && results?.length > 0 && <button className="btn primary block" style={{ marginBottom: 14 }} onClick={() => setResults(null)}><Icon name="scan" size={20} /> Scanner un autre livre</button>}
          <Card>
            <label className="row with-icon" style={{ cursor: 'pointer' }}>
              <div className="squircle" style={{ background: '#2d9cdb' }}><Icon name="camera" /></div>
              <div className="row-body"><div className="row-title">Photo du code-barres</div><div className="row-sub">Si la caméra en direct ne fonctionne pas</div></div>
              <input type="file" accept="image/*" capture="environment" hidden onChange={async (e) => {
                const f = e.target.files[0]; e.target.value = ''
                if (!f) return
                const code = await decodePhoto(f).catch(() => null)
                code ? onScan(code) : (feedback('error'), toast('Aucun code-barres lisible sur la photo'))
              }} />
            </label>
            <Row icon="bolt" color="#f2994a" title="Ajout en rafale" sub="Chaque code scanné est ajouté directement" end={<Switch checked={batch} onChange={setBatch} label="Ajout en rafale" />} />
          </Card>
          {batch && scanned.length > 0 && (
            <>
              <Label>Ajoutés pendant ce scan ({scanned.length})</Label>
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
            <button className="btn primary" style={{ padding: '8px 16px' }} onClick={runIsbn} disabled={!isValidIsbn(c)}>Chercher</button>
          </div>
          <div className="hint" style={{ color: c && !isValidIsbn(c) && c.length >= 10 ? 'var(--danger)' : undefined }}>{isbnHint}</div>
        </>
      )}

      {mode === 'search' && (
        <div className="search">
          <Icon name="search" />
          <input autoFocus placeholder="Titre, auteur, mot-clé…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && runSearch()} />
          <button className="btn primary" style={{ padding: '8px 16px' }} onClick={() => runSearch()}>Chercher</button>
        </div>
      )}

      {busy && <Spinner />}
      {!busy && results && results.length === 0 && (
        <Empty icon="search" title="Aucun résultat" text="Vous pouvez saisir le livre vous-même.">
          <button className="btn primary" onClick={() => openDraft({ isbn: isValidIsbn(c) ? to13(c) : '', title: mode === 'search' ? q : '' })}>Saisie manuelle</button>
        </Empty>
      )}
      {!busy && results?.length > 0 && (
        <>
          <Label>{results.length} résultat{results.length > 1 ? 's' : ''}</Label>
          <div className="card">
            {results.map((b, i) => (
              <div key={i} className="row">
                <div className="list-cover" style={{ width: 56 }}><Cover book={b} /></div>
                <div className="row-body" onClick={() => openDraft(b)} style={{ cursor: 'pointer' }}>
                  <div className="row-title">{b.title || 'Sans titre'}</div>
                  <div className="row-sub">{(b.authors || []).join(', ')}{b.publishedDate ? ` · ${String(b.publishedDate).slice(0, 4)}` : ''}{b.publisher ? ` · ${b.publisher}` : ''}</div>
                  {b.isbn && <div className="row-sub">ISBN {b.isbn}{existing.has(b.isbn) ? ' · déjà dans la bibliothèque' : ''}</div>}
                </div>
                <button className="icon-btn" aria-label="Modifier avant d'ajouter" onClick={() => openDraft(b)}><Icon name="edit" /></button>
                <button className="icon-btn active" aria-label="Ajouter" onClick={async () => { const s = await addOne(b); if (s && results.length === 1) navigate(`/livre?id=${s.id}`) }}><Icon name="plus" /></button>
              </div>
            ))}
          </div>
        </>
      )}

      <Label>Autres moyens</Label>
      <Card>
        <Row icon="edit" color="#9b51e0" title="Saisie manuelle" sub="Remplir la fiche vous-même" chevron onClick={() => openDraft({})} />
        <Row icon="upload" color="#24a148" title="Import en masse" sub="CSV, Excel, Calibre, liste d’ISBN, ebooks…" chevron to="/echanges" />
      </Card>
    </Page>
  )
}
