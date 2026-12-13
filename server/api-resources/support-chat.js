import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { randomBytes } from 'node:crypto'
import { getAdminServices, requireAuthenticatedUser, profileHasAdminPage } from './utils/firebase-admin.js'

// Student <-> admin support chat (Messenger style). Stored server-side because the Firestore
// rules cannot be changed from here; the browser polls this endpoint every few seconds.
//   supportChats/{studentUid}                 conversation summary (+ unread counters)
//   supportChats/{studentUid}/messages/{id}   the messages
const MAIN_ACCOUNT_EMAIL = 'easyeducation556644@gmail.com'
const BUCKET = process.env.FIREBASE_STORAGE_BUCKET || 'easy-education-real.firebasestorage.app'
const MAX_TEXT = 2000
const MAX_ATTACHMENTS = 4
const MAX_VIDEO_BYTES = 60 * 1024 * 1024
const VIDEO_TYPES = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/x-m4v': 'm4v' }
const RATE_WINDOW_MS = 10 * 60 * 1000
const RATE_LIMIT = 40

const clean = (value, max) => String(value ?? '').replace(/\u0000/g, '').trim().slice(0, max)
const fail = (status, message) => Object.assign(new Error(message), { statusCode: status })

// firebase-admin/storage is loaded only when a video is involved, so a storage problem can never break the other API routes.
function makeBucketLoader(app) {
  let cached
  return async () => {
    if (!cached) {
      const { getStorage } = await import('firebase-admin/storage')
      cached = getStorage(app).bucket(BUCKET)
    }
    return cached
  }
}

let corsReady = false
async function ensureBucketCors(bucket) {
  if (corsReady) return
  try {
    await bucket.setCorsConfiguration([{ origin: ['*'], method: ['PUT', 'GET', 'HEAD'], responseHeader: ['Content-Type'], maxAgeSeconds: 3600 }])
  } catch (error) {
    console.warn('Could not set bucket CORS:', error?.message)
  }
  corsReady = true
}

async function signedRead(getBucket, path) {
  const bucket = await getBucket()
  const [url] = await bucket.file(path).getSignedUrl({ version: 'v4', action: 'read', expires: Date.now() + 6 * 60 * 60 * 1000 })
  return url
}

async function publicMessage(getBucket, doc, forStudent) {
  const data = doc.data()
  const attachments = []
  for (const item of Array.isArray(data.attachments) ? data.attachments : []) {
    if (item.type === 'video' && item.path) {
      try {
        attachments.push({ type: 'video', name: item.name || 'video', url: await signedRead(getBucket, item.path) })
      } catch {
        attachments.push({ type: 'video', name: item.name || 'video', url: '' })
      }
    } else if (item.url) {
      attachments.push({ type: 'image', name: item.name || 'image', url: item.url })
    }
  }
  return {
    id: doc.id,
    sender: data.sender,
    text: data.text || '',
    attachments,
    // The student sees "Easy Education থেকে <name> বলছি।" above staff replies, except for the main account.
    adminName: data.sender === 'admin' && (!forStudent || data.signed) ? data.adminName || '' : '',
    signed: data.signed === true,
    createdAt: data.createdAt?.toMillis?.() || Date.now(),
  }
}

function validAttachments(raw, ownerUid) {
  const list = Array.isArray(raw) ? raw.slice(0, MAX_ATTACHMENTS) : []
  const result = []
  for (const item of list) {
    if (item?.type === 'image') {
      const url = clean(item.url, 600)
      if (!/^https:\/\/[^\s]+$/.test(url)) throw fail(400, 'Invalid image')
      result.push({ type: 'image', url, name: clean(item.name, 120) })
    } else if (item?.type === 'video') {
      const path = clean(item.path, 300)
      if (!path.startsWith(`support-chat/${ownerUid}/`) || path.includes('..')) throw fail(400, 'Invalid video')
      result.push({ type: 'video', path, name: clean(item.name, 120) })
    }
  }
  return result
}

function summaryText(text, attachments) {
  if (text) return text.slice(0, 120)
  if (attachments.some((item) => item.type === 'video')) return '🎥 Video'
  if (attachments.length) return '📷 Photo'
  return ''
}

