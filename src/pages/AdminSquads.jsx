import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { adminHeaders, getAdminPassword } from '../lib/adminAuth'
import { validateSquad, squadCost } from '../lib/scoring'
import { Navigate } from 'react-router-dom'

export default function AdminSquads() {
  if (!getAdminPassword()) return <Navigate to="/admin" replace />

  const [managers, setManagers] = useState([])
  const [players, setPlayers] = useState([])
  const [rules, setRules] = useState(null)
  const [selectedManager, setSelectedManager] = useState(null)
  const [squad, setSquad] = useState([]) // array of player objects
  const [search, setSearch] = useState('')
  const [newName, setNewName] = useState('')
  const [newTeam, setNewTeam] = useState('')
  const [msg, setMsg] = useState(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    loadManagers()
    loadPlayers()
    loadRules()
  }, [])

  useEffect(() => {
    if (selectedManager) loadSquad(selectedManager)
  }, [selectedManager])

  async function loadManagers() {
    const { data } = await supabase.from('managers').select('*').order('manager_name')
    setManagers(data || [])
  }

  async function loadPlayers() {
    const { data } = await supabase.from('players').select('*').order('name')
    setPlayers(data || [])
  }

  async function loadRules() {
    const { data } = await supabase.from('scoring_rules').select('*').eq('id', 1).single()
    setRules(data)
  }

  async function loadSquad(managerId) {
    const { data } = await supabase.from('squads').select('player_id').eq('manager_id', managerId)
    const ids = new Set((data || []).map((r) => r.player_id))
    setSquad(players.filter((p) => ids.has(p.id)))
  }

  async function addManager(e) {
    e.preventDefault()
    if (!newName || !newTeam) return
    const res = await fetch('/.netlify/functions/admin-write', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...adminHeaders() },
      body: JSON.stringify({ action: 'add_manager', manager_name: newName, team_name: newTeam }),
    })
    if (res.ok) {
      setNewName('')
      setNewTeam('')
      loadManagers()
    } else {
      setMsg({ type: 'err', text: 'Could not add manager' })
    }
  }

  async function copyEditLink(m) {
    setMsg(null)
    try {
      const res = await fetch('/.netlify/functions/admin-write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...adminHeaders() },
        body: JSON.stringify({ action: 'get_edit_link', manager_id: m.id }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Could not get link')
      const url = `${window.location.origin}/join?manager_id=${m.id}&token=${data.edit_token}`
      await navigator.clipboard.writeText(url)
      setMsg({ type: 'ok', text: `Edit link copied for ${m.manager_name} — send it to them directly.` })
    } catch (e) {
      setMsg({ type: 'err', text: e.message })
    }
  }

  async function togglePaid(m) {
    await fetch('/.netlify/functions/admin-write', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...adminHeaders() },
      body: JSON.stringify({ action: 'set_paid', manager_id: m.id, paid: !m.paid }),
    })
    loadManagers()
  }

  function togglePlayer(p) {
    setSquad((cur) => {
      const exists = cur.find((x) => x.id === p.id)
      if (exists) return cur.filter((x) => x.id !== p.id)
      if (cur.length >= 11) return cur
      return [...cur, p]
    })
  }

  async function saveSquad() {
    if (!selectedManager) return
    setSaving(true)
    const res = await fetch('/.netlify/functions/admin-write', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...adminHeaders() },
      body: JSON.stringify({
        action: 'save_squad',
        manager_id: selectedManager,
        player_ids: squad.map((p) => p.id),
      }),
    })
    setSaving(false)
    setMsg(res.ok ? { type: 'ok', text: 'Squad saved' } : { type: 'err', text: 'Save failed' })
  }

  const filteredPlayers = players.filter((p) => p.name.toLowerCase().includes(search.toLowerCase()))
  const validation = rules ? validateSquad(squad, rules.budget_cap) : null

  return (
    <>
      <div className="section-label" style={{ marginTop: 0 }}>
        Managers
      </div>
      <div className="card">
        <form onSubmit={addManager} style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 140 }}>
            <label>Manager name</label>
            <input value={newName} onChange={(e) => setNewName(e.target.value)} />
          </div>
          <div style={{ flex: 1, minWidth: 140 }}>
            <label>Team name</label>
            <input value={newTeam} onChange={(e) => setNewTeam(e.target.value)} />
          </div>
          <button className="btn btn-gold">Add manager</button>
        </form>
      </div>

      <div className="squad-grid" style={{ marginBottom: 24 }}>
        {managers.map((m) => (
          <div
            key={m.id}
            className="player-row"
            style={{
              cursor: 'pointer',
              borderLeftColor: selectedManager === m.id ? 'var(--gold)' : undefined,
              gridTemplateColumns: '44px 1fr auto auto auto',
            }}
            onClick={() => setSelectedManager(m.id)}
          >
            <div className="pos-tag">{m.paid ? '✓' : '—'}</div>
            <div>
              <div className="player-name">{m.manager_name}</div>
              <div className="player-team">{m.team_name}</div>
            </div>
            <button
              className="btn btn-ghost"
              style={{ padding: '4px 10px', fontSize: 12 }}
              onClick={(e) => {
                e.stopPropagation()
                copyEditLink(m)
              }}
            >
              Copy edit link
            </button>
            <button
              className="btn btn-ghost"
              style={{ padding: '4px 10px', fontSize: 12 }}
              onClick={(e) => {
                e.stopPropagation()
                togglePaid(m)
              }}
            >
              {m.paid ? 'Mark unpaid' : 'Mark paid'}
            </button>
            <div />
          </div>
        ))}
        {managers.length === 0 && <p className="empty-state">No managers yet — add one above.</p>}
      </div>

      {msg && !selectedManager && <p className={`status-msg ${msg.type === 'ok' ? 'status-ok' : 'status-err'}`}>{msg.text}</p>}

      {selectedManager && rules && (
        <>
          <div className="section-label">
            Squad — {managers.find((m) => m.id === selectedManager)?.manager_name}
          </div>

          <div className="card">
            <p style={{ margin: '0 0 10px', fontFamily: 'var(--font-mono)', fontSize: 13 }}>
              {squad.length}/11 picks · £{squadCost(squad).toFixed(1)}m / £{rules.budget_cap}m
              {validation?.formation ? ` · ${validation.formation} (+GKP)` : ''}
            </p>
            {validation && !validation.valid && (
              <p className="status-msg status-err">{validation.errors.join(' · ')}</p>
            )}
            {validation && validation.valid && <p className="status-msg status-ok">✓ Valid squad</p>}

            <div className="squad-grid" style={{ marginBottom: 14 }}>
              {squad.map((p) => (
                <div key={p.id} className={`player-row ${p.position === 'GKP' ? 'gkp' : ''}`} onClick={() => togglePlayer(p)} style={{ cursor: 'pointer' }}>
                  <div className="pos-tag">{p.position}</div>
                  <div>
                    <div className="player-name">{p.name}</div>
                    <div className="player-team">{p.team}</div>
                  </div>
                  <div className="player-price">£{(p.price_locked ?? p.price).toFixed(1)}m</div>
                  <div className="player-pts">✕</div>
                </div>
              ))}
            </div>

            <button className="btn btn-gold" onClick={saveSquad} disabled={saving}>
              {saving ? 'Saving…' : 'Save squad'}
            </button>
            {msg && <p className={`status-msg ${msg.type === 'ok' ? 'status-ok' : 'status-err'}`}>{msg.text}</p>}
          </div>

          <label>Search players to add</label>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Type a player name…" />
          <div className="squad-grid" style={{ marginTop: 10, maxHeight: 400, overflowY: 'auto' }}>
            {filteredPlayers.slice(0, 60).map((p) => {
              const picked = squad.some((x) => x.id === p.id)
              return (
                <div
                  key={p.id}
                  className={`player-row ${p.position === 'GKP' ? 'gkp' : ''}`}
                  style={{ cursor: 'pointer', opacity: picked ? 0.4 : 1 }}
                  onClick={() => togglePlayer(p)}
                >
                  <div className="pos-tag">{p.position}</div>
                  <div>
                    <div className="player-name">{p.name}</div>
                    <div className="player-team">{p.team}</div>
                  </div>
                  <div className="player-price">£{(p.price_locked ?? p.price).toFixed(1)}m</div>
                  <div className="player-pts">{picked ? '✓' : '+'}</div>
                </div>
              )
            })}
          </div>
        </>
      )}
    </>
  )
}
