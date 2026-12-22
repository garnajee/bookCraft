import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Page, Sheet, Row, Empty, Label, Bell, timeAgo, useToast } from '../components/Ui'
import Icon from '../components/Icon'
import Cover, { BookTile } from '../components/Cover'
import { useCurrentLibrary, useLive, liveBooks, setCurrentLibraryId, createLibrary, myData, averageRating } from '../db'
import { getSettings, saveSettings } from '../config'
import { syncLibrary, getSyncStatus } from '../sync/engine'
import { PROVIDER_INFO } from '../sync/providers'
import PullToRefresh from '../components/PullToRefresh'
import UpdateBanner from '../components/UpdateBanner'
import { tx, txn } from '../i18n'

const GROUPS = [
  ['none', tx("No grouping")], ['author', tx("Author")], ['series', tx("Series")], ['genre', tx("Genre")],
  ['shelf', tx("Shelf")], ['publisher', tx("Publisher")], ['year', tx("Publication year")], ['status', tx("Reading status")],
]
const SORTS = [['added', tx("Recently added")], ['title', tx("Title")], ['author', tx("Author")], ['rating', tx("Rating")], ['date', tx("Publication date")], ['series', tx("Series and volume")]]

const surname = (a) => (a || '').trim().split(' ').slice(-1)[0] || ''
const collator = new Intl.Collator('fr', { sensitivity: 'base', numeric: true })

function useSyncStatus(libId) {
  const [s, setS] = useState(getSyncStatus(libId))
  useEffect(() => {
    setS(getSyncStatus(libId))
    const h = (e) => e.detail === libId && setS(getSyncStatus(libId))
    window.addEventListener('sync-status', h)
    return () => window.removeEventListener('sync-status', h)
  }, [libId])
  return s
}

