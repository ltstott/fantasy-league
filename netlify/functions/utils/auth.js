import { createClient } from '@supabase/supabase-js'
import crypto from 'node:crypto'

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY)

const MAX_ATTEMPTS = 5
const LOCKOUT_MINUTES = 15

function getClientIp(event) {
  return (
    event.headers['x-nf-client-connection-ip'] ||
    event.headers['client-ip'] ||
    (event.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
    'unknown'
  )
}

function timingSafeEqual(a, b) {
  // Hash both to a fixed-length digest first so the comparison never leaks
  // input length via timing — only a real password match passes.
  const hashA = crypto.createHash('sha256').update(String(a)).digest()
  const hashB = crypto.createHash('sha256').update(String(b)).digest()
  return crypto.timingSafeEqual(hashA, hashB)
}

// Single entry point for every admin-gated function. Locks out an IP for
// LOCKOUT_MINUTES after MAX_ATTEMPTS wrong passwords in a row — and that
// lockout expires on its own (it's just a timestamp comparison), so nobody
// ever needs to go into Supabase to clear it. It self-clears the moment
// enough time has passed, same as any "try again in 15 minutes" lockout.
export async function checkAdminRateLimited(event, passwordOverride) {
  const ip = getClientIp(event)
  const password = passwordOverride ?? (event.headers['x-admin-password'] || event.headers['X-Admin-Password'] || '')

  const { data: record } = await supabase.from('admin_login_attempts').select('*').eq('ip', ip).single()

  if (record?.locked_until && new Date(record.locked_until) > new Date()) {
    const minutesLeft = Math.ceil((new Date(record.locked_until) - new Date()) / 60000)
    return { ok: false, locked: true, minutesLeft }
  }

  const correct = !!password && timingSafeEqual(password, process.env.ADMIN_PASSWORD || '')

  if (correct) {
    if (record) await supabase.from('admin_login_attempts').delete().eq('ip', ip)
    return { ok: true }
  }

  const failCount = (record?.fail_count || 0) + 1
  if (failCount >= MAX_ATTEMPTS) {
    const lockedUntil = new Date(Date.now() + LOCKOUT_MINUTES * 60000).toISOString()
    await supabase.from('admin_login_attempts').upsert({ ip, fail_count: 0, locked_until: lockedUntil })
    return { ok: false, locked: true, minutesLeft: LOCKOUT_MINUTES }
  }

  await supabase.from('admin_login_attempts').upsert({ ip, fail_count: failCount, locked_until: null })
  return { ok: false, locked: false, attemptsLeft: MAX_ATTEMPTS - failCount }
}

// Kept for anywhere that already has a verified session and just needs a
// quick boolean (no rate limiting overhead on every single write call).
export function checkAdmin(event) {
  const pw = event.headers['x-admin-password'] || event.headers['X-Admin-Password']
  return !!pw && timingSafeEqual(pw, process.env.ADMIN_PASSWORD || '')
}

export function jsonResponse(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}
