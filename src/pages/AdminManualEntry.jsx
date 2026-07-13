import { useEffect, useMemo, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { adminHeaders, getAdminPassword } from '../lib/adminAuth'
import { scorePlayer } from '../lib/scoring'

const ORDER = { GKP: 0, DEF: 1, MID: 2, FWD: 3 }

export default function AdminManualEntry() {
  if (!getAdminPassword()) return <Navigate to="/admin" replace />

  const [gw, setGw] = useState(1)
  const [players, setPlayers] = useState([])
  const [rules, setRules] = useState(null)
  const [rows, setRows] = useState({}) // player_id -> { minutes, goals, clean_sheet }
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState(null)

  useEffect(() => {
    supabase.from('scoring_rules').select('*').eq('id', 1).single().then(({ data }) => setRules(data))
    supabase.from('app_settings').select('current_gw').eq('id', 1).single().then(({ data }) => {
      if (data?.current_gw) setGw(data.current_gw)
    })
  }, [])

  useEffect(() => {
    loadForGw(gw)
  }, [gw])

  async function loadForGw(gwNum) {
    setLoading(true)
    setMsg(null)

    // Only players who are actually in someone's squad matter for the
    // league table — no point scoring the other 700+.
    const { data: squads } = await supabase.from('squads').select('player_id')
    const ids = [...new Set((squads || []).map((s) => s.player_id))]
    if (ids.length === 0) {
      setPlayers([])
      setLoading(false)
      return
    }

    const { data: ps } = await supabase.from('players').select('id, name, team, position').in('id', ids)
    const sorted = (ps || []).sort((a, b) => (ORDER[a.position] ?? 9) - (ORDER[b.position] ?? 9) || a.name.localeCompare(b.name))
    setPlayers(sorted)

    const { data: existing } = await supabase.from('gw_archive').select('player_id, minutes, goals, clean_sheet').eq('gw', gwNum)
    const prefill = {}
    for (const p of sorted) prefill[p.id] = { minutes: 0, goals: 0, clean_sheet: false }
    for (const e of existing || []) {
      prefill[e.player_id] = { minutes: e.minutes, goals: e.goals, clean_sheet: e.clean_sheet }
    }
    setRows(prefill)
    setLoading(false)
  }

  function update(playerId, field, value) {
    setRows((r) => ({ ...r, [playerId]: { ...r[playerId], [field]: value } }))
  }

  const touchedCount = useMemo(
    () => Object.values(rows).filter((r) => r.minutes > 0 || r.goals > 0 || r.clean_sheet).length,
    [rows]
  )

  async function save() {
    if (!rules) return
    setSaving(true)
    setMsg(null)
    const entries = players.map((p) => ({
      player_id: p.id,
      minutes: rows[p.id]?.minutes || 0,
      goals: rows[p.id]?.goals || 0,
      clean_sheet: !!rows[p.id]?.clean_sheet,
    }))
    try {
      const res = await fetch('/.netlify/functions/run-gameweek', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...adminHeaders() },
        body: JSON.stringify({ action: 'manual_save', gw, entries }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Save failed')
      setMsg({ type: 'ok', text: data.message })
    } catch (e) {
      setMsg({ type: 'err', text: e.message })
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="section-label" style={{ marginTop: 0 }}>
        Manual Points Entry
      </div>
      <div className="card">
        <p style={{ fontFamily: 'var(--font-mono)', fontSize: 13, color: 'var(--chalk-dim)', marginTop: 0 }}>
          Backup for when the FPL API is down or a stat looks wrong. Only shows players who are actually in a
          squad. Saving here overwrites anything already archived for this GW — safe to use for corrections too.
        </p>
        <label htmlFor="mgw">Gameweek number</label>
        <input
          id="mgw"
          type="number"
          min="1"
          max="38"
          value={gw}
          onChange={(e) => setGw(Number(e.target.value))}
          style={{ maxWidth: 120 }}
        />
      </div>

      {loading && <p className="empty-state">Loading squads…</p>}

      {!loading && players.length === 0 && (
        <p className="empty-state">No squads entered yet — nothing to score.</p>
      )}

      {!loading && players.length > 0 && rules && (
        <>
          <div className="squad-grid" style={{ marginBottom: 16 }}>
            {players.map((p) => {
              const row = rows[p.id] || { minutes: 0, goals: 0, clean_sheet: false }
              const preview = scorePlayer({
                position: p.position,
                goals: Number(row.goals) || 0,
                minutes: Number(row.minutes) || 0,
                cleanSheet: !!row.clean_sheet,
                rules,
              })
              return (
                <div key={p.id} className={`player-row ${p.position === 'GKP' ? 'gkp' : ''}`} style={{ gridTemplateColumns: '44px 1fr 70px 60px 70px 50px' }}>
                  <div className="pos-tag">{p.position}</div>
                  <div>
                    <div className="player-name">{p.name}</div>
                    <div className="player-team">{p.team}</div>
                  </div>
                  <input
                    type="number"
                    min="0"
                    max="120"
                    value={row.minutes}
                    onChange={(e) => update(p.id, 'minutes', Number(e.target.value))}
                    title="Minutes played"
                    style={{ padding: '6px 8px', fontSize: 13 }}
                  />
                  <input
                    type="number"
                    min="0"
                    max="10"
                    value={row.goals}
                    onChange={(e) => update(p.id, 'goals', Number(e.target.value))}
                    title="Goals scored"
                    style={{ padding: '6px 8px', fontSize: 13 }}
                  />
                  <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, margin: 0, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      style={{ width: 'auto' }}
                      checked={!!row.clean_sheet}
                      onChange={(e) => update(p.id, 'clean_sheet', e.target.checked)}
                    />
                    CS
                  </label>
                  <div className="player-pts">{preview}</div>
                </div>
              )
            })}
          </div>

          <p style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--chalk-dim)' }}>
            {touchedCount} player{touchedCount === 1 ? '' : 's'} with a non-zero stat entered.
          </p>

          <button className="btn btn-gold" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : `Save GW ${gw} scores`}
          </button>
          {msg && <p className={`status-msg ${msg.type === 'ok' ? 'status-ok' : 'status-err'}`}>{msg.text}</p>}
        </>
      )}
    </>
  )
}
