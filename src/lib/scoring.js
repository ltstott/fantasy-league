// Mirrors the "Scoring Rules" sheet. Defaults only — the live values used
// for actual gameweek scoring always come from the scoring_rules table
// (edited on the Admin > Scoring Rules screen).
export const DEFAULT_SCORING_RULES = {
  pts_gkp: 10,
  pts_def: 7,
  pts_mid: 5,
  pts_fwd: 3,
  brace_bonus: 5,
  hattrick_bonus: 10,
  cs_gkp: 5,
  cs_def: 2,
  budget_cap: 75,
  gw_start: 1,
  gw_end: 38,
}

export const REQUIRED_SQUAD = { GKP: 1, DEF: 3, MID: 5, FWD: 2 } // 11 total, matches Team Entry sheet's default formation checks

export function squadCost(players) {
  return players.reduce((sum, p) => sum + (p.price_locked ?? p.price ?? 0), 0)
}

export function formationString(players) {
  const counts = { DEF: 0, MID: 0, FWD: 0 }
  for (const p of players) {
    if (counts[p.position] !== undefined) counts[p.position]++
  }
  return `${counts.DEF}-${counts.MID}-${counts.FWD}`
}

export function validateSquad(players, budgetCap) {
  const errors = []
  if (players.length !== 11) errors.push(`Squad has ${players.length}/11 picks`)

  const counts = { GKP: 0, DEF: 0, MID: 0, FWD: 0 }
  for (const p of players) counts[p.position] = (counts[p.position] || 0) + 1
  if (counts.GKP !== 1) errors.push(`Needs exactly 1 GKP (has ${counts.GKP})`)
  if (counts.DEF < 3) errors.push(`Needs at least 3 DEF (has ${counts.DEF})`)
  if (counts.FWD < 1) errors.push(`Needs at least 1 FWD (has ${counts.FWD})`)

  const ids = players.map((p) => p.id)
  if (new Set(ids).size !== ids.length) errors.push('Duplicate player picked')

  const cost = squadCost(players)
  if (cost > budgetCap) errors.push(`Over budget by £${(cost - budgetCap).toFixed(1)}m`)

  return { valid: errors.length === 0, errors, cost, formation: formationString(players) }
}

// Same scoring logic as the "Run Gameweek" Office Script, kept here too so
// the admin UI can preview points before actually running the gameweek.
export function scorePlayer({ position, goals, minutes, cleanSheet, rules }) {
  const rate = { GKP: rules.pts_gkp, DEF: rules.pts_def, MID: rules.pts_mid, FWD: rules.pts_fwd }[position] || 0
  let pts = goals * rate
  if (goals >= 3) pts += rules.hattrick_bonus
  else if (goals === 2) pts += rules.brace_bonus

  if (minutes > 1 && cleanSheet && (position === 'GKP' || position === 'DEF')) {
    pts += position === 'GKP' ? rules.cs_gkp : rules.cs_def
  }
  return pts
}
