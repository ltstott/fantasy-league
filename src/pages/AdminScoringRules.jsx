import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { adminHeaders, getAdminPassword } from '../lib/adminAuth'

const FIELDS = [
  ['pts_gkp', 'Points per goal — GKP'],
  ['pts_def', 'Points per goal — DEF'],
  ['pts_mid', 'Points per goal — MID'],
  ['pts_fwd', 'Points per goal — FWD'],
  ['brace_bonus', 'Brace bonus (2 goals)'],
  ['hattrick_bonus', 'Hat-trick bonus (3+ goals)'],
  ['cs_gkp', 'Clean sheet bonus — GKP'],
  ['cs_def', 'Clean sheet bonus — DEF'],
  ['budget_cap', 'Budget cap (£m)'],
  ['gw_start', 'Season window start (GW)'],
  ['gw_end', 'Season window end (GW)'],
]

export default function AdminScoringRules() {
  if (!getAdminPassword()) return <Navigate to="/admin" replace />

  const [rules, setRules] = useState(null)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState(null)

  useEffect(() => {
    supabase.from('scoring_rules').select('*').eq('id', 1).single().then(({ data }) => setRules(data))
  }, [])

  async function save() {
    setSaving(true)
    const res = await fetch('/.netlify/functions/admin-write', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...adminHeaders() },
      body: JSON.stringify({ action: 'save_rules', rules }),
    })
    setSaving(false)
    setMsg(res.ok ? { type: 'ok', text: 'Saved. GW start/end changes apply to the league table immediately.' } : { type: 'err', text: 'Save failed' })
  }

  if (!rules) return <p className="empty-state">Loading…</p>

  return (
    <>
      <div className="section-label" style={{ marginTop: 0 }}>
        Scoring Rules
      </div>
      <div className="card" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
        {FIELDS.map(([key, label]) => (
          <div key={key}>
            <label>{label}</label>
            <input
              type="number"
              step="0.1"
              value={rules[key]}
              onChange={(e) => setRules({ ...rules, [key]: Number(e.target.value) })}
            />
          </div>
        ))}
      </div>
      <button className="btn btn-gold" onClick={save} disabled={saving}>
        {saving ? 'Saving…' : 'Save rules'}
      </button>
      {msg && <p className={`status-msg ${msg.type === 'ok' ? 'status-ok' : 'status-err'}`}>{msg.text}</p>}
      <p style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--chalk-dim)', marginTop: 20 }}>
        At Christmas: set gw_start to the first Boxing Day gameweek to start League 2. GW Archive keeps full
        history, so set gw_start back to 1 any time to see League 1's final table.
      </p>
    </>
  )
}
