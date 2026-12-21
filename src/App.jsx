import { useEffect } from 'react'
import { BrowserRouter, Routes, Route, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { ToastProvider } from './components/Ui'
import Icon from './components/Icon'
import Library from './pages/Library'
import BookDetail from './pages/BookDetail'
import BookEdit from './pages/BookEdit'
import AddBook from './pages/AddBook'
import Trending from './pages/Trending'
import ImportExport from './pages/ImportExport'
import Settings from './pages/Settings'
import CloudSetup from './pages/CloudSetup'
import Sharing from './pages/Sharing'
import OAuthCallback from './pages/OAuthCallback'
import Notifications from './pages/Notifications'
import OfflineBanner from './components/OfflineBanner'
import { isNative, popBackHandler } from './platform'
import { useUnreadCount } from './notifications'

const NAV = [
  { to: '/', label: 'Bibliothèque', icon: 'library', end: true },
  { to: '/tendances', label: 'Tendances', icon: 'trending' },
  { to: '/echanges', label: 'Import/Export', icon: 'swap' },
  { to: '/reglages', label: 'Réglages', icon: 'settings' },
]

// Bouton retour Android : ferme d'abord la feuille ouverte, sinon revient d'un écran ; à l'accueil, met l'app en arrière-plan.
function useAndroidBack() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  useEffect(() => {
    if (!isNative()) return
    let cancelled = false
    let handle
    import('@capacitor/app').then(async ({ App }) => {
      const h = await App.addListener('backButton', () => {
        if (popBackHandler()) return
        if (pathname === '/' || pathname === '') return App.minimizeApp()
        if ((window.history.state?.idx || 0) > 0) navigate(-1)
        else navigate('/', { replace: true })
      })
      if (cancelled) h.remove()
      else handle = h
    })
    return () => { cancelled = true; handle?.remove() }
  }, [navigate, pathname])
}

function Shell() {
  const { pathname } = useLocation()
  const unread = useUnreadCount()
  useAndroidBack()
  const isActive = (n) => (n.end ? pathname === '/' || ['/livre', '/edition', '/ajouter'].some((p) => pathname.startsWith(p)) : pathname.startsWith(n.to) || (n.to === '/reglages' && ['/cloud', '/partage', '/notifications'].some((p) => pathname.startsWith(p))))
  return (
    <div className="app">
      <OfflineBanner />
      <nav className="side-nav" aria-label="Navigation">
        <div className="side-brand"><img src="/icon.svg" alt="" /> Bibliothèque</div>
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} className={() => `side-item${isActive(n) ? ' active' : ''}`}>
            <Icon name={n.icon} /> {n.label}{n.to === '/reglages' && unread > 0 && <span className="notif-dot" />}
          </NavLink>
        ))}
      </nav>
      <main className="main">
        <Routes>
          <Route path="/" element={<Library />} />
          <Route path="/livre" element={<BookDetail />} />
          <Route path="/edition" element={<BookEdit />} />
          <Route path="/ajouter" element={<AddBook />} />
          <Route path="/tendances" element={<Trending />} />
          <Route path="/echanges" element={<ImportExport />} />
          <Route path="/reglages" element={<Settings />} />
          <Route path="/cloud" element={<CloudSetup />} />
          <Route path="/partage" element={<Sharing />} />
          <Route path="/oauth" element={<OAuthCallback />} />
          <Route path="/notifications" element={<Notifications />} />
          <Route path="*" element={<Library />} />
        </Routes>
      </main>
      <nav className="bottom-nav" aria-label="Navigation">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} className={() => `nav-item${isActive(n) ? ' active' : ''}`}>
            <span className="pill"><Icon name={n.icon} />{n.to === '/reglages' && unread > 0 && <span className="notif-dot" />}</span>
            {n.label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <Shell />
      </ToastProvider>
    </BrowserRouter>
  )
}
