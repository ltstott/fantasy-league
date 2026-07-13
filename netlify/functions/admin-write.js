import { createClient } from '@supabase/supabase-js'
import { checkAdminRateLimited, jsonResponse } from './utils/auth.js'

// Uses the service role key so it can bypass RLS — this file is never
// shipped to the browser, only called server-side from admin-gated pages.
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)

export const handler = async (event) => {
  if (event.httpMethod !== 'POST') return jsonResponse(405, { error: 'Method not allowed' })

  const auth = await checkAdminRateLimited(event)
  if (auth.locked) {
    return jsonResponse(429, { error: `Too many attempts. Try again in ${auth.minutesLeft} minute${auth.minutesLeft === 1 ? '' : 's'}.` })
  }
  if (!auth.ok) return jsonResponse(401, { error: 'Not authorized' })

  const body = JSON.parse(event.body || '{}')

  try {
    switch (body.action) {
      case 'add_manager': {
        const { error } = await supabase
          .from('managers')
          .insert({ manager_name: body.manager_name, team_name: body.team_name, paid: false })
        if (error) throw error
        return jsonResponse(200, { message: 'Manager added' })
      }

      case 'set_paid': {
        const { error } = await supabase.from('managers').update({ paid: body.paid }).eq('id', body.manager_id)
        if (error) throw error
        return jsonResponse(200, { message: 'Updated' })
      }

      case 'save_squad': {
        const { manager_id, player_ids } = body
        if (!Array.isArray(player_ids) || player_ids.length !== 11) {
          return jsonResponse(400, { error: 'Squad must have exactly 11 players' })
        }
        const { error: delErr } = await supabase.from('squads').delete().eq('manager_id', manager_id)
        if (delErr) throw delErr
        const rows = player_ids.map((player_id) => ({ manager_id, player_id }))
        const { error: insErr } = await supabase.from('squads').insert(rows)
        if (insErr) throw insErr
        return jsonResponse(200, { message: 'Squad saved' })
      }

      case 'set_entries_open': {
        const { error } = await supabase.from('app_settings').update({ entries_open: body.entries_open }).eq('id', 1)
        if (error) throw error
        return jsonResponse(200, { message: body.entries_open ? 'Team entry is open' : 'Team entry is closed' })
      }

      case 'set_deadline': {
        const { error } = await supabase.from('app_settings').update({ entries_deadline: body.entries_deadline }).eq('id', 1)
        if (error) throw error
        return jsonResponse(200, { message: body.entries_deadline ? 'Deadline set' : 'Deadline cleared' })
      }

      case 'get_edit_link': {
        const { data, error } = await supabase.from('manager_secrets').select('edit_token').eq('manager_id', body.manager_id).single()
        if (error) throw error
        return jsonResponse(200, { edit_token: data.edit_token })
      }

      case 'reset_league': {
        // Wipes managers + squads (squads cascade automatically via FK).
        // Players table (and locked prices) is left untouched — resyncing
        // 900+ players from the FPL API isn't something you want to redo.
        // GW Archive is only cleared if explicitly requested.
        if (body.confirm !== 'RESET') {
          return jsonResponse(400, { error: 'Confirmation phrase did not match' })
        }

        const { error: mgrErr } = await supabase.from('managers').delete().neq('id', '00000000-0000-0000-0000-000000000000')
        if (mgrErr) throw mgrErr

        if (body.clear_archive) {
          const { error: archErr } = await supabase.from('gw_archive').delete().neq('id', 0)
          if (archErr) throw archErr
        }

        const { error: settingsErr } = await supabase
          .from('app_settings')
          .update({ current_gw: null, entries_open: true, entries_deadline: null })
          .eq('id', 1)
        if (settingsErr) throw settingsErr

        return jsonResponse(200, {
          message: body.clear_archive
            ? 'League reset: all managers, squads and gameweek history cleared.'
            : 'League reset: all managers and squads cleared. Gameweek history was kept.',
        })
      }

      case 'save_rules': {
        const { rules } = body
        const { error } = await supabase.from('scoring_rules').update(rules).eq('id', 1)
        if (error) throw error
        return jsonResponse(200, { message: 'Rules saved' })
      }

      default:
        return jsonResponse(400, { error: 'Unknown action' })
    }
  } catch (e) {
    return jsonResponse(500, { error: e.message })
  }
}
