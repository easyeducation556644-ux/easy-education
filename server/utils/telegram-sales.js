// Forwards every new order (paid, free or admin grant) to Telegram.
// Destination, first match wins: Admin → Settings → "Telegram order messages" (settings/telegramOrders),
// then TELEGRAM_SALES_CHAT_IDS, then TELEGRAM_ADMIN_IDS (comma separated chat / group / channel ids).
// Uses the same bot as the rest of the project (TELEGRAM_BOT_TOKEN).
const escapeHtml = (value) => String(value ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

export async function sendOrderToTelegram(order, db, { force = false } = {}) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  let config = {};
  try {
    if (db) {
      const snapshot = await db.collection('settings').doc('telegramOrders').get();
      if (snapshot.exists) config = snapshot.data() || {};
    }
  } catch (error) {
    console.warn('Could not read Telegram order settings:', error.message);
  }
  if (config.enabled === false && !force) return { sent: 0, skipped: true, reason: 'Order messages are switched off in Settings.' };
  if (!token) return { sent: 0, skipped: true, reason: 'TELEGRAM_BOT_TOKEN is not set on the server.' };
  const ids = String(config.chatIds || process.env.TELEGRAM_SALES_CHAT_IDS || process.env.TELEGRAM_ADMIN_IDS || '')
    .split(/[,\s]+/)
    .map((value) => value.trim())
    .filter(Boolean);
  if (ids.length === 0) return { sent: 0, skipped: true, reason: 'No Telegram chat ID is set.' };

  const amount = Number(order.finalAmount) || 0;
  const isGrant = Boolean(order.grantedBy);
  const subtotal = Number(order.subtotal) || 0;
  const discount = Number(order.discount) || 0;
  const code = order.couponCode && order.couponCode !== 'MANUAL_ADMIN_GRANT' ? order.couponCode : '';
  const percent = code && subtotal > 0 && discount > 0 ? Math.round((discount / subtotal) * 100) : 0;
  const access = isGrant
    ? `Admin grant by ${order.grantedBy.name || 'Admin'}${order.grantedBy.email ? ` (${order.grantedBy.email})` : ''}`
    : amount === 0 ? 'Free enrollment' : 'Self purchase';
  const courses = (order.courses || []).map((course) => course.title).filter(Boolean);
  const when = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });

  const lines = [
    `🧾 <b>${order.isTest ? 'TEST - ' : ''}New order ${escapeHtml(order.orderId || '')}</b>`.trim(),
    '',
    `👤 <b>Name:</b> ${escapeHtml(order.userName)}`,
    `📧 <b>Email:</b> ${escapeHtml(order.userEmail)}`,
    `📚 <b>Course:</b> ${courses.length ? courses.map(escapeHtml).join('\n      ') : 'N/A'}`,
    `💰 <b>Amount:</b> ৳${isGrant ? 0 : amount}`,
    `🏷 <b>Coupon:</b> ${code ? `${escapeHtml(code)}${percent ? ` (${percent}% off)` : ''}` : 'N/A'}`,
    `🔑 <b>Access:</b> ${escapeHtml(access)}`,
    `🕒 <b>Time:</b> ${escapeHtml(when)}`,
  ];

  let sent = 0;
  const errors = [];
  await Promise.all(ids.map(async (chatId) => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text: lines.join('\n'), parse_mode: 'HTML', disable_web_page_preview: true }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (response.ok) sent += 1;
      else {
        const detail = await response.json().catch(() => ({}));
        errors.push(`${chatId}: ${detail.description || response.status}`);
        console.warn(`Telegram order message failed for ${chatId}: ${response.status}`);
      }
    } catch (error) {
      errors.push(`${chatId}: ${error.message}`);
      console.warn(`Telegram order message error for ${chatId}:`, error.message);
    }
  }));
  return { sent, errors, total: ids.length };
}
