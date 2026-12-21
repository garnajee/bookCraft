import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Page, Sheet, Empty, Row, Bell, useToast } from '../components/Ui'
import Icon from '../components/Icon'
import Cover, { BookTile, SkeletonGrid } from '../components/Cover'
import { openLibraryTrending, googleBooksList, lookupIsbn } from '../api/books'
import { useCurrentLibrary, addBooks, db, useLive } from '../db'
import { feedback } from '../platform'
import { useOnline } from '../components/OfflineBanner'
import { DRAFT_KEY } from './BookEdit'

const PERIODS = [['daily', 'Aujourd’hui'], ['weekly', 'Cette semaine'], ['monthly', 'Ce mois'], ['yearly', 'Cette année']]
const SUBJECTS = [
  ['fiction', 'Romans'], ['thriller', 'Thrillers'], ['science fiction', 'Science-fiction'], ['fantasy', 'Fantasy'],
  ['comics', 'BD & Mangas'], ['juvenile fiction', 'Jeunesse'], ['history', 'Histoire'], ['biography', 'Biographies'],
  ['cooking', 'Cuisine'], ['self-help', 'Développement perso'], ['science', 'Sciences'], ['travel', 'Voyage'],
]
const cache = {}

export default function Trending() {
  const navigate = useNavigate()
  const toast = useToast()
  const { lib } = useCurrentLibrary()
  const [tab, setTab] = useState('trending')
  const [period, setPeriod] = useState('daily')
  const [subject, setSubject] = useState('fiction')
  const [lang, setLang] = useState('fr')
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  const [sel, setSel] = useState(null)
  const owned = useLive(() => db.books.where('libraryId').equals(lib?.id || '').filter((b) => !b.deleted).toArray(), [lib?.id], [])
  const ownedIsbn = new Set(owned.map((b) => b.isbn))
  const ownedTitle = new Set(owned.map((b) => b.title?.toLowerCase()))
  const has = (b) => (b.isbn && ownedIsbn.has(b.isbn)) || ownedTitle.has(b.title?.toLowerCase())

  const [page, setPage] = useState(1)
  const [more, setMore] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const online = useOnline()
  const key = tab === 'trending' ? `ol:${period}` : `gb:${tab}:${subject}:${lang}`
  const fetchPage = (p) => (tab === 'trending' ? openLibraryTrending(period, p) : googleBooksList(subject, tab === 'new' ? 'newest' : 'relevance', lang, p))

  useEffect(() => {
    if (cache[key]?.items?.length) { setItems(cache[key].items); setPage(cache[key].page); setMore(cache[key].more); return }
    let live = true
    setItems(null)
    setError('')
    setPage(1)
    setMore(true)
    fetchPage(1).then((r) => {
      cache[key] = { items: r, page: 1, more: r.length > 0 }
      if (live) { setItems(r); setMore(r.length > 0) }
    }).catch((e) => { if (live) { setError(e.message); setItems([]) } })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, online])

  // La suite se charge quand on arrive en bas de la liste.
  const sentinel = useRef(null)
  useEffect(() => {
    if (!sentinel.current || !items?.length || !more || loadingMore || page >= 6) return
    const io = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting) return
      io.disconnect()
      setLoadingMore(true)
      try {
        const next = await fetchPage(page + 1)
        const seen = new Set(items.map((b) => b.isbn || b.title))
        const add = next.filter((b) => !seen.has(b.isbn || b.title))
        const all = [...items, ...add]
        cache[key] = { items: all, page: page + 1, more: add.length > 0 }
        setItems(all)
        setPage(page + 1)
        setMore(add.length > 0)
      } catch { setMore(false) }
      setLoadingMore(false)
    }, { rootMargin: '500px' })
    io.observe(sentinel.current)
    return () => io.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, more, loadingMore, page, key])

  const add = async (b) => {
    let full = b
    if (b.isbn) { try { full = { ...b, ...((await lookupIsbn(b.isbn)) || {}) } } catch { /* garde la fiche courte */ } }
    await addBooks(lib.id, [{ ...full, cover: full.cover || b.cover }])
    feedback('success')
    toast(`« ${b.title} » ajouté à ${lib.name}`)
    setSel(null)
  }
  const wish = async (b) => {
    await addBooks(lib.id, [{ ...b, shelves: ['À lire'] }])
    toast('Ajouté à l’étagère « À lire »')
    setSel(null)
  }

  return (
    <Page title="Livres tendances" sub={tab === 'trending' ? 'Les plus consultés sur Open Library' : 'Sélection Google Books'} actions={<><span className="spacer" /><Bell /></>}>
      <div className="tabs">
        {[['trending', 'Tendances'], ['new', 'Nouveautés'], ['popular', 'Par genre']].map(([k, l]) => (
          <button key={k} className={`tab${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      <div className="chips">
        {tab === 'trending'
          ? PERIODS.map(([k, l]) => <button key={k} className={`chip${period === k ? ' on' : ''}`} onClick={() => setPeriod(k)}>{l}</button>)
          : <>
            <button className="chip" onClick={() => setLang(lang === 'fr' ? '' : 'fr')}><Icon name="globe" size={16} />{lang === 'fr' ? 'Français' : 'Toutes langues'}</button>
            {SUBJECTS.map(([k, l]) => <button key={k} className={`chip${subject === k ? ' on' : ''}`} onClick={() => setSubject(k)}>{l}</button>)}
          </>}
      </div>

      {items === null ? (
        <SkeletonGrid count={12} label={tab === 'trending' ? 'Recherche des livres tendances…' : 'Recherche dans Google Books…'} />
      ) : items.length === 0 ? (
        <Empty icon="trending" title={navigator.onLine ? 'Rien à afficher' : 'Hors connexion'} text={navigator.onLine ? (error || 'Réessayez plus tard.') : 'Les tendances s’afficheront au retour de la connexion.'} />
      ) : (
        <div className="grid">
          {items.map((b, i) => (
            <BookTile key={i} book={b} onClick={() => setSel(b)}
              badgeLeft={tab === 'trending' ? `${i + 1}` : null}
              badge={has(b) ? 'Possédé' : null} badgeOk />
          ))}
        </div>
      )}
      {items?.length > 0 && more && <div ref={sentinel} className="more-sentinel" />}
      {loadingMore && <div className="loading-label"><span className="dots"><i /><i /><i /></span>Chargement de la suite…</div>}

      <Sheet open={!!sel} onClose={() => setSel(null)}>
        {sel && (
          <>
            <div className="detail-hero" style={{ padding: '4px 24px 16px' }}>
              <div className="cover-wrap" style={{ width: 100 }}><Cover book={sel} /></div>
              <div>
                <div className="detail-title" style={{ fontSize: 21 }}>{sel.title}</div>
                <div className="detail-author">{(sel.authors || []).join(', ')}</div>
                <div className="detail-meta">{[sel.publishedDate && String(sel.publishedDate).slice(0, 4), sel.publisher, sel.pages && `${sel.pages} p.`].filter(Boolean).join(' · ')}</div>
              </div>
            </div>
            {sel.description && <div className="hint" style={{ maxHeight: 160, overflow: 'auto' }}>{sel.description}</div>}
            {has(sel) ? <Row icon="check" color="#24a148" title="Déjà dans votre bibliothèque" /> : (
              <>
                <Row icon="plus" color="#3e7bfa" title={`Ajouter à « ${lib?.name} »`} onClick={() => add(sel)} />
                <Row icon="book" color="#f2994a" title="Ajouter à l’étagère « À lire »" onClick={() => wish(sel)} />
              </>
            )}
            <Row icon="edit" color="#9b51e0" title="Ouvrir la fiche avant d’ajouter" onClick={() => { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(sel)); navigate('/edition?new=1') }} />
          </>
        )}
      </Sheet>
    </Page>
  )
}
