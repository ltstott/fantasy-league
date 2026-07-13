import { useEffect, useState } from 'react'

function timeLeft(deadline) {
  const diff = new Date(deadline).getTime() - Date.now()
  if (diff <= 0) return null
  const totalSeconds = Math.floor(diff / 1000)
  const days = Math.floor(totalSeconds / 86400)
  const hours = Math.floor((totalSeconds % 86400) / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return { days, hours, minutes, seconds }
}

export default function Countdown({ deadline, onExpire }) {
  const [left, setLeft] = useState(() => (deadline ? timeLeft(deadline) : null))

  useEffect(() => {
    if (!deadline) return
    const id = setInterval(() => {
      const t = timeLeft(deadline)
      setLeft(t)
      if (!t) {
        clearInterval(id)
        onExpire?.()
      }
    }, 1000)
    return () => clearInterval(id)
  }, [deadline])

  if (!deadline) return null

  if (!left) {
    return <p className="status-msg status-err">Entry deadline has passed.</p>
  }

  const pad = (n) => String(n).padStart(2, '0')

  return (
    <div className="card" style={{ textAlign: 'center' }}>
      <p className="eyebrow" style={{ marginBottom: 8 }}>
        Entries close in
      </p>
      <div style={{ fontFamily: 'var(--font-display)', fontSize: 30, letterSpacing: '0.02em', color: 'var(--gold-bright)' }}>
        {left.days > 0 && `${left.days}d `}
        {pad(left.hours)}h {pad(left.minutes)}m {pad(left.seconds)}s
      </div>
      <p style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--chalk-dim)', margin: '8px 0 0' }}>
        {new Date(deadline).toLocaleString(undefined, {
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        })}
      </p>
    </div>
  )
}
