import jahajiHandler from '../server/api-resources/jahaji.js'
import firestoreReadUsageHandler from '../server/api-resources/firestore-read-usage.js'
import syncEventHandler from './_sync-event.js'
import learningPushHandler from '../server/api-resources/learning-push.js'
import cpsLivePushHandler from '../server/api-resources/cps-live-push.js'
import edgeCourseHandler from '../server/api-resources/edgecourse.js'
import udvashHandler from '../server/api-resources/udvash.js'
import externalCoursesHandler from '../server/api-resources/external-courses.js'
import rumbleEmbedHandler from '../server/api-resources/rumble-embed.js'
import cpsHandler from '../server/cps-readonly-v2.js'
import cpsAcademicHandler from '../server/api-resources/cps-academic-v3.js'
import cpsRoutineHandler from '../server/api-resources/cps-routine.js'
import cpsMathSvgHandler from '../server/api-resources/cps-math-svg.js'
import trialsHandler from '../server/api-resources/trials.js'
import examResultsHandler from '../server/api-resources/exam-results.js'
import createPaymentHandler from '../server/api-resources/create-payment.js'
import verifyPaymentHandler from '../server/api-resources/verify-payment.js'
import uploadImageHandler from '../server/api-resources/upload-image.js'
import unpiratorPlaybackHandler from '../server/api-resources/unpirator-playback.js'
import restoreContentHandler from '../server/api-resources/restore-content.js'
import channelRouterHandler from '../server/bot/channel-router.js'
import courseEnrollmentCountHandler from '../server/api-resources/course-enrollment-count.js'
import sitemapHandler from '../server/api-resources/sitemap.js'
import problemBoxHandler from '../server/api-resources/problem-box.js'
import supportChatHandler from '../server/api-resources/support-chat.js'
import recycleBinHandler from '../server/api-resources/recycle-bin.js'
import telegramOrderTestHandler from '../server/api-resources/telegram-order-test.js'

const APP_VERSION = 'v9.9'

export default async function versionHandler(req, res) {
  const resource = String(req.query?.resource || '').trim()

  if (resource === 'jahaji') return jahajiHandler(req, res)
  if (resource === 'channel-router-bot') return channelRouterHandler(req, res)
  if (resource === 'firestore-read-usage') return firestoreReadUsageHandler(req, res)
  if (resource === 'sync-event') return syncEventHandler(req, res)
  if (resource === 'learning-push') return learningPushHandler(req, res)
  if (resource === 'cps-live-push') return cpsLivePushHandler(req, res)
  if (resource === 'edgecourse') return edgeCourseHandler(req, res)
  if (resource === 'udvash') return udvashHandler(req, res)
  if (resource === 'external-courses') return externalCoursesHandler(req, res)
  if (resource === 'rumble-embed') return rumbleEmbedHandler(req, res)
  if (resource === 'cps') {
    const action = String(req.query?.action || '').trim()
    if (action === 'academic') return cpsAcademicHandler(req, res)
    if (action === 'routine') return cpsRoutineHandler(req, res)
    if (action === 'math-svg') return cpsMathSvgHandler(req, res)
    return cpsHandler(req, res)
  }
  if (resource === 'trials') return trialsHandler(req, res)
  if (resource === 'exam-results') return examResultsHandler(req, res)
  if (resource === 'create-payment') return createPaymentHandler(req, res)
  if (resource === 'verify-payment') return verifyPaymentHandler(req, res)
  if (resource === 'upload-image') return uploadImageHandler(req, res)
  if (resource === 'unpirator-playback') return unpiratorPlaybackHandler(req, res)
  if (resource === 'restore-content') return restoreContentHandler(req, res)
  if (resource === 'course-enrollment-count') return courseEnrollmentCountHandler(req, res)
  if (resource === 'problem-box') return problemBoxHandler(req, res)
  if (resource === 'support-chat') return supportChatHandler(req, res)
  if (resource === 'recycle-bin') return recycleBinHandler(req, res)
  if (resource === 'telegram-order-test') return telegramOrderTestHandler(req, res)
  if (resource === 'sitemap') return sitemapHandler(req, res)

  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate')
  res.setHeader('Pragma', 'no-cache')
  res.setHeader('Expires', '0')
  return res.json({ version: APP_VERSION, timestamp: new Date().toISOString() })
}
