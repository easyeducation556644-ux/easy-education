import { FieldValue } from 'firebase-admin/firestore'
import { publishPublicSyncEvents } from '../../api/_sync-event.js'
import { requireAuthenticatedUser, profileHasAdminPage, isFullAdminProfile } from './utils/firebase-admin.js'

// Deleted classes are moved here instead of being erased, so an admin can bring them back.
// Everything goes through the server because the Firestore rules cannot be changed from here.
const clean = (value, max) => String(value ?? '').replace(/\u0000/g, '').trim().slice(0, max)

function canDeleteClass(userProfile, courseId) {
  if (isFullAdminProfile(userProfile)) return true
  if (!profileHasAdminPage(userProfile, 'classes')) return false
  const actions = userProfile?.adminAccess?.contentActions
  if (!Array.isArray(actions) || !actions.includes('deleteClasses')) return false
  const scoped = userProfile?.adminAccess?.courseIdsByPage?.classes
  if (Array.isArray(scoped)) return scoped.includes('*') || scoped.includes(courseId)
  const legacy = userProfile?.adminAccess?.classPdfCourseIds
  return Array.isArray(legacy) && legacy.includes(courseId)
}

export default async function recycleBinHandler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  try {
    const { decodedToken, userProfile, db } = await requireAuthenticatedUser(req)

    if (req.method === 'GET') {
      if (!profileHasAdminPage(userProfile, 'settings')) return res.status(403).json({ error: 'Not allowed' })
      const snapshot = await db.collection('recycleBin').orderBy('deletedAt', 'desc').limit(200).get()
      const items = snapshot.docs.map((item) => {
        const data = item.data()
        return {
          id: item.id,
          type: data.type || 'class',
          title: data.title || '',
          courseId: data.courseId || '',
          courseTitle: data.courseTitle || '',
          deletedByName: data.deletedByName || '',
          deletedByEmail: data.deletedByEmail || '',
          deletedAt: data.deletedAt?.toMillis?.() || 0,
        }
      })
      return res.status(200).json({ items })
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST')
      return res.status(405).json({ error: 'Method not allowed' })
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})
    const action = clean(body.action, 40)

    if (action === 'delete-class') {
      const classId = clean(body.classId, 200)
      if (!classId) return res.status(400).json({ error: 'Missing class' })
      const classRef = db.collection('classes').doc(classId)
      const classSnapshot = await classRef.get()
      if (!classSnapshot.exists) return res.status(404).json({ error: 'Class not found' })
      const data = classSnapshot.data()
      if (!canDeleteClass(userProfile, data.courseId)) {
        return res.status(403).json({ error: 'You do not have permission to remove classes' })
      }
      let courseTitle = ''
      if (data.courseId) {
        const course = await db.collection('courses').doc(data.courseId).get()
        courseTitle = course.exists ? clean(course.data().title, 200) : ''
      }
      const binRef = db.collection('recycleBin').doc()
      const batch = db.batch()
      batch.set(binRef, {
        type: 'class',
        refId: classId,
        data,
        title: clean(data.title, 200),
        courseId: data.courseId || '',
        courseTitle,
        deletedBy: decodedToken.uid,
        deletedByName: clean(userProfile?.name || userProfile?.displayName, 120),
        deletedByEmail: clean(userProfile?.email || decodedToken.email, 200),
        deletedAt: FieldValue.serverTimestamp(),
      })
      batch.delete(classRef)
      await batch.commit()
      await publishPublicSyncEvents({ db, collection: 'classes', docIds: [classId], action: 'deleted' }).catch(() => null)
      return res.status(200).json({ success: true })
    }

    if (action === 'delete-classes') {
      // Bulk removal is for Full Admins only.
      if (!isFullAdminProfile(userProfile)) return res.status(403).json({ error: 'Only Full Admins can remove many classes at once' })
      const classIds = [...new Set((Array.isArray(body.classIds) ? body.classIds : []).map((value) => clean(value, 200)).filter(Boolean))].slice(0, 150)
      if (classIds.length === 0) return res.status(400).json({ error: 'No classes selected' })
      const snapshots = await db.getAll(...classIds.map((id) => db.collection('classes').doc(id)))
      const found = snapshots.filter((item) => item.exists)
      const courseIds = [...new Set(found.map((item) => item.data().courseId).filter(Boolean))]
      const courseDocs = courseIds.length ? await db.getAll(...courseIds.map((id) => db.collection('courses').doc(id))) : []
      const courseTitles = new Map(courseDocs.map((item) => [item.id, item.exists ? clean(item.data().title, 200) : '']))
      const deletedByName = clean(userProfile?.name || userProfile?.displayName, 120)
      const deletedByEmail = clean(userProfile?.email || decodedToken.email, 200)
      for (let start = 0; start < found.length; start += 200) {
        const batch = db.batch()
        found.slice(start, start + 200).forEach((item) => {
          const data = item.data()
          batch.set(db.collection('recycleBin').doc(), {
            type: 'class',
            refId: item.id,
            data,
            title: clean(data.title, 200),
            courseId: data.courseId || '',
            courseTitle: courseTitles.get(data.courseId) || '',
            deletedBy: decodedToken.uid,
            deletedByName,
            deletedByEmail,
            deletedAt: FieldValue.serverTimestamp(),
          })
          batch.delete(item.ref)
        })
        await batch.commit()
      }
      await publishPublicSyncEvents({ db, collection: 'classes', docIds: found.map((item) => item.id), action: 'deleted' }).catch(() => null)
      return res.status(200).json({ success: true, removed: found.length })
    }

    // Everything below is for people who can open Settings.
    if (!profileHasAdminPage(userProfile, 'settings')) return res.status(403).json({ error: 'Not allowed' })
    const id = clean(body.id, 200)

    if (action === 'restore') {
      if (!id) return res.status(400).json({ error: 'Missing item' })
      const binRef = db.collection('recycleBin').doc(id)
      const item = await binRef.get()
      if (!item.exists) return res.status(404).json({ error: 'Item not found' })
      const entry = item.data()
      if (entry.type !== 'class' || !entry.refId || !entry.data) return res.status(400).json({ error: 'Cannot restore this item' })
      if (entry.courseId) {
        const course = await db.collection('courses').doc(entry.courseId).get()
        if (!course.exists) return res.status(409).json({ error: 'The course of this class no longer exists' })
      }
      const classRef = db.collection('classes').doc(entry.refId)
      if ((await classRef.get()).exists) return res.status(409).json({ error: 'A class with this ID already exists' })
      const batch = db.batch()
      batch.set(classRef, entry.data)
      batch.delete(binRef)
      await batch.commit()
      await publishPublicSyncEvents({ db, collection: 'classes', docIds: [entry.refId], action: 'changed' }).catch(() => null)
      return res.status(200).json({ success: true })
    }

    if (action === 'purge') {
      if (!id) return res.status(400).json({ error: 'Missing item' })
      await db.collection('recycleBin').doc(id).delete()
      return res.status(200).json({ success: true })
    }

    if (action === 'empty') {
      const snapshot = await db.collection('recycleBin').limit(400).get()
      const batch = db.batch()
      snapshot.docs.forEach((item) => batch.delete(item.ref))
      await batch.commit()
      return res.status(200).json({ success: true, removed: snapshot.size })
    }

    return res.status(400).json({ error: 'Unknown action' })
  } catch (error) {
    const status = error?.statusCode || 500
    return res.status(status).json({ error: status >= 500 ? 'Recycle bin request failed' : error.message })
  }
}
