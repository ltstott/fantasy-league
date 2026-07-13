import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { verifyAdminPassword, setAdminPassword } from '../lib/adminAuth'

export default function AdminLogin() {
  const [pw, setPw] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()

  async function submit(e) {
    e.preventDefault()
    setLoading(true)
    setError('')
    const result = await verifyAdminPassword(pw)
    setLoading(false)
    if (!result.ok) return setError(result.error || 'Wrong password')
    setAdminPassword(pw)
    navigate('/admin/gameweek')
  }

  return (
    <div className="card" style={{ maxWidth: 360, marginTop: 32 }}>
      <div className="section-label" style={{ marginTop: 0 }}>
        Admin
      </div>
      <form onSubmit={submit}>
        <label htmlFor="pw">Password</label>
        <input id="pw" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
        {error && <p className="status-msg status-err">{error}</p>}
        <button className="btn btn-gold" style={{ marginTop: 14 }} disabled={loading}>
          {loading ? 'Checking…' : 'Log in'}
        </button>
      </form>
    </div>
  )
}
