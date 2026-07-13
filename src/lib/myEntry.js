// Lets someone re-open their own entry from the same browser to edit it
// before the deadline. Not an account system — just enough to avoid
// managers accidentally overwriting each other's squads.

const KEY = 'ff_my_entry'

export function getMyEntry() {
  try {
    return JSON.parse(localStorage.getItem(KEY))
  } catch {
    return null
  }
}

export function setMyEntry(managerId, editToken) {
  localStorage.setItem(KEY, JSON.stringify({ managerId, editToken }))
}

export function clearMyEntry() {
  localStorage.removeItem(KEY)
}
