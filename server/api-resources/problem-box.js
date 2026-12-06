import { FieldValue } from 'firebase-admin/firestore'
import { requireAuthenticatedUser, profileHasAdminPage } from './utils/firebase-admin.js'

// Student "Problem Box": stored as an admin notification (type "problem_report") so it shows up
// next to the course sale / access notifications. Written server-side because students cannot
// create notifications themselves under the Firestore rules.
const MAX_PER_HOUR = 5
const MAX_IMAGES = 6
const clean = (value, max) => String(value ?? '').replace(/\u0000/g, '').trim().slice(0, max)

export default async function problemBoxHandler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method === 'GET') {
    try {
      const { decodedToken, db } = await requireAuthenticatedUser(req)
      const uid = decodedToken.uid
      const [stored, legacy] = await Promise.all([
        db.collection('problemReports').where('reporterId', '==', uid).get(),
        db.collection('notifications').where('reporterId', '==', uid).get(),
      ])
      // Reports live in problemReports so deleting the admin notification never removes them from the student.
      const docs = [
        ...stored.docs,
        ...legacy.docs.filter((item) => item.data().type === 'problem_report' && !item.data().reportId),
      ]
      const reports = docs
        .map((item) => {
          const data = item.data()
          return {
            id: item.id,
            courseName: data.courseName || '',
            details: data.details || '',
            images: Array.isArray(data.images) ? data.images : [],
            solved: data.solved === true,
            createdAt: data.createdAt?.toMillis?.() || 0,
          }
        })
        .sort((x, y) => y.createdAt - x.createdAt)
        .slice(0, 5)
      return res.status(200).json({ reports })
    } catch (error) {
      const status = error?.statusCode || 500
      return res.status(status).json({ error: status >= 500 ? 'Could not load your problems' : error.message })
    }
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST')
    return res.status(405).json({ error: 'Method not allowed' })
  }

  try {
    const { decodedToken, userProfile, db } = await requireAuthenticatedUser(req)
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})

    if (body.action === 'set-solved') {
      if (!profileHasAdminPage(userProfile, 'notifications')) {
        return res.status(403).json({ error: 'Not allowed' })
      }
      const notificationId = clean(body.notificationId, 200)
      const solved = body.solved === true
      if (!notificationId) return res.status(400).json({ error: 'Missing notification' })
      const notificationRef = db.collection('notifications').doc(notificationId)
      const notification = await notificationRef.get()
      if (!notification.exists || notification.data().type !== 'problem_report') {
        return res.status(404).json({ error: 'Problem not found' })
      }
      const data = notification.data()
      let reportId = data.reportId
      if (!reportId) {
        // Older report that only exists as a notification: copy it so the student keeps it.
        const created = await db.collection('problemReports').add({
          reporterId: data.reporterId || '',
          userName: data.userName || '',
          userEmail: data.userEmail || '',
          courseName: data.courseName || '',
          details: data.details || '',
          images: Array.isArray(data.images) ? data.images : [],
          solved,
          createdAt: data.createdAt || FieldValue.serverTimestamp(),
        })
        reportId = created.id
      } else {
        await db.collection('problemReports').doc(reportId).set({ solved }, { merge: true })
      }
      await notificationRef.set({ solved, isRead: true, reportId }, { merge: true })
      return res.status(200).json({ ok: true })
    }

    const courseName = clean(body.courseName, 200)
    const details = clean(body.details, 4000)
    const images = (Array.isArray(body.images) ? body.images : [])
      .map((url) => clean(url, 600))
      .filter((url) => /^https:\/\//i.test(url))
      .slice(0, MAX_IMAGES)

    if (!courseName) return res.status(400).json({ error: 'Course name is required' })
    if (details.length < 5) return res.status(400).json({ error: 'Please describe the problem' })

    const uid = decodedToken.uid
    const quotaRef = db.collection('problemBoxQuotas').doc(uid)
    const windowStart = Math.floor(Date.now() / 3600000) * 3600000
    await db.runTransaction(async (transaction) => {
      const current = await transaction.get(quotaRef)
      const data = current.exists ? current.data() : {}
      const count = data.windowStart === windowStart ? Number(data.count || 0) : 0
      if (count >= MAX_PER_HOUR) {
        throw Object.assign(new Error('Too many reports. Please try again later.'), { statusCode: 429 })
      }
      transaction.set(quotaRef, { windowStart, count: count + 1 }, { merge: true })
    })

    const userName = clean(userProfile?.name || decodedToken.name || '', 120)
    const userEmail = clean(userProfile?.email || decodedToken.email || '', 200)

    const report = await db.collection('problemReports').add({
      reporterId: uid,
      userName,
      userEmail,
      courseName,
      details,
      images,
      solved: false,
      createdAt: FieldValue.serverTimestamp(),
    })

    await db.collection('notifications').add({
      type: 'problem_report',
      reportId: report.id,
      title: `Problem: ${courseName}`,
      message: details.length > 280 ? `${details.slice(0, 280)}…` : details,
      userId: '',
      reporterId: uid,
      userName,
      userEmail,
      courseName,
      details,
      images,
      link: '',
      isRead: false,
      solved: false,
      createdAt: FieldValue.serverTimestamp(),
    })

    return res.status(200).json({ ok: true })
  } catch (error) {
    const status = error?.statusCode || 500
    if (status >= 500) console.error('problem-box failed:', error)
    return res.status(status).json({ error: status >= 500 ? 'Could not send your problem' : error.message })
  }
}
