import { lazy, Suspense, useEffect } from 'react'
import { HashRouter, NavLink, Route, Routes } from 'react-router-dom'
import { startAutoSync } from './lib/sync'
import Home from './pages/Home'

const Bootcamp = lazy(() => import('./pages/Bootcamp'))
const Topics = lazy(() => import('./pages/Topics'))
const Practice = lazy(() => import('./pages/Practice'))
const Pitch = lazy(() => import('./pages/Pitch'))
const Chat = lazy(() => import('./pages/Chat'))
const Phrases = lazy(() => import('./pages/Phrases'))
const Progress = lazy(() => import('./pages/Progress'))
const Settings = lazy(() => import('./pages/Settings'))

const NAV = [
  { to: '/', label: 'Today', ico: '🏠' },
  { to: '/bootcamp', label: 'Pinyin', ico: '🔤' },
  { to: '/topics', label: 'Practice', ico: '🎧' },
  { to: '/chat', label: 'Chat', ico: '💬' },
  { to: '/progress', label: 'Progress', ico: '📈' },
]

export default function App() {
  useEffect(() => void startAutoSync(), [])
  return (
    <HashRouter>
      <main className="app">
        <Suspense fallback={<p className="muted">Loading…</p>}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/bootcamp/*" element={<Bootcamp />} />
            <Route path="/topics" element={<Topics />} />
            <Route path="/practice" element={<Practice />} />
            <Route path="/pitch" element={<Pitch />} />
            <Route path="/chat" element={<Chat />} />
            <Route path="/phrases" element={<Phrases />} />
            <Route path="/progress" element={<Progress />} />
            <Route path="/settings" element={<Settings />} />
          </Routes>
        </Suspense>
      </main>
      <nav className="nav" aria-label="Main">
        <div className="nav-inner">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'}>
              <span className="ico" aria-hidden>
                {n.ico}
              </span>
              {n.label}
            </NavLink>
          ))}
        </div>
      </nav>
    </HashRouter>
  )
}
