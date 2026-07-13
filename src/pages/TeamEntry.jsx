import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { validateSquad, squadCost } from '../lib/scoring'
import { getMyEntry, setMyEntry, clearMyEntry } from '../lib/myEntry'
import Countdown from '../components/Countdown.jsx'

const FORMATIONS = ['3-4-3', '3-5-2', '4-3-3', '4-4-2', '4-5-1', '5-3-2', '5-4-1']
const POS_LABEL = { GKP: 'Goalkeeper', DEF: 'Defenders', MID: 'Midfielders', FWD: 'Forwards' }

function parseFormation(f) {
  const [def, mid, fwd] = f.split('-').map(Number)
  return { def, mid, fwd }
}

function emptySlots(formation) {
  const { def, mid, fwd } = parseFormation(formation)
  return { GKP: [null], DEF: Array(def).fill(null), MID: Array(mid).fill(null), FWD: Array(fwd).fill(null) }
}

export default function TeamEntry() {
  const navigate = useNavigate()
  const [entriesOpen, setEntriesOpen] = useState(null)
  const [deadline, setDeadline] = useState(null)
  const [expired, setExpired] = useState(false)
  const [players, setPlayers] = useState([])
  const [rules, setRules] = useState(null)
  const [managerName, setManagerName] = useState('')
  const [teamName, setTeamName] = useState('')
  const [formation, setFormation] = useState('')
  const [formationOptions, setFormationOptions] = useState(FORMATIONS)
  const [slots, setSlots] = useState(null)
  const [mine, setMine] = useState(getMyEntry())
  const [hpCheck, setHpCheck] = useState('') // honeypot — real users never see this field
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState(null)

  useEffect(() => {
    init()
  }, [])

  async function init() {
    const params = new URLSearchParams(window.location.search)
    const urlManagerId = params.get('manager_id')
    const urlToken = params.get('token')
    if (urlManagerId && urlToken) {
      setMyEntry(urlManagerId, urlToken)
      setMine({ managerId: urlManagerId, editToken: urlToken })
      window.history.replaceState({}, '', '/join')
    }

    const { data: settings } = await supabase.from('app_settings').select('entries_open, entries_deadline').eq('id', 1).single()
    setEntriesOpen(settings?.entries_open !== false)
    setDeadline(settings?.entries_deadline || null)
    if (settings?.entries_deadline && new Date() > new Date(settings.entries_deadline)) setExpired(true)

    const { data: ps } = await supabase.from('players').select('*').order('name')
    setPlayers(ps || [])

    const { data: r } = await supabase.from('scoring_rules').select('*').eq('id', 1).single()
    setRules(r)

    const existing = urlManagerId && urlToken ? { managerId: urlManagerId, editToken: urlToken } : getMyEntry()
    if (existing?.managerId) {
      const { data: mgr } = await supabase.from('managers').select('*').eq('id', existing.managerId).single()
      if (mgr) {
        setManagerName(mgr.manager_name)
        setTeamName(mgr.team_name)
        const { data: sq } = await supabase.from('squads').select('player_id').eq('manager_id', mgr.id)
        const ids = new Set((sq || []).map((s) => s.player_id))
        const squadPlayers = (ps || []).filter((p) => ids.has(p.id))

        if (squadPlayers.length > 0) {
          const counts = { DEF: 0, MID: 0, FWD: 0 }
          for (const p of squadPlayers) if (counts[p.position] !== undefined) counts[p.position]++
          const detected = `${counts.DEF}-${counts.MID}-${counts.FWD}`
          const opts = FORMATIONS.includes(detected) ? FORMATIONS : [detected, ...FORMATIONS]
          setFormationOptions(opts)
          setFormation(detected)

          const built = emptySlots(detected)
          for (const posKey of ['GKP', 'DEF', 'MID', 'FWD']) {
            const picks = squadPlayers.filter((p) => p.position === posKey)
            picks.forEach((p, i) => {
              if (built[posKey][i] !== undefined) built[posKey][i] = p.id
            })
          }
          setSlots(built)
        }
      } else {
        clearMyEntry()
        setMine(null)
      }
    }
  }

  function chooseFormation(f) {
    setFormation(f)
    setSlots(emptySlots(f))
  }

  function setSlot(posKey, index, playerId) {
    setSlots((s) => {
      const next = { ...s, [posKey]: [...s[posKey]] }
      next[posKey][index] = playerId || null
      return next
    })
  }

  const pickedIds = useMemo(() => {
    if (!slots) return new Set()
    return new Set(Object.values(slots).flat().filter(Boolean))
  }, [slots])

  const squad = useMemo(() => {
    if (!slots) return []
    const ids = Object.values(slots).flat().filter(Boolean)
    return ids.map((id) => players.find((p) => p.id === id)).filter(Boolean)
  }, [slots, players])

  const totalSlots = slots ? Object.values(slots).flat().length : 0
  const filledSlots = squad.length
  const validation = rules ? validateSquad(squad, rules.budget_cap) : null

  async function submit(e) {
    e.preventDefault()
    setMsg(null)
    setSaving(true)
    try {
      const res = await fetch('/.netlify/functions/team-entry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          manager_id: mine?.managerId,
          edit_token: mine?.editToken,
          manager_name: managerName,
          team_name: teamName,
          player_ids: squad.map((p) => p.id),
          hp_check: hpCheck,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Submission failed')
      setMyEntry(data.manager_id, data.edit_token)
      setMine({ managerId: data.manager_id, editToken: data.edit_token })
      setMsg({ type: 'ok', text: data.message })
    } catch (err) {
      setMsg({ type: 'err', text: err.message })
    } finally {
      setSaving(false)
    }
  }

  if (entriesOpen === false || expired) {
    return (
      <div className="card" style={{ marginTop: 24 }}>
        <p className="status-msg status-err" style={{ margin: 0 }}>
          {expired
            ? 'The entry deadline has passed — teams are locked in.'
            : "Team entry is closed — the season's underway."}{' '}
          Get in touch with the league admin if you need a change.
        </p>
        <button className="btn btn-ghost" style={{ marginTop: 14 }} onClick={() => navigate('/')}>
          Back to league
        </button>
      </div>
    )
  }

  if (entriesOpen === null || !rules) return <p className="empty-state">Loading…</p>

  return (
    <>
      <div className="section-label" style={{ marginTop: 0 }}>
        {mine ? 'Edit your team' : 'Enter your team'}
      </div>

      {deadline && <Countdown deadline={deadline} onExpire={() => setExpired(true)} />}

      <div className="card">
        <input
          type="text"
          name="hp_check"
          value={hpCheck}
          onChange={(e) => setHpCheck(e.target.value)}
          tabIndex="-1"
          autoComplete="off"
          aria-hidden="true"
          style={{ position: 'absolute', left: '-9999px', width: 1, height: 1, opacity: 0 }}
        />
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 4 }}>
          <div style={{ flex: 1, minWidth: 140 }}>
            <label>Manager name</label>
            <input value={managerName} onChange={(e) => setManagerName(e.target.value)} />
          </div>
          <div style={{ flex: 1, minWidth: 140 }}>
            <label>Team name</label>
            <input value={teamName} onChange={(e) => setTeamName(e.target.value)} />
          </div>
        </div>
        {mine && (
          <p style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--chalk-dim)' }}>
            This browser is remembered as your entry — come back any time before the deadline to change your
            squad.
          </p>
        )}
      </div>

      <div className="section-label">1. Choose your formation</div>
      <div className="card">
        <div className="formation-picker">
          {formationOptions.map((f) => (
            <button
              key={f}
              type="button"
              className={`formation-btn ${formation === f ? 'active' : ''}`}
              onClick={() => chooseFormation(f)}
            >
              {f}
            </button>
          ))}
        </div>
        <p style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--chalk-dim)', marginTop: 12, marginBottom: 0 }}>
          Defenders–Midfielders–Forwards, plus 1 goalkeeper. Changing formation clears your current picks.
        </p>
      </div>

      {formation && slots && (
        <>
          <div className="section-label">2. Pick your 11</div>

          <div className="card">
            <p style={{ margin: '0 0 10px', fontFamily: 'var(--font-mono)', fontSize: 13 }}>
              {filledSlots}/{totalSlots} picks · £{squadCost(squad).toFixed(1)}m / £{rules.budget_cap}m
            </p>
            {filledSlots === totalSlots && validation && !validation.valid && (
              <p className="status-msg status-err">{validation.errors.join(' · ')}</p>
            )}
            {filledSlots === totalSlots && validation?.valid && <p className="status-msg status-ok">✓ Valid squad</p>}

            {['GKP', 'DEF', 'MID', 'FWD'].map((posKey) => (
              <div key={posKey} style={{ marginBottom: 14 }}>
                <label style={{ marginBottom: 8 }}>{POS_LABEL[posKey]}</label>
                {slots[posKey].map((selectedId, idx) => {
                  const options = players.filter(
                    (p) => p.position === posKey && (p.id === selectedId || !pickedIds.has(p.id))
                  )
                  const selectedPlayer = players.find((p) => p.id === selectedId)
                  return (
                    <div key={idx} className={`slot-row ${posKey === 'GKP' ? 'gkp' : ''} ${!selectedId ? 'empty' : ''}`}>
                      <div className="pos-tag">{posKey}</div>
                      <select value={selectedId || ''} onChange={(e) => setSlot(posKey, idx, e.target.value ? Number(e.target.value) : null)}>
                        <option value="">— Select {posKey} —</option>
                        {options.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.team}) — £{(p.price_locked ?? p.price).toFixed(1)}m
                          </option>
                        ))}
                      </select>
                      <div className="slot-price">
                        {selectedPlayer ? `£${(selectedPlayer.price_locked ?? selectedPlayer.price).toFixed(1)}m` : ''}
                      </div>
                    </div>
                  )
                })}
              </div>
            ))}

            <button
              className="btn btn-gold"
              onClick={submit}
              disabled={saving || !managerName.trim() || !teamName.trim() || filledSlots !== totalSlots || !validation?.valid}
            >
              {saving ? 'Submitting…' : mine ? 'Update my team' : 'Submit my team'}
            </button>
            {msg && <p className={`status-msg ${msg.type === 'ok' ? 'status-ok' : 'status-err'}`}>{msg.text}</p>}
          </div>
        </>
      )}

      {players.length === 0 && (
        <p className="empty-state">No players loaded yet — ask the admin to sync players from the FPL API.</p>
      )}
    </>
  )
}
