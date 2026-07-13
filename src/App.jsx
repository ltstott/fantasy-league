import { Routes, Route, NavLink, useNavigate } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import { getAdminPassword, clearAdminPassword } from './lib/adminAuth'
import League from './pages/League.jsx'
import ManagerSquad from './pages/ManagerSquad.jsx'
import TeamEntry from './pages/TeamEntry.jsx'
import AdminLogin from './pages/AdminLogin.jsx'
import AdminSquads from './pages/AdminSquads.jsx'
import AdminGameweek from './pages/AdminGameweek.jsx'
import AdminManualEntry from './pages/AdminManualEntry.jsx'
import AdminScoringRules from './pages/AdminScoringRules.jsx'

function Header() {
  const [currentGw, setCurrentGw] = useState(null)
  const isAdmin = !!getAdminPassword()
  const navigate = useNavigate()

  useEffect(() => {
    supabase
      .from('app_settings')
      .select('current_gw')
      .single()
      .then(({ data }) => setCurrentGw(data?.current_gw ?? null))
  }, [])

  function logout() {
    clearAdminPassword()
    navigate('/')
  }

  return (
    <header className="scoreboard">
      <div className="scoreboard-inner">
        <p className="eyebrow">Private League</p>
        <h1 className="h-display title-lg">SNB Fantasy Football</h1>
        <div className="gw-ticker">
          <span>GAMEWEEK</span>
          <strong>{currentGw ?? '—'}</strong>
          <span>· SEASON 2026/27</span>
        </div>
        <nav className="tabs">
          <NavLink to="/" end className={({ isActive }) => (isActive ? 'active' : '')}>
            League
          </NavLink>
          <NavLink to="/join" className={({ isActive }) => (isActive ? 'active' : '')}>
            Enter Team
          </NavLink>
          {isAdmin ? (
            <>
              <NavLink to="/admin/squads" className={({ isActive }) => (isActive ? 'active' : '')}>
                Squads
              </NavLink>
              <NavLink to="/admin/gameweek" className={({ isActive }) => (isActive ? 'active' : '')}>
                Run Gameweek
              </NavLink>
              <NavLink to="/admin/manual" className={({ isActive }) => (isActive ? 'active' : '')}>
                Manual Entry
              </NavLink>
              <NavLink to="/admin/rules" className={({ isActive }) => (isActive ? 'active' : '')}>
                Scoring Rules
              </NavLink>
              <button onClick={logout}>Log out</button>
            </>
          ) : (
            <NavLink to="/admin" className={({ isActive }) => (isActive ? 'active' : '')}>
              Admin
            </NavLink>
          )}
        </nav>
      </div>
    </header>
  )
}

export default function App() {
  return (
    <>
      <Header />
      <div className="wrap">
        <Routes>
          <Route path="/" element={<League />} />
          <Route path="/manager/:managerId" element={<ManagerSquad />} />
          <Route path="/join" element={<TeamEntry />} />
          <Route path="/admin" element={<AdminLogin />} />
          <Route path="/admin/squads" element={<AdminSquads />} />
          <Route path="/admin/gameweek" element={<AdminGameweek />} />
          <Route path="/admin/manual" element={<AdminManualEntry />} />
          <Route path="/admin/rules" element={<AdminScoringRules />} />
        </Routes>
      </div>
    </>
  )
}
