import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Page, Card, Label, Field, Row, Switch, Stars, useToast } from '../components/Ui'
import Icon from '../components/Icon'
import Cover from '../components/Cover'
import { db, EMPTY_BOOK, saveBook, useCurrentLibrary, myData, setMyData } from '../db'
import MetaSourceSheet from '../components/MetaSourceSheet'
import LoanSheet from '../components/LoanSheet'
import CoverCropper from '../components/CoverCropper'
import { lookupIsbn } from '../api/books'
import { shrinkImage } from '../io/formats'
import { isValidIsbn, cleanIsbn, to13 } from '../isbn'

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

  const set = (k) => (v) => setB((x) => ({ ...x, [k]: v }))
  const isbnOk = !b.isbn || isValidIsbn(b.isbn)

  const fill = async () => {
    setBusy(true)
    try {
      const r = await lookupIsbn(b.isbn)
      if (!r) toast('Aucune fiche trouvée pour cet ISBN')
      else {
        setB((x) => {
          const out = { ...x }
          for (const [k, v] of Object.entries(r)) if (v && (!out[k] || (Array.isArray(out[k]) && !out[k].length))) out[k] = v
          return out
        })
        toast('Fiche complétée')
      }
    } catch (e) { toast(e.message) }
    setBusy(false)
  }

  const save = async () => {
    if (!b.title.trim()) return toast('Le titre est obligatoire')
    const isbn = cleanIsbn(b.isbn)
    const split = (t) => t.split(',').map((x) => x.trim()).filter(Boolean)
    const { authorsText, shelvesText, ...rest } = b
    const saved = await saveBook({ ...rest, authors: authorsText != null ? split(authorsText) : b.authors, shelves: shelvesText != null ? split(shelvesText) : b.shelves, anthology: (b.anthology || []).map((x) => x.trim()).filter(Boolean), isbn: isValidIsbn(isbn) ? to13(isbn) : b.isbn, libraryId: b.libraryId || lib.id })
    const before = id ? myData(await db.books.get(saved.id)) : myData(null)
    if (JSON.stringify(before) !== JSON.stringify(mine)) await setMyData(saved, mine)
    sessionStorage.removeItem(DRAFT_KEY)
    toast(id ? 'Modifications enregistrées' : 'Livre ajouté')
    navigate(`/livre?id=${saved.id}`, { replace: true })
  }

  // Photo de couverture : recadrage avec détection automatique des coins.
  const photo = (f) => { if (f) setCropFile(f) }
  const setM = (k) => (v) => setMine((m) => ({ ...m, [k]: v }))

  return (
    <Page title={id ? 'Modifier' : 'Nouveau livre'} back
      actions={<button className="btn text" onClick={save}>Enregistrer</button>}>
      <div className="detail-hero" style={{ alignItems: 'center' }}>
        <div className="cover-wrap" style={{ width: 110 }}><Cover book={b} /></div>
        <div className="btn-row" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
          <label className="btn"><Icon name="camera" size={20} /> Photo de la couverture
            <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { photo(e.target.files[0]); e.target.value = '' }} />
          </label>
          <label className="btn text"><Icon name="image" size={20} /> Depuis la galerie
            <input type="file" accept="image/*" hidden onChange={(e) => { photo(e.target.files[0]); e.target.value = '' }} />
          </label>
          {b.cover && <button className="btn text" onClick={() => set('cover')('')}>Retirer l’image</button>}
        </div>
      </div>

      <Card>
        <Field label="Titre *" value={b.title} onChange={set('title')} />
        <Field label="Sous-titre" value={b.subtitle} onChange={set('subtitle')} />
        <Field label="Auteurs (séparés par des virgules)" value={b.authorsText ?? (b.authors || []).join(', ')} onChange={set('authorsText')} />
        <div className="field-grid">
          <Field label="Série" value={b.series} onChange={set('series')} />
          <Field label="Tome" value={b.seriesNumber} onChange={set('seriesNumber')} inputMode="decimal" />
        </div>
      </Card>

      <Card>
        <Field label={isbnOk ? 'ISBN-10 ou ISBN-13' : 'ISBN (clé de contrôle invalide)'} value={b.isbn} onChange={set('isbn')} inputMode="numeric" />
        {b.isbn && isbnOk && <Row icon="bolt" color="#3e7bfa" title={busy ? 'Recherche…' : 'Compléter les champs vides'} sub="Google Books d’abord, Open Library en complément (réglable)" onClick={busy ? undefined : fill} />}
        {(b.isbn || b.title) && <Row icon="swap" color="#9b51e0" title="Choisir la source des informations" sub="Comparer Google Books et Open Library, choisir la couverture" chevron onClick={() => setSrcOpen(true)} />}
        <Field label="Adresse de l’image de couverture" value={b.cover?.startsWith('data:') ? '(photo enregistrée)' : b.cover} onChange={set('cover')} />
      </Card>

      <Label>Publication</Label>
      <Card>
        <div className="field-grid">
          <Field label="Éditeur" value={b.publisher} onChange={set('publisher')} />
          <Field label="Date" value={b.publishedDate} onChange={set('publishedDate')} placeholder="AAAA-MM-JJ" />
          <Field label="Pages" value={b.pages} onChange={set('pages')} inputMode="numeric" />
          <Field label="Format" value={b.format} onChange={set('format')} options={['', 'Broché', 'Relié', 'Poche', 'Bande dessinée', 'Ebook', 'Livre audio', 'Magazine', 'Autre']} />
          <Field label="Genre" value={b.genre} onChange={set('genre')} />
          <Field label="Langue" value={b.language} onChange={set('language')} />
          <Field label="Emplacement" value={b.location} onChange={set('location')} />
          <Field label="Prix" value={b.price} onChange={set('price')} />
        </div>
        <Field label="Résumé" value={b.description} onChange={set('description')} multiline />
      </Card>

      <Label>Ma lecture (visible des autres membres, modifiable par moi seul)</Label>
      <Card>
        <Row title="Ma note" end={<Stars value={mine.rating} onChange={setM('rating')} />} />
        <Row title="Lu" end={<Switch checked={mine.read} onChange={setM('read')} label="Lu" />} />
        <div className="field-grid">
          <Field label="Début de lecture" type="date" value={mine.readStart} onChange={setM('readStart')} />
          <Field label="Fin de lecture" type="date" value={mine.readEnd} onChange={setM('readEnd')} />
        </div>
      </Card>

      <Label>Exemplaire</Label>
      <Card>
        <Row title="Exemplaire dédicacé" end={<Switch checked={b.signed} onChange={set('signed')} label="Dédicacé" />} />
        <Field label="Étagères (séparées par des virgules)" value={b.shelvesText ?? (b.shelves || []).join(', ')} onChange={set('shelvesText')} />
        <Row title={b.loanedTo ? `Prêté à ${b.loanedTo}` : 'Non prêté'} sub={b.loanedTo ? 'Toucher pour changer' : 'Choisir une personne'} chevron onClick={() => setLoanOpen(true)}
          end={b.loanedTo ? <button className="btn text" onClick={(e) => { e.stopPropagation(); setB((x) => ({ ...x, loanedTo: '', loanDate: '' })) }}>Rendu</button> : undefined} />
        <Field label="Contenu d’anthologie (un titre par ligne)" value={(b.anthology || []).join('\n')} onChange={(v) => set('anthology')(v.split('\n'))} multiline />
        <Field label="Notes" value={b.notes} onChange={set('notes')} multiline />
      </Card>

      {lib.shelves?.length > 0 && (
        <div className="chips">
          {lib.shelves.map((s) => (
            <button key={s} className={`chip${b.shelves?.includes(s) ? ' on' : ''}`} onClick={() => setB((x) => { const cur = x.shelves || []; const next = cur.includes(s) ? cur.filter((y) => y !== s) : [...cur, s]; return { ...x, shelves: next, shelvesText: next.join(', ') } })}>{s}</button>
          ))}
        </div>
      )}
      <button className="btn primary block mt" onClick={save}>Enregistrer</button>
      {cropFile && <CoverCropper file={cropFile} onCancel={() => setCropFile(null)} onDone={(url) => { set('cover')(url); setCropFile(null) }} />}
      <MetaSourceSheet open={srcOpen} onClose={() => setSrcOpen(false)} book={b} onApply={(patch) => setB((x) => ({ ...x, ...patch, authorsText: undefined }))} />
      <LoanSheet open={loanOpen} onClose={() => setLoanOpen(false)} lib={lib} onPick={(n) => setB((x) => ({ ...x, loanedTo: n, loanDate: new Date().toISOString().slice(0, 10) }))} />
    </Page>
  )
}