async function listMessages(db, getBucket, studentUid, since, forStudent) {
  const col = db.collection('supportChats').doc(studentUid).collection('messages')
  let docs
  if (since > 0) {
    docs = (await col.where('createdAt', '>', Timestamp.fromMillis(since)).orderBy('createdAt', 'asc').limit(100).get()).docs
  } else {
    docs = (await col.orderBy('createdAt', 'desc').limit(60).get()).docs.reverse()
  }
  return Promise.all(docs.map((doc) => publicMessage(getBucket, doc, forStudent)))
}

async function userDetails(db, studentUid) {
  const [userSnapshot, enrollments] = await Promise.all([
    db.collection('users').doc(studentUid).get(),
    db.collection('userCourses').where('userId', '==', studentUid).limit(150).get(),
  ])
  const user = userSnapshot.exists ? userSnapshot.data() : {}
  const rows = enrollments.docs.map((item) => item.data())
  const ids = [...new Set(rows.map((row) => row.courseId).filter(Boolean))].slice(0, 150)
  const courseDocs = ids.length ? await db.getAll(...ids.map((id) => db.collection('courses').doc(id))) : []
  const titles = new Map(courseDocs.map((item) => [item.id, item.exists ? item.data().title || '' : '']))
  return {
    name: user.name || user.displayName || '',
    email: user.email || '',
    phone: user.phone || user.phoneNumber || '',
    joinedAt: user.createdAt?.toMillis?.() || 0,
    courses: rows
      .map((row) => ({
        id: row.courseId,
        title: titles.get(row.courseId) || row.courseTitle || row.courseName || '(course)',
        at: (row.enrolledAt || row.createdAt)?.toMillis?.() || 0,
        source: row.grantedBy ? 'admin' : '',
      }))
      .sort((a, b) => b.at - a.at),
  }
}

async function writeMessage(db, { studentUid, studentProfile, sender, text, attachments, adminName, signed, adminId }) {
  const chatRef = db.collection('supportChats').doc(studentUid)
  const messageRef = chatRef.collection('messages').doc()
  const preview = summaryText(text, attachments)
  await db.runTransaction(async (tx) => {
    const chat = await tx.get(chatRef)
    const now = Date.now()
    const base = chat.exists ? chat.data() : {}
    if (sender === 'user') {
      const rate = base.rate || { start: 0, count: 0 }
      const inWindow = now - (rate.start || 0) < RATE_WINDOW_MS
      if (inWindow && rate.count >= RATE_LIMIT) throw fail(429, 'You are sending messages too fast. Please wait a little.')
      base.rate = inWindow ? { start: rate.start, count: rate.count + 1 } : { start: now, count: 1 }
    }
    tx.set(messageRef, {
      sender,
      text,
      attachments,
      ...(sender === 'admin' ? { adminName, signed, adminId } : {}),
      createdAt: FieldValue.serverTimestamp(),
    })
    tx.set(chatRef, {
      userId: studentUid,
      name: studentProfile.name || studentProfile.displayName || base.name || '',
      email: studentProfile.email || base.email || '',
      photoURL: studentProfile.photoURL || base.photoURL || '',
      createdAt: base.createdAt || FieldValue.serverTimestamp(),
      lastMessage: preview,
      lastSender: sender,
      lastMessageAt: FieldValue.serverTimestamp(),
      unreadForAdmin: sender === 'user' ? (base.unreadForAdmin || 0) + 1 : 0,
      unreadForUser: sender === 'admin' ? (base.unreadForUser || 0) + 1 : 0,
      ...(sender === 'user' ? { rate: base.rate } : {}),
    }, { merge: true })
  })
  return messageRef.id
}

