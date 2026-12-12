import { requireAuthenticatedUser, profileHasAdminPage } from './utils/firebase-admin.js'
import { sendOrderToTelegram } from '../utils/telegram-sales.js'

// Admin → Settings → "Send test message": sends a sample order to the configured Telegram chats.
export default async function telegramOrderTestHandler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ error: 'Method not allowed' })
  }
  try {
    const { userProfile, db } = await requireAuthenticatedUser(req)
    if (!profileHasAdminPage(userProfile, 'settings')) return res.status(403).json({ error: 'Not allowed' })
    const result = await sendOrderToTelegram({
      isTest: true,
      orderId: 'EE000000000',
      userName: 'Test Student',
      userEmail: 'student@example.com',
      courses: [{ title: 'Sample Course' }],
      finalAmount: 500,
      subtotal: 600,
      discount: 100,
      couponCode: 'SAMPLE',
    }, db, { force: true })
    return res.status(200).json(result)
  } catch (error) {
    const status = error?.statusCode || 500
    return res.status(status).json({ error: status >= 500 ? 'Could not send the test message' : error.message })
  }
}
