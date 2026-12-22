import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Page, Sheet, Empty, Row, Bell, useToast } from '../components/Ui'
import Icon from '../components/Icon'
import Cover, { BookTile, SkeletonGrid } from '../components/Cover'
import { lookupIsbn, gbDown, usesGoogle } from '../api/books'
import { getCached, isFresh, refresh, loadMore, prefetch, MAX_PAGES } from '../trendingStore'
import { useCurrentLibrary, addBooks, db, useLive } from '../db'
import { feedback } from '../platform'
import { useOnline } from '../components/OfflineBanner'
import { DRAFT_KEY } from './BookEdit'
import { tx, lang as appLang } from '../i18n'

const PERIODS = [['daily', tx("Today")], ['weekly', tx("This week")], ['monthly', tx("This month")], ['yearly', tx("This year")]]
const LANGS = [['fr', 'Français'], ['en', 'English'], ['es', 'Español'], ['de', 'Deutsch'], ['it', 'Italiano'], ['', tx("All languages")]]
const LANG_KEY = 'biblio.trendlang'
// Chosen language of the lists (remembered); by default the language of the app.
const initialLang = () => {
  try { const v = localStorage.getItem(LANG_KEY); if (v !== null && LANGS.some(([k]) => k === v)) return v } catch { /* default */ }
  const a = appLang.slice(0, 2)
  return LANGS.some(([k]) => k === a) ? a : 'en'
}
const SUBJECTS = [
  ['fiction', tx("Fiction")], ['thriller', tx("Thrillers")], ['science fiction', tx('Science-fiction')], ['fantasy', tx("Fantasy")],
  ['comics', tx('Comics & manga')], ['juvenile fiction', tx("Children")], ['history', tx("History")], ['biography', tx("Biographies")],
  ['cooking', tx("Cooking")], ['self-help', tx('Self-help')], ['science', tx("Science")], ['travel', tx("Travel")],
]

