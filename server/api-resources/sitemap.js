import { getAdminServices } from '../../api/utils/firebase-admin.js'

// /sitemap.xml — home, listing pages and every published course page, so search engines
// can find all of them. Cached at the edge for an hour.
const SITE = 'https://easy-education.vercel.app'

const escapeXml = (value) =>
  String(value).replace(/[<>&'"]/g, (char) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[char])

const isoDate = (value) => {
  const millis = typeof value?.toMillis === 'function' ? value.toMillis() : Date.parse(value || '')
  return Number.isFinite(millis) && millis > 0 ? new Date(millis).toISOString().slice(0, 10) : null
}

export default async function sitemapHandler(req, res) {
  const urls = [
    { loc: `${SITE}/`, priority: '1.0', changefreq: 'daily' },
    { loc: `${SITE}/courses`, priority: '0.9', changefreq: 'daily' },
    { loc: `${SITE}/announcements`, priority: '0.5', changefreq: 'weekly' },
    { loc: `${SITE}/community`, priority: '0.4', changefreq: 'weekly' },
  ]

  try {
    const { db } = getAdminServices()
    const [courses, categories] = await Promise.all([db.collection('courses').get(), db.collection('categories').get()])
    categories.docs.forEach((doc) => {
      const title = doc.data()?.title
      if (title) urls.push({ loc: `${SITE}/courses?category=${encodeURIComponent(title)}`, priority: '0.7', changefreq: 'weekly' })
    })
    courses.docs.forEach((doc) => {
      const course = doc.data() || {}
      if (course.publishStatus === 'draft') return
      urls.push({
        loc: `${SITE}/course/${encodeURIComponent(course.slug || doc.id)}`,
        lastmod: isoDate(course.updatedAt || course.createdAt),
        priority: '0.8',
        changefreq: 'weekly',
      })
    })
  } catch (error) {
    console.error('sitemap: could not list courses', error)
  }

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map((url) => `  <url><loc>${escapeXml(url.loc)}</loc>${url.lastmod ? `<lastmod>${url.lastmod}</lastmod>` : ''}<changefreq>${url.changefreq}</changefreq><priority>${url.priority}</priority></url>`)
  .join('\n')}
</urlset>`

  res.setHeader('Content-Type', 'application/xml; charset=utf-8')
  res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400')
  return res.status(200).send(body)
}