export default async function supportChatHandler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  try {
    const { decodedToken, userProfile, db, app } = await requireAuthenticatedUser(req)
    const getBucket = makeBucketLoader(app || getAdminServices().app)
    const uid = decodedToken.uid
    const isStaff = profileHasAdminPage(userProfile, 'supportChat')

    if (req.method === 'GET') {
      const query = req.query || {}
      const since = Math.max(0, Number(query.since) || 0)

      if (query.admin) {
        if (!isStaff) throw fail(403, 'Not allowed')
        if (query.admin === 'unread') {
          const count = await db.collection('supportChats').where('unreadForAdmin', '>', 0).count().get()
          return res.status(200).json({ unread: count.data().count })
        }
        if (query.admin === 'list') {
          const snapshot = await db.collection('supportChats').orderBy('lastMessageAt', 'desc').limit(60).get()
          return res.status(200).json({
            chats: snapshot.docs.map((item) => {
              const data = item.data()
              return {
                userId: item.id,
                name: data.name || '',
                email: data.email || '',
                photoURL: data.photoURL || '',
                lastMessage: data.lastMessage || '',
                lastSender: data.lastSender || '',
                lastMessageAt: data.lastMessageAt?.toMillis?.() || 0,
                unread: data.unreadForAdmin || 0,
              }
            }),
          })
        }
        const studentUid = clean(query.userId, 128)
        if (!studentUid) throw fail(400, 'Missing user')
        if (query.admin === 'user') return res.status(200).json(await userDetails(db, studentUid))
        if (query.admin === 'thread') {
          const [messages, chat] = await Promise.all([
            listMessages(db, getBucket, studentUid, since, false),
            db.collection('supportChats').doc(studentUid).get(),
          ])
          if (chat.exists && (chat.data().unreadForAdmin || 0) > 0) {
            await chat.ref.set({ unreadForAdmin: 0 }, { merge: true })
          }
          return res.status(200).json({ messages })
        }
        throw fail(400, 'Unknown request')
      }

      // Student side.
      const chatRef = db.collection('supportChats').doc(uid)
      if (query.badge) {
        const chat = await chatRef.get()
        return res.status(200).json({ unread: chat.exists ? chat.data().unreadForUser || 0 : 0 })
      }
      const messages = await listMessages(db, getBucket, uid, since, true)
      const chat = await chatRef.get()
      if (chat.exists && (chat.data().unreadForUser || 0) > 0) await chatRef.set({ unreadForUser: 0 }, { merge: true })
      return res.status(200).json({ messages })
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST')
      throw fail(405, 'Method not allowed')
    }

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})
    const action = clean(body.action, 30)

    if (action === 'upload-url') {
      const ownerUid = isStaff && body.userId ? clean(body.userId, 128) : uid
      const contentType = clean(body.contentType, 60)
      const size = Number(body.size) || 0
      const extension = VIDEO_TYPES[contentType]
      if (!extension) throw fail(400, 'Only MP4, WebM or MOV videos are supported')
      if (size <= 0 || size > MAX_VIDEO_BYTES) throw fail(400, 'Video must be 60 MB or smaller')
      const path = `support-chat/${ownerUid}/${Date.now()}-${randomBytes(5).toString('hex')}.${extension}`
      const bucket = await getBucket()
      await ensureBucketCors(bucket)
      const [uploadUrl] = await bucket.file(path).getSignedUrl({
        version: 'v4',
        action: 'write',
        expires: Date.now() + 15 * 60 * 1000,
        contentType,
      })
      return res.status(200).json({ uploadUrl, path })
    }

    if (action === 'send') {
      const text = clean(body.text, MAX_TEXT)
      const attachments = validAttachments(body.attachments, uid)
      if (!text && attachments.length === 0) throw fail(400, 'Write a message first')
      const id = await writeMessage(db, {
        studentUid: uid,
        studentProfile: { ...userProfile, email: userProfile.email || decodedToken.email, name: userProfile.name || decodedToken.name },
        sender: 'user',
        text,
        attachments,
      })
      return res.status(200).json({ success: true, id })
    }

    if (action === 'admin-send') {
      if (!isStaff) throw fail(403, 'Not allowed')
      const studentUid = clean(body.userId, 128)
      if (!studentUid) throw fail(400, 'Missing user')
      const text = clean(body.text, MAX_TEXT)
      const attachments = validAttachments(body.attachments, studentUid)
      if (!text && attachments.length === 0) throw fail(400, 'Write a message first')
      const student = await db.collection('users').doc(studentUid).get()
      if (!student.exists) throw fail(404, 'User not found')
      const email = String(userProfile.email || decodedToken.email || '').toLowerCase()
      const adminName = clean(userProfile.name || userProfile.displayName || decodedToken.name || email.split('@')[0], 80)
      const id = await writeMessage(db, {
        studentUid,
        studentProfile: student.data(),
        sender: 'admin',
        text,
        attachments,
        adminName,
        signed: email !== MAIN_ACCOUNT_EMAIL,
        adminId: uid,
      })
      return res.status(200).json({ success: true, id })
    }

    throw fail(400, 'Unknown action')
  } catch (error) {
    const status = error?.statusCode || 500
    if (status >= 500) console.error('support-chat failed:', error)
    return res.status(status).json({ error: status >= 500 ? 'Support chat request failed' : error.message })
  }
}