export default function Library() {
  const navigate = useNavigate()
  const toast = useToast()
  const { lib, libs } = useCurrentLibrary()
  const books = useLive(() => liveBooks(lib?.id), [lib?.id], null)
  const pref = getSettings()
  const [view, setView] = useState(pref.view || 'grid')
  const [group, setGroup] = useState(pref.group || 'none')
  const [sort, setSort] = useState(pref.sort || 'added')
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [libSheet, setLibSheet] = useState(false)
  const [optSheet, setOptSheet] = useState(false)
  const dq = useDeferredValue(query) // typing stays responsive on large libraries
  const sync = useSyncStatus(lib?.id)

  useEffect(() => { saveSettings({ view, group, sort }) }, [view, group, sort])

  const shelves = useMemo(() => {
    const s = new Set(lib?.shelves || [])
    for (const b of books || []) for (const x of b.shelves || []) s.add(x)
    return [...s]
  }, [books, lib])

  const shown = useMemo(() => {
    let list = books || []
    const q = dq.trim().toLowerCase()
    if (q) list = list.filter((b) => [b.title, b.subtitle, b.isbn, b.series, b.publisher, b.genre, ...(b.authors || [])].join(' ').toLowerCase().includes(q))
    if (filter === 'unread') list = list.filter((b) => !myData(b).read)
    else if (filter === 'read') list = list.filter((b) => myData(b).read)
    else if (filter === 'loaned') list = list.filter((b) => b.loanedTo)
    else if (filter === 'ebook') list = list.filter((b) => b.hasEbook)
    else if (filter === 'signed') list = list.filter((b) => b.signed)
    else if (filter.startsWith('shelf:')) list = list.filter((b) => (b.shelves || []).includes(filter.slice(6)))
    const cmp = {
      added: (a, b) => (b.addedAt || 0) - (a.addedAt || 0),
      title: (a, b) => collator.compare(a.title, b.title),
      author: (a, b) => collator.compare(surname(a.authors?.[0]), surname(b.authors?.[0])) || collator.compare(a.title, b.title),
      rating: (a, b) => (averageRating(b)?.avg || 0) - (averageRating(a)?.avg || 0),
      date: (a, b) => String(b.publishedDate).localeCompare(String(a.publishedDate)),
      series: (a, b) => (!a.series - !b.series) || collator.compare(a.series || '', b.series || '') || (parseFloat(a.seriesNumber) || 0) - (parseFloat(b.seriesNumber) || 0),
    }[sort]
    return [...list].sort(cmp)
  }, [books, dq, filter, sort])

  const groups = useMemo(() => {
    if (group === 'none') return [['', shown]]
    const m = new Map()
    const add = (k, b) => { if (!m.has(k)) m.set(k, []); m.get(k).push(b) }
    for (const b of shown) {
      if (group === 'author') (b.authors?.length ? b.authors : [tx("Unknown author")]).forEach((a) => add(a, b))
      else if (group === 'series') add(b.series || tx("No series"), b)
      else if (group === 'genre') add(b.genre || tx("No genre"), b)
      else if (group === 'shelf') (b.shelves?.length ? b.shelves : [tx("No shelf")]).forEach((s) => add(s, b))
      else if (group === 'publisher') add(b.publisher || tx("Unknown publisher"), b)
      else if (group === 'year') add(String(b.publishedDate || '').slice(0, 4) || tx("Unknown date"), b)
      else if (group === 'status') add(b.loanedTo ? tx("On loan") : myData(b).read ? tx("Read") : tx("To read"), b)
    }
    return [...m.entries()].sort((a, b) => collator.compare(a[0], b[0]))
  }, [shown, group])

  const doSync = async () => {
    try {
      const r = await syncLibrary(lib.id)
      if (!r?.skipped) toast(tx("Library synced"))
      else toast(tx("Set up sync in Settings"))
    } catch (e) { toast(e.message) }
  }

  // Pull-to-refresh: sync now, even if an automatic sync just ran.
  const pullSync = async () => {
    if (!lib.sync) return toast(tx("Set up sync in Settings"))
    if (navigator.onLine === false) return toast(tx("You are offline, sync will run later"))
    try {
      const r = await syncLibrary(lib.id)
      toast(r?.skipped ? tx("Set up sync in Settings") : tx("Library synced"))
    } catch (e) { toast(e.message) }
  }

  // Progressive display: the first books right away, the rest while scrolling.
  const [limit, setLimit] = useState(60)
  useEffect(() => setLimit(60), [lib?.id, filter, dq, group, sort])
  const sentinel = useRef(null)
  const totalShown = shown.length
  useEffect(() => {
    if (!sentinel.current || limit >= totalShown) return
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setLimit((l) => l + 60), { rootMargin: '600px' })
    io.observe(sentinel.current)
    return () => io.disconnect()
  }, [limit, totalShown, groups])
  const visibleGroups = useMemo(() => {
    let left = limit
    const out = []
    for (const [name, list] of groups) {
      if (left <= 0) break
      out.push([name, list.slice(0, left), list.length])
      left -= list.length
    }
    return out
  }, [groups, limit])

  if (!lib) return null
  const readOnly = lib.readOnly
  const count = books?.length ?? 0
  const subParts = [txn(count, '{0} book|{0} books')]
  if (lib.role === 'follower') subParts.push(tx("shared with me"))
  if (lib.sync) subParts.push(sync.state === 'syncing' ? tx("syncing…") : sync.state === 'error' || sync.state === 'auth' ? tx("sync error") : tx('synced {0}', [timeAgo(lib.sync.lastSync)]))

  const open = (b) => navigate(`/book?id=${b.id}`)
  const renderBooks = (list) => view === 'list' ? (
    <div className="card">
      {list.map((b) => (
        <button key={b.id} className="row" onClick={() => open(b)}>
          <div className="list-cover"><Cover book={b} /></div>
          <div className="row-body">
            <div className="row-title">{b.title}</div>
            <div className="row-sub">{(b.authors || []).join(', ')}{b.series ? ` · ${b.series}${b.seriesNumber ? ` #${b.seriesNumber}` : ''}` : ''}</div>
          </div>
          <div className="row-end">{b.loanedTo ? tx("On loan") : myData(b).read ? <Icon name="check" size={18} /> : ''}</div>
        </button>
      ))}
    </div>
  ) : (
    <div className={`grid${view === 'large' ? ' large' : ''}`}>
      {list.map((b) => (
        <BookTile key={b.id} book={b} onClick={() => open(b)}
          badge={b.loanedTo ? tx("On loan") : myData(b).read ? tx("Read") : null} badgeOk={!b.loanedTo && myData(b).read}
          badgeLeft={b.series && b.seriesNumber ? `#${b.seriesNumber}` : null} />
      ))}
    </div>
  )

  return (
    <Page
      title={lib.name}
      onTitleClick={() => setLibSheet(true)}
      sub={<><span className={`sync-dot ${lib.sync ? sync.state : ''}`} /> {subParts.join(' · ')}</>}
      actions={<>
        <button className={`icon-btn${searchOpen ? ' active' : ''}`} aria-label={tx("Search")} onClick={() => setSearchOpen(!searchOpen)}><Icon name="search" /></button>
        {lib.sync && <button className="icon-btn" aria-label={tx("Sync")} onClick={doSync}><Icon name="refresh" /></button>}
        <button className="icon-btn" aria-label={tx("Layout")} onClick={() => setView(view === 'grid' ? 'large' : view === 'large' ? 'list' : 'grid')}><Icon name={view === 'list' ? 'list' : 'grid'} /></button>
        <button className="icon-btn" aria-label={tx("Sort and group")} onClick={() => setOptSheet(true)}><Icon name="sort" /></button>
        <Bell />
      </>}
    >
      <PullToRefresh onRefresh={pullSync} />
      <UpdateBanner />
      {(searchOpen || query) && (
        <div className="search">
          <Icon name="search" />
          <input autoFocus placeholder={tx("Title, author, ISBN, series…")} value={query} onChange={(e) => setQuery(e.target.value)} />
          {query && <button className="icon-btn" aria-label={tx("Clear")} onClick={() => setQuery('')}><Icon name="close" /></button>}
        </div>
      )}

      {libs.length > 1 && (
        <div className="chips">
          {libs.map((l) => (
            <button key={l.id} className={`chip${l.id === lib.id ? ' on' : ''}`} onClick={() => setCurrentLibraryId(l.id)}>
              <span className="dot" style={{ background: l.color }} />{l.name}{l.role === 'follower' && <Icon name="users" size={15} />}
            </button>
          ))}
        </div>
      )}

      {count > 0 && (
        <div className="chips">
          {[['all', tx("All")], ['unread', tx("To read")], ['read', tx("Read")], ['loaned', tx("On loan")], ['ebook', tx("Ebooks")], ['signed', tx("Signed")], ...shelves.map((s) => [`shelf:${s}`, s])].map(([k, l]) => (
            <button key={k} className={`chip${filter === k ? ' on' : ''}`} onClick={() => setFilter(k)}>{l}</button>
          ))}
        </div>
      )}

      {books === null ? null : count === 0 ? (
        <Empty icon="library" title={tx("Your library is empty")} text={tx("Scan a barcode, search for a title or import a list.")}>
          {!readOnly && <button className="btn primary" onClick={() => navigate('/add?mode=scan')}><Icon name="scan" size={20} /> {tx("Scan")}</button>}
          {!readOnly && <button className="btn" onClick={() => navigate('/add?mode=search')}><Icon name="search" size={20} /> {tx("Search")}</button>}
          {!readOnly && <button className="btn" onClick={() => navigate('/import-export')}><Icon name="upload" size={20} /> {tx("Import")}</button>}
        </Empty>
      ) : shown.length === 0 ? (
        <Empty icon="search" title={tx("No matching book")} />
      ) : (
        <>
          {visibleGroups.map(([name, list, total]) => (
            <section key={name || 'all'}>
              {name && <div className="group-title">{name} <span>{total}</span></div>}
              {renderBooks(list)}
            </section>
          ))}
          {limit < totalShown && <div ref={sentinel} className="more-sentinel" />}
        </>
      )}

      {!readOnly && (
        <button className="fab" onClick={() => navigate('/add')}><Icon name="plus" /> {tx("Add")}</button>
      )}

      <Sheet open={libSheet} onClose={() => setLibSheet(false)} title={tx("Libraries")}>
        {libs.map((l) => (
          <Row key={l.id} icon={l.role === 'follower' ? 'users' : 'library'} color={l.color} title={l.name}
            sub={[l.role === 'follower' ? tx("Shared with me") : l.followers?.length ? txn(l.followers.length, '{0} follower|{0} followers') : tx("Personal"), l.sync ? PROVIDER_INFO[l.sync.provider]?.label : tx("On this device")].join(' · ')}
            end={l.id === lib.id ? <Icon name="check" /> : ''}
            onClick={() => { setCurrentLibraryId(l.id); setLibSheet(false) }} />
        ))}
        <Row icon="plus" color="#8e8e93" title={tx("New library")} onClick={async () => {
          const name = prompt(tx("Name of the new library"), tx("Shared library"))
          if (name?.trim()) { const l = await createLibrary(name.trim()); setCurrentLibraryId(l.id); setLibSheet(false) }
        }} />
        <Row icon="users" color="#24a148" title={tx("Join a shared library")} onClick={() => navigate('/share?join=1')} />
      </Sheet>

      <Sheet open={optSheet} onClose={() => setOptSheet(false)} title={tx("Display")}>
        <Label>{tx("Sort by")}</Label>
        <div className="chips" style={{ padding: '0 20px 8px', flexWrap: 'wrap' }}>
          {SORTS.map(([k, l]) => <button key={k} className={`chip${sort === k ? ' on' : ''}`} onClick={() => setSort(k)}>{l}</button>)}
        </div>
        <Label>{tx("Group by")}</Label>
        <div className="chips" style={{ padding: '0 20px 8px', flexWrap: 'wrap' }}>
          {GROUPS.map(([k, l]) => <button key={k} className={`chip${group === k ? ' on' : ''}`} onClick={() => setGroup(k)}>{l}</button>)}
        </div>
        <Label>{tx("Layout")}</Label>
        <div className="chips" style={{ padding: '0 20px 8px' }}>
          {[['grid', tx("Covers")], ['large', tx("Large covers")], ['list', tx("List")]].map(([k, l]) => <button key={k} className={`chip${view === k ? ' on' : ''}`} onClick={() => setView(k)}>{l}</button>)}
        </div>
      </Sheet>
    </Page>
  )
}
