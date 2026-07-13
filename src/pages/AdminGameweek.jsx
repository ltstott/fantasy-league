import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { adminHeaders, getAdminPassword } from '../lib/adminAuth'
import { downloadBackupCsv } from '../lib/csvExport'

export default function AdminGameweek() {
  if (!getAdminPassword()) return <Navigate to="/admin" replace />

  const [gw, setGw] = useState(1)
  const [busy, setBusy] = useState(null) // 'sync' | 'lock' | 'run' | null
  const [log, setLog] = useState([])
  const [archived, setArchived] = useState([])
  const [entriesOpen, setEntriesOpen] = useState(null)
  const [deadline, setDeadline] = useState('')
  const [deadlineSaving, setDeadlineSaving] = useState(false)
  const [backingUp, setBackingUp] = useState(false)
  const [clearArchive, setClearArchive] = useState(false)
  const [resetConfirm, setResetConfirm] = useState('')
  const [resetting, setResetting] = useState(false)

  useEffect(() => {
    supabase.from('app_settings').select('current_gw, entries_open, entries_deadline').eq('id', 1).single().then(({ data }) => {
      if (data?.current_gw) setGw(data.current_gw)
      setEntriesOpen(data?.entries_open !== false)
      if (data?.entries_deadline) {
        // Convert to the local value a <input type="datetime-local"> expects.
        const d = new Date(data.entries_deadline)
        const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
        setDeadline(local)
      }
    })
    loadArchived()
  }, [])

  async function saveDeadline(overrideValue) {
    setDeadlineSaving(true)
    const value = overrideValue !== undefined ? overrideValue : deadline
    const iso = value ? new Date(value).toISOString() : null
    const res = await fetch('/.netlify/functions/admin-write', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...adminHeaders() },
      body: JSON.stringify({ action: 'set_deadline', entries_deadline: iso }),
    })
    setDeadlineSaving(false)
    addLog(res.ok ? (iso ? `Deadline set for ${new Date(iso).toLocaleString()}` : 'Deadline cleared') : 'Could not save deadline', res.ok ? 'ok' : 'err')
  }

  async function toggleEntries() {
    const next = !entriesOpen
    setBusy('entries')
    const res = await fetch('/.netlify/functions/admin-write', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...adminHeaders() },
      body: JSON.stringify({ action: 'set_entries_open', entries_open: next }),
    })
    setBusy(null)
    if (res.ok) {
      setEntriesOpen(next)
      addLog(next ? 'Team entry is now open' : 'Team entry is now closed', 'ok')
    } else {
      addLog('Could not update entry status', 'err')
    }
  }

  async function loadArchived() {
    const { data } = await supabase.from('gw_archive').select('gw').order('gw')
    setArchived([...new Set((data || []).map((r) => r.gw))])
  }

  function addLog(text, type = 'info') {
    setLog((l) => [{ text, type, at: new Date().toLocaleTimeString() }, ...l])
  }

  async function doBackup() {
    setBackingUp(true)
    try {
      await downloadBackupCsv()
      addLog('Backup CSV downloaded', 'ok')
    } catch (e) {
      addLog(`Backup failed: ${e.message}`, 'err')
    } finally {
      setBackingUp(false)
    }
  }

  async function doReset() {
    if (resetConfirm !== 'RESET') return
    setResetting(true)
    try {
      const res = await fetch('/.netlify/functions/admin-write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...adminHeaders() },
        body: JSON.stringify({ action: 'reset_league', confirm: resetConfirm, clear_archive: clearArchive }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Reset failed')
      addLog(data.message, 'ok')
      setResetConfirm('')
      setGw(1)
      setEntriesOpen(true)
      setDeadline('')
      loadArchived()
    } catch (e) {
      addLog(e.message, 'err')
    } finally {
      setResetting(false)
    }
  }
  async function call(action, body = {}) {
    setBusy(action)
    try {
      const res = await fetch('/.netlify/functions/run-gameweek', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...adminHeaders() },
        body: JSON.stringify({ action, ...body }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Request failed')
      addLog(data.message || 'Done', 'ok')
      loadArchived()
    } catch (e) {
      addLog(e.message, 'err')
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <div className="section-label" style={{ marginTop: 0 }}>
        Season setup
      </div>
      <div className="card">
        <p style={{ fontFamily: 'var(--font-mono)', fontSize: 13, color: 'var(--chalk-dim)', marginTop: 0 }}>
          Run once before GW1: sync the player list from the FPL API, then lock prices so budgets stay fixed
          all season.
        </p>
        <div style={{ display: 'flex', gap: 10 }}>
          <button className="btn btn-ghost" onClick={() => call('sync_players')} disabled={!!busy}>
            {busy === 'sync_players' ? 'Syncing…' : 'Sync players from FPL'}
          </button>
          <button className="btn btn-ghost" onClick={() => call('lock_prices')} disabled={!!busy}>
            {busy === 'lock_prices' ? 'Locking…' : 'Lock prices'}
          </button>
        </div>
      </div>

      <div className="card">
        <p style={{ fontFamily: 'var(--font-mono)', fontSize: 13, color: 'var(--chalk-dim)', marginTop: 0 }}>
          Share the <strong>Enter Team</strong> tab link with your league so people can submit their own squad.
          Close entries once the season starts so no one can change picks mid-season.
        </p>
        <p style={{ margin: '0 0 12px' }}>
          Team entry is currently:{' '}
          <strong style={{ color: entriesOpen ? 'var(--pitch-line)' : 'var(--red-card)' }}>
            {entriesOpen === null ? '…' : entriesOpen ? 'OPEN' : 'CLOSED'}
          </strong>
        </p>
        <button className="btn btn-ghost" onClick={toggleEntries} disabled={busy === 'entries' || entriesOpen === null}>
          {busy === 'entries' ? 'Updating…' : entriesOpen ? 'Close team entry' : 'Reopen team entry'}
        </button>

        <div style={{ marginTop: 18 }}>
          <label htmlFor="deadline">Entry deadline (optional)</label>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <input
              id="deadline"
              type="datetime-local"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              style={{ maxWidth: 220 }}
            />
            <button className="btn btn-gold" onClick={saveDeadline} disabled={deadlineSaving}>
              {deadlineSaving ? 'Saving…' : 'Save deadline'}
            </button>
            {deadline && (
              <button
                className="btn btn-ghost"
                onClick={() => {
                  setDeadline('')
                  saveDeadline('')
                }}
                disabled={deadlineSaving}
              >
                Clear
              </button>
            )}
          </div>
          <p style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--chalk-dim)', marginTop: 8 }}>
            Shows a live countdown on the Enter Team tab. Once it passes, submissions are rejected
            server-side automatically — separate from, and in addition to, the open/closed toggle above.
          </p>
        </div>
      </div>

      <div className="section-label">Run gameweek</div>
      <div className="card">
        <label htmlFor="gw">Gameweek number</label>
        <input
          id="gw"
          type="number"
          min="1"
          max="38"
          value={gw}
          onChange={(e) => setGw(Number(e.target.value))}
          style={{ maxWidth: 120, marginBottom: 14 }}
        />
        <br />
        <button className="btn btn-gold" onClick={() => call('run_gameweek', { gw })} disabled={!!busy}>
          {busy === 'run_gameweek' ? 'Running…' : `Run Gameweek ${gw}`}
        </button>
        <p style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--chalk-dim)', marginTop: 12 }}>
          Pulls GW{gw} stats from the FPL API, scores every player using the current Scoring Rules, and
          archives the result. Skips automatically if GW{gw} is already archived.
        </p>
        {archived.length > 0 && (
          <p style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--pitch-line)' }}>
            Already archived: GW {archived.join(', ')}
          </p>
        )}
      </div>

      {log.length > 0 && (
        <div className="card">
          {log.map((l, i) => (
            <p key={i} className={`status-msg ${l.type === 'ok' ? 'status-ok' : l.type === 'err' ? 'status-err' : ''}`}>
              [{l.at}] {l.text}
            </p>
          ))}
        </div>
      )}

      <div className="section-label">Backup</div>
      <div className="card">
        <p style={{ fontFamily: 'var(--font-mono)', fontSize: 13, color: 'var(--chalk-dim)', marginTop: 0 }}>
          Every manager's squad, position, locked price, and points for every archived gameweek, in one CSV.
          Download this before resetting the league.
        </p>
        <button className="btn btn-gold" onClick={doBackup} disabled={backingUp}>
          {backingUp ? 'Preparing…' : 'Download full backup (CSV)'}
        </button>
      </div>

      <div className="section-label">Danger zone</div>
      <div className="card" style={{ borderColor: 'var(--red-card)' }}>
        <p style={{ fontFamily: 'var(--font-mono)', fontSize: 13, color: 'var(--chalk-dim)', marginTop: 0 }}>
          For the Christmas changeover — permanently deletes every manager and squad so League 2 starts from a
          clean sheet. The player database and locked prices are kept. Download a backup first; this can't be
          undone.
        </p>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14, cursor: 'pointer' }}>
          <input
            type="checkbox"
            style={{ width: 'auto' }}
            checked={clearArchive}
            onChange={(e) => setClearArchive(e.target.checked)}
          />
          <span style={{ fontFamily: 'var(--font-body)', fontSize: 13 }}>
            Also clear gameweek scoring history (GW Archive). Leave unchecked to keep it just in case.
          </span>
        </label>

        <label htmlFor="resetConfirm">Type RESET to confirm</label>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <input
            id="resetConfirm"
            value={resetConfirm}
            onChange={(e) => setResetConfirm(e.target.value)}
            style={{ maxWidth: 160 }}
          />
          <button
            className="btn"
            style={{ background: 'var(--red-card)', color: 'var(--chalk)' }}
            onClick={doReset}
            disabled={resetConfirm !== 'RESET' || resetting}
          >
            {resetting ? 'Resetting…' : 'Reset league'}
          </button>
        </div>
      </div>
    </>
  )
}
