import { useEffect, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { squadCost, formationString } from '../lib/scoring'

const ORDER = { GKP: 0, DEF: 1, MID: 2, FWD: 3 }

export default function ManagerSquad() {
  const { managerId } = useParams()
  const [manager, setManager] = useState(null)
  const [players, setPlayers] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    load()
  }, [managerId])

  async function load() {
    const { data: mgr, error: mErr } = await supabase
      .from('managers')
      .select('*')
      .eq('id', managerId)
      .single()
    if (mErr) return setError(mErr.message)
    setManager(mgr)

    const { data: squad, error: sErr } = await supabase
      .from('squads')
      .select('player_id')
      .eq('manager_id', managerId)
    if (sErr) return setError(sErr.message)

    const ids = squad.map((s) => s.player_id)
    if (ids.length === 0) return setPlayers([])

    // player_points is a view (supabase/schema.sql) with season/GW points
    // already computed for the active scoring window.
    const { data: pts, error: pErr } = await supabase.from('player_points').select('*').in('player_id', ids)
    if (pErr) return setError(pErr.message)

    const ps = pts.sort((a, b) => ORDER[a.position] - ORDER[b.position])
    setPlayers(ps)
  }

  if (error) return <p className="status-msg status-err">{error}</p>
  if (!manager || !players) return <p className="empty-state">Loading squad…</p>

  const cost = squadCost(players)
  const totalPts = players.reduce((s, p) => s + (p.season_points ?? 0), 0)

  return (
    <>
      <Link to="/" style={{ fontFamily: 'var(--font-mono)', fontSize: 13, color: 'var(--chalk-dim)' }}>
        ← Back to league
      </Link>
      <div className="section-label">{manager.team_name}</div>
      <p style={{ color: 'var(--chalk-dim)', marginTop: -8, fontFamily: 'var(--font-mono)', fontSize: 13 }}>
        {manager.manager_name} · Formation {formationString(players)} · £{cost.toFixed(1)}m · {totalPts} pts
      </p>

      <div className="squad-grid">
        {players.map((p) => (
          <div key={p.id} className={`player-row ${p.position === 'GKP' ? 'gkp' : ''}`}>
            <div className="pos-tag">{p.position}</div>
            <div>
              <div className="player-name">{p.name}</div>
              <div className="player-team">{p.team}</div>
            </div>
            <div className="player-price">£{(p.price_locked ?? p.price)?.toFixed(1)}m</div>
            <div className="player-pts">{p.season_points ?? 0}</div>
          </div>
        ))}
      </div>
    </>
  )
}
