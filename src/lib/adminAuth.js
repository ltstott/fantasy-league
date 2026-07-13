// Simple admin gate. The password is never stored in the client bundle —
// it's checked server-side by the admin-login Netlify function. Once
// verified, we keep the password itself in sessionStorage and send it as a
// header on every admin write, and the functions re-check it against
// process.env.ADMIN_PASSWORD each time. Good enough for a private friends'
// league; not intended as bank-grade auth.

const KEY = 'ff_admin_pw'

export function getAdminPassword() {
  return sessionStorage.getItem(KEY)
}

export function setAdminPassword(pw) {
  sessionStorage.setItem(KEY, pw)
}

export function clearAdminPassword() {
  sessionStorage.removeItem(KEY)
}

export async function verifyAdminPassword(pw) {
  const res = await fetch('/.netlify/functions/admin-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: pw }),
  })
  const data = await res.json().catch(() => ({}))
  if (res.status === 429) return { ok: false, error: data.error }
  if (!res.ok) return { ok: false, error: 'Something went wrong' }
  if (!data.ok) {
    return {
      ok: false,
      error: data.attemptsLeft ? `Wrong password (${data.attemptsLeft} attempt${data.attemptsLeft === 1 ? '' : 's'} left before a temporary lock)` : 'Wrong password',
    }
  }
  return { ok: true }
}

export function adminHeaders() {
  const pw = getAdminPassword()
  return pw ? { 'x-admin-password': pw } : {}
}
