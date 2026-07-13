import { supabase } from './supabase'

const POS_ORDER = { GKP: 0, DEF: 1, MID: 2, FWD: 3 }

function csvEscape(value) {
  const s = value === null || value === undefined ? '' : String(value)
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`
  return s
}

function toCsv(rows) {
  return rows.map((row) => row.map(csvEscape).join(',')).join('\r\n')
}

export function downloadCsv(filename, csvString) {
  const blob = new Blob(['\ufeff' + csvString], { type: 'text/csv;charset=utf-8;' }) // BOM so Excel opens accents correctly
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

// Builds one row per (manager, player-in-squad) with a column for every
// gameweek that's been archived so far, plus a season total. This is the
// full backup — meant to be downloaded before a league reset wipes
// managers/squads.
export async function buildBackupCsv() {
  const [{ data: managers, error: mErr }, { data: squads, error: sErr }, { data: players, error: pErr }, { data: archive, error: aErr }] =
    await Promise.all([
      supabase.from('managers').select('*').order('manager_name'),
      supabase.from('squads').select('*'),
      supabase.from('players').select('*'),
      supabase.from('gw_archive').select('player_id, gw, points'),
    ])
  if (mErr) throw mErr
  if (sErr) throw sErr
  if (pErr) throw pErr
  if (aErr) throw aErr

  const playerMap = Object.fromEntries((players || []).map((p) => [p.id, p]))
  const gwList = [...new Set((archive || []).map((r) => r.gw))].sort((a, b) => a - b)

  // player_id -> { gw -> points }
  const pointsByPlayer = {}
  for (const r of archive || []) {
    if (!pointsByPlayer[r.player_id]) pointsByPlayer[r.player_id] = {}
    pointsByPlayer[r.player_id][r.gw] = r.points
  }

  const header = [
    'Manager',
    'Team Name',
    'Paid',
    'Player',
    'Team',
    'Position',
    'Price (Locked)',
    ...gwList.map((gw) => `GW${gw}`),
    'Season Total (all archived GWs)',
  ]

  const rows = [header]

  for (const m of managers || []) {
    const squadPlayerIds = (squads || []).filter((s) => s.manager_id === m.id).map((s) => s.player_id)
    const squadPlayers = squadPlayerIds
      .map((id) => playerMap[id])
      .filter(Boolean)
      .sort((a, b) => (POS_ORDER[a.position] ?? 9) - (POS_ORDER[b.position] ?? 9))

    if (squadPlayers.length === 0) {
      rows.push([m.manager_name, m.team_name, m.paid ? 'Yes' : 'No', '(no squad entered)', '', '', '', ...gwList.map(() => ''), ''])
      continue
    }

    for (const p of squadPlayers) {
      const pts = pointsByPlayer[p.id] || {}
      const gwCells = gwList.map((gw) => (pts[gw] !== undefined ? pts[gw] : ''))
      const total = Object.values(pts).reduce((s, v) => s + (v || 0), 0)
      rows.push([
        m.manager_name,
        m.team_name,
        m.paid ? 'Yes' : 'No',
        p.name,
        p.team,
        p.position,
        p.price_locked ?? p.price,
        ...gwCells,
        total,
      ])
    }
  }

  return toCsv(rows)
}

export async function downloadBackupCsv() {
  const csv = await buildBackupCsv()
  const stamp = new Date().toISOString().slice(0, 10)
  downloadCsv(`fantasy-league-backup-${stamp}.csv`, csv)
}
