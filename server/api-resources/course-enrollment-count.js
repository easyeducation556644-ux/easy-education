import { getAdminServices } from '../../api/utils/firebase-admin.js'

// Public "N students enrolled" number for a course page.
// Counted on the server because Firestore rules (correctly) stop students and
// visitors from reading other people's userCourses documents. Every access counts:
// paid, free, coupon and manual admin grants all create a userCourses document.
const memory = new Map() // courseId -> { count, at }
const FRESH_MS = 5 * 60 * 1000

export default async function courseEnrollmentCountHandler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const courseId = String(req.query?.courseId || '').trim()
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(courseId)) {
    return res.status(400).json({ error: 'Invalid courseId' })
  }

  const cached = memory.get(courseId)
  if (cached && Date.now() - cached.at < FRESH_MS) {
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600')
    return res.status(200).json({ courseId, count: cached.count })
  }

  try {
    const { db } = getAdminServices()
    const snapshot = await db.collection('userCourses').where('courseId', '==', courseId).count().get()
    const count = Number(snapshot.data()?.count || 0)
    memory.set(courseId, { count, at: Date.now() })
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600')
    return res.status(200).json({ courseId, count })
  } catch (error) {
    console.error('course-enrollment-count failed:', error)
    return res.status(500).json({ error: 'Could not count enrollments' })
  }
}
