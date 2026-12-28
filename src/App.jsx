import { useEffect, lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { ToastProvider } from './components/Ui'
import Icon from './components/Icon'
import Library from './pages/Library'
// Only the library (home screen) is in the first chunk; the other pages load on demand.
const BookDetail = lazy(() => import('./pages/BookDetail'))
const BookEdit = lazy(() => import('./pages/BookEdit'))
const AddBook = lazy(() => import('./pages/AddBook'))
const Trending = lazy(() => import('./pages/Trending'))
const ImportExport = lazy(() => import('./pages/ImportExport'))
const Settings = lazy(() => import('./pages/Settings'))
const CloudSetup = lazy(() => import('./pages/CloudSetup'))
const Sharing = lazy(() => import('./pages/Sharing'))
const OAuthCallback = lazy(() => import('./pages/OAuthCallback'))
const Notifications = lazy(() => import('./pages/Notifications'))
// Once the app is idle, the most used pages are fetched so opening them is instant.
const preloadPages = () => { import('./pages/BookDetail'); import('./pages/Trending'); import('./pages/Settings') }
import OfflineBanner from './components/OfflineBanner'
import { isNative, popBackHandler } from './platform'
import { useUnreadCount } from './notifications'
import { tx } from './i18n'
import { resumeRequestedUpdate } from './appUpdater'

const NAV = [
  { to: '/', label: tx("Library"), icon: 'library', end: true },
  { to: '/trending', label: tx("Trending"), icon: 'trending' },
  { to: '/import-export', label: tx('Import/Export'), icon: 'swap' },
  { to: '/settings', label: tx("Settings"), icon: 'settings' },
]

// Android back button: first closes the open sheet, otherwise goes back one screen; on the home screen, sends the app to the background.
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
  useEffect(() => { resumeRequestedUpdate() }, [pathname])
  useEffect(() => {
    const idle = window.requestIdleCallback || ((f) => setTimeout(f, 3000))
    idle(preloadPages, { timeout: 8000 })
  }, [])
  const isActive = (n) => (n.end ? pathname === '/' || ['/book', '/edit', '/add'].some((p) => pathname.startsWith(p)) : pathname.startsWith(n.to) || (n.to === '/settings' && ['/cloud', '/share', '/notifications'].some((p) => pathname.startsWith(p))))
  return (
    <div className="app">
      <OfflineBanner />
      <nav className="side-nav" aria-label={tx("Navigation")}>
        <div className="side-brand"><img src="/icon.svg" alt="" /> BookCraft</div>
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} className={() => `side-item${isActive(n) ? ' active' : ''}`}>
            <Icon name={n.icon} /> {n.label}{n.to === '/settings' && unread > 0 && <span className="notif-dot" />}
          </NavLink>
        ))}
      </nav>
      <main className="main">
        <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={<Library />} />
          <Route path="/book" element={<BookDetail />} />
          <Route path="/edit" element={<BookEdit />} />
          <Route path="/add" element={<AddBook />} />
          <Route path="/trending" element={<Trending />} />
          <Route path="/import-export" element={<ImportExport />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/cloud" element={<CloudSetup />} />
          <Route path="/share" element={<Sharing />} />
          <Route path="/oauth" element={<OAuthCallback />} />
          <Route path="/notifications" element={<Notifications />} />
          <Route path="*" element={<Library />} />
        </Routes>
        </Suspense>
      </main>
      <nav className="bottom-nav" aria-label={tx("Navigation")}>
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} className={() => `nav-item${isActive(n) ? ' active' : ''}`}>
            <span className="pill"><Icon name={n.icon} />{n.to === '/settings' && unread > 0 && <span className="notif-dot" />}</span>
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
