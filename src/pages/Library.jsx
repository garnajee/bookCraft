import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Page, Sheet, Row, Empty, Label, Bell, timeAgo, useToast } from '../components/Ui'
import Icon from '../components/Icon'
import Cover, { BookTile } from '../components/Cover'
import { useCurrentLibrary, useLive, liveBooks, setCurrentLibraryId, createLibrary, myData, averageRating } from '../db'
import { getSettings, saveSettings } from '../config'
import { syncLibrary, getSyncStatus } from '../sync/engine'
import { PROVIDER_INFO } from '../sync/providers'

const GROUPS = [
  ['none', 'Aucun regroupement'], ['author', 'Auteur'], ['series', 'Série'], ['genre', 'Genre'],
  ['shelf', 'Étagère'], ['publisher', 'Éditeur'], ['year', 'Année de publication'], ['status', 'Statut de lecture'],
]
const SORTS = [['added', 'Ajout récent'], ['title', 'Titre'], ['author', 'Auteur'], ['rating', 'Note'], ['date', 'Date de publication'], ['series', 'Série et tome']]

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
  const sync = useSyncStatus(lib?.id)

  useEffect(() => { saveSettings({ view, group, sort }) }, [view, group, sort])

  const shelves = useMemo(() => {
    const s = new Set(lib?.shelves || [])
    for (const b of books || []) for (const x of b.shelves || []) s.add(x)
    return [...s]
  }, [books, lib])

  const shown = useMemo(() => {
    let list = books || []
    const q = query.trim().toLowerCase()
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
      series: (a, b) => collator.compare(a.series || '~', b.series || '~') || (parseFloat(a.seriesNumber) || 0) - (parseFloat(b.seriesNumber) || 0),
    }[sort]
    return [...list].sort(cmp)
  }, [books, query, filter, sort])

  const groups = useMemo(() => {
    if (group === 'none') return [['', shown]]
    const m = new Map()
    const add = (k, b) => { if (!m.has(k)) m.set(k, []); m.get(k).push(b) }
    for (const b of shown) {
      if (group === 'author') (b.authors?.length ? b.authors : ['Auteur inconnu']).forEach((a) => add(a, b))
      else if (group === 'series') add(b.series || 'Hors série', b)
      else if (group === 'genre') add(b.genre || 'Sans genre', b)
      else if (group === 'shelf') (b.shelves?.length ? b.shelves : ['Sans étagère']).forEach((s) => add(s, b))
      else if (group === 'publisher') add(b.publisher || 'Éditeur inconnu', b)
      else if (group === 'year') add(String(b.publishedDate || '').slice(0, 4) || 'Date inconnue', b)
      else if (group === 'status') add(b.loanedTo ? 'Prêtés' : myData(b).read ? 'Lus' : 'À lire', b)
    }
    return [...m.entries()].sort((a, b) => collator.compare(a[0], b[0]))
  }, [shown, group])

  const doSync = async () => {
    try {
      const r = await syncLibrary(lib.id)
      if (!r?.skipped) toast('Bibliothèque synchronisée')
      else toast('Synchro à configurer dans Réglages')
    } catch (e) { toast(e.message) }
  }

  // Affichage progressif : les premiers livres tout de suite, la suite au fil du défilement.
  const [limit, setLimit] = useState(60)
  useEffect(() => setLimit(60), [lib?.id, filter, query, group, sort])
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
  const subParts = [`${count} livre${count > 1 ? 's' : ''}`]
  if (lib.role === 'follower') subParts.push('partagée avec moi')
  if (lib.sync) subParts.push(sync.state === 'syncing' ? 'synchronisation…' : sync.state === 'error' || sync.state === 'auth' ? 'erreur de synchro' : `synchro ${timeAgo(lib.sync.lastSync)}`)

  const open = (b) => navigate(`/livre?id=${b.id}`)
  const renderBooks = (list) => view === 'list' ? (
    <div className="card">
      {list.map((b) => (
        <button key={b.id} className="row" onClick={() => open(b)}>
          <div className="list-cover"><Cover book={b} /></div>
          <div className="row-body">
            <div className="row-title">{b.title}</div>
            <div className="row-sub">{(b.authors || []).join(', ')}{b.series ? ` · ${b.series}${b.seriesNumber ? ` #${b.seriesNumber}` : ''}` : ''}</div>
          </div>
          <div className="row-end">{b.loanedTo ? 'Prêté' : myData(b).read ? <Icon name="check" size={18} /> : ''}</div>
        </button>
      ))}
    </div>
  ) : (
    <div className={`grid${view === 'large' ? ' large' : ''}`}>
      {list.map((b) => (
        <BookTile key={b.id} book={b} onClick={() => open(b)}
          badge={b.loanedTo ? 'Prêté' : myData(b).read ? 'Lu' : null} badgeOk={!b.loanedTo && myData(b).read}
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
        <button className={`icon-btn${searchOpen ? ' active' : ''}`} aria-label="Rechercher" onClick={() => setSearchOpen(!searchOpen)}><Icon name="search" /></button>
        {lib.sync && <button className="icon-btn" aria-label="Synchroniser" onClick={doSync}><Icon name="refresh" /></button>}
        <button className="icon-btn" aria-label="Affichage" onClick={() => setView(view === 'grid' ? 'large' : view === 'large' ? 'list' : 'grid')}><Icon name={view === 'list' ? 'list' : 'grid'} /></button>
        <button className="icon-btn" aria-label="Trier et regrouper" onClick={() => setOptSheet(true)}><Icon name="sort" /></button>
        <Bell />
      </>}
    >
      {(searchOpen || query) && (
        <div className="search">
          <Icon name="search" />
          <input autoFocus placeholder="Titre, auteur, ISBN, série…" value={query} onChange={(e) => setQuery(e.target.value)} />
          {query && <button className="icon-btn" aria-label="Effacer" onClick={() => setQuery('')}><Icon name="close" /></button>}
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
          {[['all', 'Tous'], ['unread', 'À lire'], ['read', 'Lus'], ['loaned', 'Prêtés'], ['ebook', 'Ebooks'], ['signed', 'Dédicacés'], ...shelves.map((s) => [`shelf:${s}`, s])].map(([k, l]) => (
            <button key={k} className={`chip${filter === k ? ' on' : ''}`} onClick={() => setFilter(k)}>{l}</button>
          ))}
        </div>
      )}

      {books === null ? null : count === 0 ? (
        <Empty icon="library" title="Votre bibliothèque est vide" text="Scannez un code-barres, cherchez un titre ou importez une liste.">
          {!readOnly && <button className="btn primary" onClick={() => navigate('/ajouter?mode=scan')}><Icon name="scan" size={20} /> Scanner</button>}
          {!readOnly && <button className="btn" onClick={() => navigate('/ajouter?mode=search')}><Icon name="search" size={20} /> Rechercher</button>}
          {!readOnly && <button className="btn" onClick={() => navigate('/echanges')}><Icon name="upload" size={20} /> Importer</button>}
        </Empty>
      ) : shown.length === 0 ? (
        <Empty icon="search" title="Aucun livre ne correspond" />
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
        <button className="fab" onClick={() => navigate('/ajouter')}><Icon name="plus" /> Ajouter</button>
      )}

      <Sheet open={libSheet} onClose={() => setLibSheet(false)} title="Bibliothèques">
        {libs.map((l) => (
          <Row key={l.id} icon={l.role === 'follower' ? 'users' : 'library'} color={l.color} title={l.name}
            sub={[l.role === 'follower' ? 'Partagée avec moi' : l.followers?.length ? `${l.followers.length} abonné(s)` : 'Personnelle', l.sync ? PROVIDER_INFO[l.sync.provider]?.label : 'Sur cet appareil'].join(' · ')}
            end={l.id === lib.id ? <Icon name="check" /> : ''}
            onClick={() => { setCurrentLibraryId(l.id); setLibSheet(false) }} />
        ))}
        <Row icon="plus" color="#8e8e93" title="Nouvelle bibliothèque" onClick={async () => {
          const name = prompt('Nom de la nouvelle bibliothèque', 'Bibliothèque partagée')
          if (name?.trim()) { const l = await createLibrary(name.trim()); setCurrentLibraryId(l.id); setLibSheet(false) }
        }} />
        <Row icon="users" color="#24a148" title="Rejoindre une bibliothèque partagée" onClick={() => navigate('/partage?join=1')} />
      </Sheet>

      <Sheet open={optSheet} onClose={() => setOptSheet(false)} title="Affichage">
        <Label>Trier par</Label>
        <div className="chips" style={{ padding: '0 20px 8px', flexWrap: 'wrap' }}>
          {SORTS.map(([k, l]) => <button key={k} className={`chip${sort === k ? ' on' : ''}`} onClick={() => setSort(k)}>{l}</button>)}
        </div>
        <Label>Regrouper par</Label>
        <div className="chips" style={{ padding: '0 20px 8px', flexWrap: 'wrap' }}>
          {GROUPS.map(([k, l]) => <button key={k} className={`chip${group === k ? ' on' : ''}`} onClick={() => setGroup(k)}>{l}</button>)}
        </div>
        <Label>Présentation</Label>
        <div className="chips" style={{ padding: '0 20px 8px' }}>
          {[['grid', 'Couvertures'], ['large', 'Grandes couvertures'], ['list', 'Liste']].map(([k, l]) => <button key={k} className={`chip${view === k ? ' on' : ''}`} onClick={() => setView(k)}>{l}</button>)}
        </div>
      </Sheet>
    </Page>
  )
}
