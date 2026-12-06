// Remembers (for this browser session) that a student already has access to a course,
// so course pages can open instantly while the real check re-runs in the background.
const key = (uid, courseId) => `ee_access:${uid}:${courseId}`

export function readCachedAccess(uid, courseId) {
  if (!uid || !courseId) return false
  try { return sessionStorage.getItem(key(uid, courseId)) === "1" } catch { return false }
}

export function writeCachedAccess(uid, courseId, value) {
  if (!uid || !courseId) return
  try {
    if (value) sessionStorage.setItem(key(uid, courseId), "1")
    else sessionStorage.removeItem(key(uid, courseId))
  } catch { /* ignore */ }
}
