import { createClient } from '@supabase/supabase-js'
import { jsonResponse } from './utils/auth.js'
import { validateSquad } from '../../src/lib/scoring.js'

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)

// Deliberately NOT admin-gated — this is the public "enter your team"
// endpoint. Editing an existing entry requires the edit_token that was
// handed back when it was created, so only the browser that created an
// entry (or someone who copies its token) can change it.

export const handler = async (event) => {
  if (event.httpMethod !== 'POST') return jsonResponse(405, { error: 'Method not allowed' })

  const body = JSON.parse(event.body || '{}')
  const { manager_id, edit_token, manager_name, team_name, player_ids, hp_check } = body

  // Honeypot: a hidden field real users never see or fill. Bots that
  // auto-fill every input on a form will populate it, so anything non-empty
  // here is treated as spam and silently accepted (no error, so the bot
  // doesn't learn to adapt) without writing anything.
  if (hp_check) {
    return jsonResponse(200, { message: 'Team entered — good luck!', manager_id: null, edit_token: null })
  }

  if (!manager_name?.trim() || !team_name?.trim()) {
    return jsonResponse(400, { error: 'Manager name and team name are required' })
  }
  if (!Array.isArray(player_ids) || player_ids.length !== 11) {
    return jsonResponse(400, { error: 'Squad must have exactly 11 players' })
  }

  try {
    const { data: settings, error: settingsErr } = await supabase
      .from('app_settings')
      .select('entries_open, entries_deadline')
      .eq('id', 1)
      .single()
    if (settingsErr) throw settingsErr
    if (settings.entries_open === false) {
      return jsonResponse(403, { error: 'Team entry is closed — the season has started. Ask the league admin if you need a change.' })
    }
    if (settings.entries_deadline && new Date() > new Date(settings.entries_deadline)) {
      return jsonResponse(403, { error: 'The entry deadline has passed. Ask the league admin if you need a change.' })
    }

    // Re-validate the squad server-side (budget, formation, duplicates) —
    // never trust the client's own validation for a public write.
    const { data: players, error: playersErr } = await supabase.from('players').select('*').in('id', player_ids)
    if (playersErr) throw playersErr
    if (players.length !== player_ids.length) {
      return jsonResponse(400, { error: 'One or more selected players could not be found' })
    }

    const { data: rules, error: rulesErr } = await supabase.from('scoring_rules').select('budget_cap').eq('id', 1).single()
    if (rulesErr) throw rulesErr

    const check = validateSquad(players, rules.budget_cap)
    if (!check.valid) {
      return jsonResponse(400, { error: check.errors.join(' · ') })
    }

    let resolvedManagerId = manager_id

    if (manager_id) {
      // Editing an existing entry — the token must match.
      const { data: secret, error: findErr } = await supabase
        .from('manager_secrets')
        .select('edit_token')
        .eq('manager_id', manager_id)
        .single()
      if (findErr || !secret) return jsonResponse(404, { error: 'Entry not found' })
      if (secret.edit_token !== edit_token) return jsonResponse(403, { error: 'Not authorized to edit this entry' })

      const { error: updErr } = await supabase
        .from('managers')
        .update({ manager_name: manager_name.trim(), team_name: team_name.trim() })
        .eq('id', manager_id)
      if (updErr) throw updErr
    } else {
      // New entry — manager_secrets row is created automatically by a
      // database trigger on insert (see supabase/schema.sql).
      const { data: created, error: insErr } = await supabase
        .from('managers')
        .insert({ manager_name: manager_name.trim(), team_name: team_name.trim(), paid: false })
        .select('id')
        .single()
      if (insErr) throw insErr
      resolvedManagerId = created.id
    }

    const { error: delErr } = await supabase.from('squads').delete().eq('manager_id', resolvedManagerId)
    if (delErr) throw delErr
    const rows = player_ids.map((player_id) => ({ manager_id: resolvedManagerId, player_id }))
    const { error: sqErr } = await supabase.from('squads').insert(rows)
    if (sqErr) throw sqErr

    // Return the token so the client can save it for future edits.
    const { data: secretOut, error: secretErr } = await supabase
      .from('manager_secrets')
      .select('edit_token')
      .eq('manager_id', resolvedManagerId)
      .single()
    if (secretErr) throw secretErr

    return jsonResponse(200, {
      message: manager_id ? 'Team updated' : 'Team entered — good luck!',
      manager_id: resolvedManagerId,
      edit_token: secretOut.edit_token,
    })
  } catch (e) {
    return jsonResponse(500, { error: e.message })
  }
}
