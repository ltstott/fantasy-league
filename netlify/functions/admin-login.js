import { checkAdminRateLimited, jsonResponse } from './utils/auth.js'

// This is deliberately just a thin wrapper: the real rate-limiting and
// password check lives in one place (utils/auth.js) and is shared with
// admin-write.js and run-gameweek.js, so there's only ever one table and
// one lockout timer to keep straight.
export const handler = async (event) => {
  if (event.httpMethod !== 'POST') return jsonResponse(405, { error: 'Method not allowed' })

  const { password } = JSON.parse(event.body || '{}')
  const result = await checkAdminRateLimited(event, password)

  if (result.locked) {
    return jsonResponse(429, {
      ok: false,
      locked: true,
      error: `Too many attempts. Try again in ${result.minutesLeft} minute${result.minutesLeft === 1 ? '' : 's'}.`,
    })
  }

  if (!result.ok) {
    return jsonResponse(200, { ok: false, attemptsLeft: result.attemptsLeft })
  }

  return jsonResponse(200, { ok: true })
}
