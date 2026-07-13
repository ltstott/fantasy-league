import { createClient } from '@supabase/supabase-js'
import { checkAdminRateLimited, jsonResponse } from './utils/auth.js'

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)

const FPL_BASE = 'https://fantasy.premierleague.com/api'
const POS_MAP = { 1: 'GKP', 2: 'DEF', 3: 'MID', 4: 'FWD' }

export const handler = async (event) => {
  if (event.httpMethod !== 'POST') return jsonResponse(405, { error: 'Method not allowed' })

  const auth = await checkAdminRateLimited(event)
  if (auth.locked) {
    return jsonResponse(429, { error: `Too many attempts. Try again in ${auth.minutesLeft} minute${auth.minutesLeft === 1 ? '' : 's'}.` })
  }
  if (!auth.ok) return jsonResponse(401, { error: 'Not authorized' })

  const body = JSON.parse(event.body || '{}')

  try {
    if (body.action === 'sync_players') return await syncPlayers()
    if (body.action === 'lock_prices') return await lockPrices()
    if (body.action === 'run_gameweek') return await runGameweek(body.gw)
    if (body.action === 'manual_save') return await manualSave(body.gw, body.entries)
    return jsonResponse(400, { error: 'Unknown action' })
  } catch (e) {
    return jsonResponse(500, { error: e.message })
  }
}

async function fplFetch(path) {
  const res = await fetch(`${FPL_BASE}${path}`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (fantasy-league admin tool)' },
  })
  if (!res.ok) throw new Error(`FPL API request failed (${res.status}) for ${path}`)
  return res.json()
}

async function syncPlayers() {
  const data = await fplFetch('/bootstrap-static/')
  const teamMap = Object.fromEntries(data.teams.map((t) => [t.id, t.short_name]))

  const rows = data.elements.map((el) => ({
    id: el.id,
    name: `${el.first_name} ${el.second_name}`.trim(),
    team: teamMap[el.team] || '???',
    position: POS_MAP[el.element_type] || 'MID',
    price: el.now_cost / 10,
    minutes: el.minutes,
    goals_season: el.goals_scored,
    clean_sheets_season: el.clean_sheets,
    updated_at: new Date().toISOString(),
  }))

  // Upsert in batches to stay well under request size limits.
  const chunkSize = 200
  for (let i = 0; i < rows.length; i += chunkSize) {
    const { error } = await supabase.from('players').upsert(rows.slice(i, i + chunkSize), { onConflict: 'id' })
    if (error) throw error
  }

  return jsonResponse(200, { message: `Synced ${rows.length} players from the FPL API.` })
}

async function lockPrices() {
  const { data: players, error } = await supabase.from('players').select('id, price').is('price_locked', null)
  if (error) throw error
  if (!players || players.length === 0) {
    return jsonResponse(200, { message: 'All players already have a locked price. Nothing to do.' })
  }

  const chunkSize = 200
  for (let i = 0; i < players.length; i += chunkSize) {
    const chunk = players.slice(i, i + chunkSize).map((p) => ({ id: p.id, price_locked: p.price }))
    const { error: upErr } = await supabase.from('players').upsert(chunk, { onConflict: 'id' })
    if (upErr) throw upErr
  }

  return jsonResponse(200, { message: `Locked prices for ${players.length} players.` })
}

function scorePlayer(position, goals, minutes, cleanSheet, rules) {
  const rate = { GKP: rules.pts_gkp, DEF: rules.pts_def, MID: rules.pts_mid, FWD: rules.pts_fwd }[position] || 0
  let pts = goals * rate
  if (goals >= 3) pts += rules.hattrick_bonus
  else if (goals === 2) pts += rules.brace_bonus
  if (minutes > 1 && cleanSheet && (position === 'GKP' || position === 'DEF')) {
    pts += position === 'GKP' ? rules.cs_gkp : rules.cs_def
  }
  return pts
}

