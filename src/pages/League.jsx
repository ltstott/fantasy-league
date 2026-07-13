import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'

export default function League() {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    load()
  }, [])

  async function load() {
    // league_standings is a SQL view — see supabase/schema.sql.
    // It already applies the gw_start/gw_end window from scoring_rules.
    const { data, error } = await supabase
      .from('league_standings')
      .select('*')
      .order('season_points', { ascending: false })

    if (error) setError(error.message)
    else setRows(data)
  }

  if (error) return <p className="status-msg status-err">Couldn't load the league: {error}</p>
  if (!rows) return <p className="empty-state">Loading standings…</p>
  if (rows.length === 0) {
    return (
      <p className="empty-state">
        No managers yet. Once squads are entered on the Admin side, the table appears here.
      </p>
    )
  }

  return (
    <>
      <div className="section-label">League Standings</div>
      <table className="league">
        <thead>
          <tr>
            <th>Rank</th>
            <th>Manager</th>
            <th>Paid</th>
            <th>GW Pts</th>
            <th>Best GW</th>
            <th>Season Pts</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.manager_id}>
              <td>
                <span className={`rank-badge ${i === 0 ? 'top' : ''}`}>{i + 1}</span>
              </td>
              <td>
                <Link to={`/manager/${r.manager_id}`}>
                  <div className="mgr-name">{r.manager_name}</div>
                  <div className="mgr-team">{r.team_name}</div>
                </Link>
              </td>
              <td className={r.paid ? 'paid-yes' : 'paid-no'}>{r.paid ? 'Yes' : 'No'}</td>
              <td>{r.gw_points ?? 0}</td>
              <td>{r.best_gw ?? 0}</td>
              <td>
                <span className="pts-total">{r.season_points ?? 0}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}