export default function Trending() {
  const navigate = useNavigate()
  const toast = useToast()
  const { lib } = useCurrentLibrary()
  const [tab, setTab] = useState('trending')
  const [period, setPeriod] = useState('daily')
  const [subject, setSubject] = useState('fiction')
  const [lang, setLangState] = useState(initialLang)
  const setLang = (v) => { setLangState(v); try { localStorage.setItem(LANG_KEY, v) } catch { /* not remembered */ } }
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  const [sel, setSel] = useState(null)
  const owned = useLive(() => db.books.where('libraryId').equals(lib?.id || '').filter((b) => !b.deleted).toArray(), [lib?.id], [])
  const ownedIsbn = new Set(owned.map((b) => b.isbn))
  const ownedTitle = new Set(owned.map((b) => b.title?.toLowerCase()))
  const has = (b) => (b.isbn && ownedIsbn.has(b.isbn)) || ownedTitle.has(b.title?.toLowerCase())

  const [more, setMore] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [slow, setSlow] = useState(false)
  const online = useOnline()
  const gbOut = tab !== 'trending' && usesGoogle(lang) && gbDown()
  const key = tab === 'trending' ? `ol:${period}:${lang}` : `gb:${tab}:${subject}:${lang}`
  useEffect(() => {
    setSlow(false)
    if (items !== null) return
    const t = setTimeout(() => setSlow(true), 3000)
    return () => clearTimeout(t)
  }, [items, key])
  const show = (v) => { setItems(v.items); setMore(v.more && v.page < MAX_PAGES) }

  // Instant display from the device copy, background refresh, then the next page fetched ahead.
  useEffect(() => {
    let live = true
    setError('')
    const cached = getCached(key)
    if (cached?.items?.length) show(cached)
    else setItems(null)
    const after = (v) => {
      if (!live) return
      show(v)
      if (v.page < 2 && v.more) loadMore(key).then((n) => live && n && show(n)).catch(() => {})
      // The other lists of this tab are prepared quietly.
      prefetch(tab === 'trending' ? PERIODS.map(([k]) => `ol:${k}:${lang}`) : SUBJECTS.slice(0, 3).map(([k]) => `gb:${tab}:${k}:${lang}`))
    }
    if (isFresh(cached)) after(cached)
    else if (navigator.onLine) refresh(key).then(after).catch((e) => { if (live && !cached) { setError(/^HTTP/.test(e.message) ? '' : e.message); setItems([]) } })
    else if (!cached) setItems([])
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, online])

  // Next pages load well before reaching the bottom of the list.
  const sentinel = useRef(null)
  useEffect(() => {
    if (!sentinel.current || !items?.length || !more || loadingMore) return
    const io = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting) return
      io.disconnect()
      setLoadingMore(true)
      try { const v = await loadMore(key); if (v) show(v) } catch { setMore(false) }
      setLoadingMore(false)
    }, { rootMargin: '1500px' })
    io.observe(sentinel.current)
    return () => io.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, more, loadingMore, key])

  const add = async (b) => {
    let full = b
    if (b.isbn) { try { full = { ...b, ...((await lookupIsbn(b.isbn)) || {}) } } catch { /* keep the short record */ } }
    await addBooks(lib.id, [{ ...full, cover: full.cover || b.cover }])
    feedback('success')
    toast(tx("“{0}” added to {1}", [b.title, lib.name]))
    setSel(null)
  }
  const wish = async (b) => {
    await addBooks(lib.id, [{ ...b, shelves: [tx("To read")] }])
    toast(tx("Added to the “To read” shelf"))
    setSel(null)
  }

  return (
    <Page title={tx("Trending books")} sub={tab === 'trending' || !usesGoogle(lang) ? tx("Most viewed on Open Library") : tx("Google Books selection")} actions={<><span className="spacer" /><Bell /></>}>
      <div className="tabs">
        {[['trending', tx("Trending")], ['new', tx("New releases")], ['popular', tx("By genre")]].map(([k, l]) => (
          <button key={k} className={`tab${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      <div className="chips trend-langs" role="group" aria-label={tx("Language")}>
        <Icon name="globe" size={16} />
        {LANGS.map(([k, l]) => <button key={k} className={`chip${lang === k ? ' on' : ''}`} onClick={() => setLang(k)}>{l}</button>)}
      </div>
      <div className="chips">
        {tab === 'trending'
          ? PERIODS.map(([k, l]) => <button key={k} className={`chip${period === k ? ' on' : ''}`} onClick={() => setPeriod(k)}>{l}</button>)
          : <>
            {SUBJECTS.map(([k, l]) => <button key={k} className={`chip${subject === k ? ' on' : ''}`} onClick={() => setSubject(k)}>{l}</button>)}
          </>}
      </div>

      {items === null ? (
        <SkeletonGrid count={12} label={slow ? tx("{0} is slow to respond, still trying…", [tab === 'trending' || !usesGoogle(lang) || gbOut ? 'Open Library' : 'Google Books']) : tab === 'trending' || gbOut || !usesGoogle(lang) ? tx("Looking for trending books…") : tx("Searching Google Books…")} />
      ) : items.length === 0 ? (
        <Empty icon="trending" title={navigator.onLine ? tx("Nothing to show") : tx("Offline")} text={navigator.onLine ? (error || tx("Try again later.")) : tx("Trending books will show when the connection is back.")} />
      ) : (
        <>
        {gbOut && <div className="hint">{tx("Google Books is unavailable (key missing or quota reached): showing Open Library books instead.")}</div>}
        <div className="grid">
          {items.map((b, i) => (
            <BookTile key={b.isbn || b.sourceId || i} book={b} direct onClick={() => setSel(b)}
              badgeLeft={tab === 'trending' ? `${i + 1}` : null}
              badge={has(b) ? tx("Owned") : null} badgeOk />
          ))}
        </div>
        </>
      )}
      {items?.length > 0 && more && <div ref={sentinel} className="more-sentinel" />}
      {loadingMore && <div className="loading-label"><span className="dots"><i /><i /><i /></span>{tx("Loading more…")}</div>}

      <Sheet open={!!sel} onClose={() => setSel(null)}>
        {sel && (
          <>
            <div className="detail-hero" style={{ padding: '4px 24px 16px' }}>
              <div className="cover-wrap" style={{ width: 100 }}><Cover book={sel} direct eager /></div>
              <div>
                <div className="detail-title" style={{ fontSize: 21 }}>{sel.title}</div>
                <div className="detail-author">{(sel.authors || []).join(', ')}</div>
                <div className="detail-meta">{[sel.publishedDate && String(sel.publishedDate).slice(0, 4), sel.publisher, sel.pages && `${sel.pages} p.`].filter(Boolean).join(' · ')}</div>
              </div>
            </div>
            {sel.description && <div className="hint" style={{ maxHeight: 160, overflow: 'auto' }}>{sel.description}</div>}
            {has(sel) ? <Row icon="check" color="#24a148" title={tx("Already in your library")} /> : (
              <>
                <Row icon="plus" color="#3e7bfa" title={tx("Add to “{0}”", [lib?.name])} onClick={() => add(sel)} />
                <Row icon="book" color="#f2994a" title={tx("Add to the “To read” shelf")} onClick={() => wish(sel)} />
              </>
            )}
            <Row icon="edit" color="#9b51e0" title={tx("Open the record before adding")} onClick={() => { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(sel)); navigate('/edit?new=1') }} />
          </>
        )}
      </Sheet>
    </Page>
  )
}
