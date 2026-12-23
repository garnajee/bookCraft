import { useState, useEffect, useRef, memo } from 'react'
import { olCoverByIsbn, abeCoverByIsbn } from '../api/books'
import { getCover, cachedCover, peekCover, warmCovers } from '../covers'
import { tx } from '../i18n'

const GRADS = [
  ['#3e7bfa', '#6aa1ff'], ['#f2994a', '#f6c26b'], ['#27ae60', '#6fcf97'], ['#9b51e0', '#c38cf0'],
  ['#eb5757', '#f28b82'], ['#2d9cdb', '#7cc8f2'], ['#4f4f4f', '#828282'], ['#c0841a', '#e5b04f'],
]
const hash = (s) => [...(s || '?')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7)

// A cover is always shown: verified image (compressed cache), otherwise a cover generated from the title.
// The image only loads when it reaches the screen; a temporary network error is retried.
export default function Cover(props) {
  return props.direct ? <DirectCover {...props} /> : <CachedCover {...props} />
}

// Books not in the library (trending, search): the browser loads the image straight away, in parallel,
// starting with those on screen; a missing or empty image moves on to the next source.
function DirectCover({ book, badge, badgeLeft, badgeOk, eager }) {
  const candidates = [...new Set([book.cover, ...(book.covers || []), book.isbn ? abeCoverByIsbn(book.isbn) : null, book.isbn ? olCoverByIsbn(book.isbn) : null].filter(Boolean))]
  const [idx, setIdx] = useState(0)
  const [loaded, setLoaded] = useState(false)
  // A copy already on the device is shown at once; otherwise the browser loads the original.
  const [local, setLocal] = useState(() => peekCover(candidates[0]))
  useEffect(() => {
    setIdx(0); setLoaded(false)
    let alive = true
    setLocal(peekCover(candidates[0]))
    cachedCover(candidates[0]).then((u) => alive && u && setLocal(u))
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.cover, book.isbn])
  const src = (idx === 0 && local) || candidates[idx]
  const [a, b] = GRADS[hash(book.title) % GRADS.length]
  return (
    <div className="cover">
      {!loaded && (src ? <div className="cover-loading" /> : (
        <div className="cover-ph" style={{ background: `linear-gradient(160deg, ${a}, ${b})` }}>
          <div className="t">{book.title || tx("Untitled")}</div>
          <div className="a">{(book.authors || [])[0] || ''}</div>
        </div>
      ))}
      {src && (
        <img key={src} src={src} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" referrerPolicy="no-referrer"
          fetchpriority={eager ? 'high' : 'auto'} className={`fade${loaded ? ' in' : ''}`}
          onLoad={(e) => {
            if (e.currentTarget.naturalWidth < 40) return setIdx((i) => i + 1)
            setLoaded(true)
            if (!src.startsWith('blob:')) warmCovers([src]) // kept compressed for next time
          }}
          onError={() => { setLoaded(false); setIdx((i) => i + 1) }} />
      )}
      {badgeLeft && <span className="badge left">{badgeLeft}</span>}
      {badge && <span className={`badge${badgeOk ? ' ok' : ''}`}>{badge}</span>}
    </div>
  )
}

function CachedCover({ book, badge, badgeLeft, badgeOk, eager }) {
  const ref = useRef(null)
  const [visible, setVisible] = useState(!!eager)
  const [src, setSrc] = useState(null)
  const [state, setState] = useState('loading') // loading | ok | none
  const key = `${book.cover || ''}|${book.isbn || ''}`

  useEffect(() => {
    if (visible || !ref.current) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setVisible(true); io.disconnect() } }, { rootMargin: '300px' })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [visible])

  useEffect(() => {
    if (!visible) return
    let alive = true
    setState('loading')
    const candidates = [...new Set([book.cover, ...(book.covers || []), book.isbn ? abeCoverByIsbn(book.isbn) : null, book.isbn ? olCoverByIsbn(book.isbn) : null].filter(Boolean))]
    ;(async () => {
      for (const url of candidates) {
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const s = await getCover(url)
            if (!alive) return
            if (s) { setSrc(s); setState('ok'); return }
            break // not found: next candidate
          } catch {
            await new Promise((r) => setTimeout(r, 800 * (attempt + 1)))
            if (!alive) return
          }
        }
      }
      if (alive) setState('none')
    })()
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, key])

  const [a, b] = GRADS[hash(book.title) % GRADS.length]
  return (
    <div className="cover" ref={ref}>
      {state === 'ok' ? (
        <img src={src} alt="" decoding="async" referrerPolicy="no-referrer" onError={() => setState('none')} />
      ) : state === 'loading' ? (
        <div className="cover-loading" />
      ) : (
        <div className="cover-ph" style={{ background: `linear-gradient(160deg, ${a}, ${b})` }}>
          <div className="t">{book.title || tx("Untitled")}</div>
          <div className="a">{(book.authors || [])[0] || ''}</div>
        </div>
      )}
      {badgeLeft && <span className="badge left">{badgeLeft}</span>}
      {badge && <span className={`badge${badgeOk ? ' ok' : ''}`}>{badge}</span>}
    </div>
  )
}

// onClick is ignored by the comparison (callers pass a new closure on every render): it only depends on the book.
// selected (boolean, library selection mode): the check mark is always rendered and shown by CSS.
export const BookTile = memo(function BookTile({ book, onClick, badge, badgeLeft, badgeOk, direct, selected }) {
  return (
    <div className={`book${selected ? ' selected' : ''}`} data-id={book.id} onClick={onClick} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && onClick?.()}>
      <Cover book={book} badge={badge} badgeLeft={badgeLeft} badgeOk={badgeOk} direct={direct} />
      <div className="book-title">{book.title || tx("Untitled")}</div>
      <div className="book-author">{(book.authors || []).join(', ')}</div>
      <span className="sel-mark" aria-hidden="true" />
    </div>
  )
}, (a, b) => a.book === b.book && a.selected === b.selected && a.badge === b.badge && a.badgeLeft === b.badgeLeft && a.badgeOk === b.badgeOk && a.direct === b.direct)

export function SkeletonGrid({ count = 9, label }) {
  return (
    <>
      {label && <div className="loading-label"><span className="dots"><i /><i /><i /></span>{label}</div>}
      <div className="grid">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="book"><div className="cover"><div className="cover-loading" /></div><div className="sk-line" /><div className="sk-line short" /></div>
        ))}
      </div>
    </>
  )
}