async function runGameweek(gw) {
  if (!gw || gw < 1 || gw > 38) return jsonResponse(400, { error: 'Invalid gameweek number' })

  const { data: existing, error: existErr } = await supabase.from('gw_archive').select('gw').eq('gw', gw).limit(1)
  if (existErr) throw existErr
  if (existing && existing.length > 0) {
    return jsonResponse(200, { message: `GW ${gw} is already archived. Delete those rows first to re-run it.` })
  }

  const { data: rules, error: rulesErr } = await supabase.from('scoring_rules').select('*').eq('id', 1).single()
  if (rulesErr) throw rulesErr

  const { data: players, error: playersErr } = await supabase.from('players').select('id, name, team, position')
  if (playersErr) throw playersErr
  const playerMap = Object.fromEntries(players.map((p) => [p.id, p]))

  const live = await fplFetch(`/event/${gw}/live/`)

  const rows = []
  for (const el of live.elements) {
    const meta = playerMap[el.id]
    if (!meta) continue // player not in our synced table
    const stats = el.stats || {}
    const minutes = stats.minutes || 0
    const goals = stats.goals_scored || 0
    const cleanSheet = (stats.clean_sheets || 0) > 0
    if (minutes === 0 && goals === 0) continue // skip players who didn't play, keeps archive lean

    const points = scorePlayer(meta.position, goals, minutes, cleanSheet, rules)
    rows.push({
      gw,
      player_id: el.id,
      name: meta.name,
      team: meta.team,
      position: meta.position,
      minutes,
      goals,
      clean_sheet: cleanSheet,
      points,
      archived_at: new Date().toISOString(),
    })
  }

  if (rows.length === 0) {
    return jsonResponse(200, { message: `No player data returned for GW ${gw} yet — try again once it kicks off.` })
  }

  const { error: insErr } = await supabase.from('gw_archive').insert(rows)
  if (insErr) throw insErr

  const { error: settingsErr } = await supabase.from('app_settings').upsert({ id: 1, current_gw: gw })
  if (settingsErr) throw settingsErr

  return jsonResponse(200, { message: `Archived GW ${gw}: ${rows.length} player rows scored.` })
}

// Backup path for when the FPL API is down, blocked, or just wrong for a
// player. Unlike runGameweek, this OVERWRITES existing rows (upsert on
// gw+player_id) so it doubles as a correction tool, not just a fallback.
async function manualSave(gw, entries) {
  if (!gw || gw < 1 || gw > 38) return jsonResponse(400, { error: 'Invalid gameweek number' })
  if (!Array.isArray(entries) || entries.length === 0) {
    return jsonResponse(400, { error: 'No player rows to save' })
  }

  const { data: rules, error: rulesErr } = await supabase.from('scoring_rules').select('*').eq('id', 1).single()
  if (rulesErr) throw rulesErr

  const ids = entries.map((e) => e.player_id)
  const { data: players, error: playersErr } = await supabase.from('players').select('id, name, team, position').in('id', ids)
  if (playersErr) throw playersErr
  const playerMap = Object.fromEntries(players.map((p) => [p.id, p]))

  const rows = []
  for (const e of entries) {
    const meta = playerMap[e.player_id]
    if (!meta) continue
    const minutes = Number(e.minutes) || 0
    const goals = Number(e.goals) || 0
    const cleanSheet = !!e.clean_sheet
    const points = scorePlayer(meta.position, goals, minutes, cleanSheet, rules)
    rows.push({
      gw,
      player_id: e.player_id,
      name: meta.name,
      team: meta.team,
      position: meta.position,
      minutes,
      goals,
      clean_sheet: cleanSheet,
      points,
      archived_at: new Date().toISOString(),
    })
  }

  if (rows.length === 0) return jsonResponse(400, { error: 'No matching players to save' })

  const { error: upErr } = await supabase.from('gw_archive').upsert(rows, { onConflict: 'gw,player_id' })
  if (upErr) throw upErr

  const { data: settings } = await supabase.from('app_settings').select('current_gw').eq('id', 1).single()
  if (!settings?.current_gw || gw > settings.current_gw) {
    await supabase.from('app_settings').upsert({ id: 1, current_gw: gw })
  }

  return jsonResponse(200, { message: `Saved ${rows.length} manual score${rows.length === 1 ? '' : 's'} for GW ${gw}.` })
}
