// Reads Rumble video streams straight from the browser.
// Rumble blocks many server (datacenter) addresses with HTTP 403, but answers the
// visitor's own browser, so the player and offline downloads use this instead of the API.

const EMBED_ID = /rumble\.com\/embed\/(?:[0-9a-z]+\.)?(v[0-9a-z]+)/i
const MAX_HEIGHT = 1080
const infoCache = new Map()

function parseRumbleUrl(value) {
  try {
    const url = new URL(String(value || "").trim())
    const host = url.hostname.toLowerCase()
    if (url.protocol !== "https:" || (host !== "rumble.com" && !host.endsWith(".rumble.com"))) return null
    return url
  } catch {
    return null
  }
}

export function isRumbleUrl(value) {
  return Boolean(parseRumbleUrl(value))
}

export async function resolveRumbleEmbedId(videoUrl, signal) {
  const parsed = parseRumbleUrl(videoUrl)
  if (!parsed) return ""
  const direct = parsed.toString().match(EMBED_ID)?.[1]
  if (direct) return direct.toLowerCase()

  // Watch-page links (rumble.com/v6abc-title.html) use a different id than the player.
  try {
    const oembed = new URL("https://rumble.com/api/Media/oembed.json")
    oembed.searchParams.set("url", parsed.toString())
    const response = await fetch(oembed, { signal })
    if (response.ok) {
      const payload = await response.json()
      const id = String(payload?.html || "").match(EMBED_ID)?.[1]
      if (id) return id.toLowerCase()
    }
  } catch (error) {
    if (error?.name === "AbortError") throw error
  }

  try {
    const endpoint = new URL("/api/version", window.location.origin)
    endpoint.searchParams.set("resource", "rumble-embed")
    endpoint.searchParams.set("videoUrl", parsed.toString())
    const response = await fetch(endpoint, { cache: "no-store", signal })
    const payload = await response.json().catch(() => null)
    const id = String(payload?.embedUrl || "").match(EMBED_ID)?.[1]
    if (id) return id.toLowerCase()
  } catch (error) {
    if (error?.name === "AbortError") throw error
  }
  return ""
}

const attribute = (line, name) => {
  const match = line.match(new RegExp(`${name}=("[^"]*"|[^,]*)`))
  return match ? match[1].replace(/^"|"$/g, "") : ""
}

async function readMasterPlaylist(url, signal) {
  const response = await fetch(url, { signal })
  if (!response.ok) return []
  const text = await response.text()
  const lines = text.split(/\r?\n/)
  if (!lines.some((line) => line.startsWith("#EXT-X-STREAM-INF:"))) {
    return [{ height: 0, bitrate: 0, playlistUrl: url }]
  }
  const variants = []
  lines.forEach((line, index) => {
    if (!line.startsWith("#EXT-X-STREAM-INF:")) return
    const source = lines.slice(index + 1).find((next) => next && !next.startsWith("#"))
    if (!source) return
    const height = Number.parseInt(attribute(line, "RESOLUTION").split("x")[1] || "", 10)
    variants.push({
      height: Number.isFinite(height) ? height : 0,
      bitrate: Number.parseInt(attribute(line, "BANDWIDTH"), 10) || 0,
      playlistUrl: new URL(source, url).toString(),
    })
  })
  return variants
}

// { title, poster, duration, masterUrl, qualities: [{ height, playlistUrl, bitrate }] } — highest first
export async function getRumbleStreams(videoUrl, { signal } = {}) {
  if (infoCache.has(videoUrl)) return infoCache.get(videoUrl)
  const embedId = await resolveRumbleEmbedId(videoUrl, signal)
  if (!embedId) throw new Error("ভিডিওটি খুঁজে পাওয়া যায়নি")

  const endpoint = new URL("https://rumble.com/embedJS/u3/")
  endpoint.search = new URLSearchParams({ request: "video", ver: "2", v: embedId }).toString()
  const response = await fetch(endpoint, { signal })
  if (!response.ok) throw new Error(`ভিডিও লোড হয়নি (${response.status})`)
  const payload = await response.json()
  if (!payload || payload === false) throw new Error("ভিডিওটি পাওয়া যায়নি")

  const hls = payload?.ua?.hls || {}
  const masterUrl = hls.auto?.url || ""
  const byHeight = new Map()
  const add = (variant) => {
    if (!variant?.playlistUrl || !variant.height || variant.height > MAX_HEIGHT) return
    const current = byHeight.get(variant.height)
    if (!current || variant.bitrate > current.bitrate) byHeight.set(variant.height, variant)
  }

  const masters = [masterUrl, ...Object.entries(hls).filter(([key]) => key !== "auto").map(([, item]) => item?.url)].filter(Boolean)
  const groups = await Promise.all(masters.map((url) => readMasterPlaylist(url, signal).catch(() => [])))
  groups.flat().forEach(add)
  Object.entries(hls).forEach(([key, item]) => {
    const height = Number(item?.meta?.h || key)
    if (Number.isFinite(height) && height > 0 && item?.url && !byHeight.has(height)) {
      add({ height, bitrate: Number(item?.meta?.bitrate || 0) * 1000, playlistUrl: item.url })
    }
  })

  const info = {
    title: payload.title || "",
    poster: payload.i || "",
    duration: Number(payload.duration || 0),
    masterUrl: masterUrl || [...byHeight.values()].sort((a, b) => b.height - a.height)[0]?.playlistUrl || "",
    qualities: [...byHeight.values()].sort((a, b) => b.height - a.height),
  }
  if (!info.masterUrl) throw new Error("এই ভিডিওর কোনো চালানোর উপায় পাওয়া যায়নি")
  infoCache.set(videoUrl, info)
  return info
}

function segmentLength(segmentUrl) {
  try {
    const [start, end] = (new URL(segmentUrl).searchParams.get("r_range") || "").split("-").map(Number)
    return Number.isFinite(start) && Number.isFinite(end) && end >= start ? end - start + 1 : 0
  } catch {
    return 0
  }
}

async function mediaPlaylist(url, signal) {
  const text = await (await fetch(url, { signal })).text()
  const lines = text.split(/\r?\n/)
  const child = lines.find((line) => line && !line.startsWith("#"))
  if (lines.some((line) => line.startsWith("#EXT-X-STREAM-INF:")) && child) {
    return mediaPlaylist(new URL(child, url).toString(), signal)
  }
  const segments = lines.filter((line) => line && !line.startsWith("#")).map((line) => new URL(line, url).toString())
  return { url, contentLength: segments.reduce((total, segment) => total + segmentLength(segment), 0) }
}

// Offline download options in the same shape the API returns.
export async function getRumbleOfflineOptions(videoUrl, { signal } = {}) {
  const info = await getRumbleStreams(videoUrl, { signal })
  const options = (await Promise.all(info.qualities.map(async (quality) => {
    try {
      const media = await mediaPlaylist(quality.playlistUrl, signal)
      if (!media.contentLength) return null
      return { height: quality.height, contentLength: media.contentLength, kind: "hls", mimeType: "application/vnd.apple.mpegurl", bitrate: quality.bitrate, playlistUrl: media.url }
    } catch (error) {
      if (error?.name === "AbortError") throw error
      return null
    }
  }))).filter(Boolean).sort((a, b) => a.height - b.height)
  if (!options.length) throw new Error("অফলাইনের জন্য কোনো কোয়ালিটি পাওয়া যায়নি")
  const recommended = options.filter((option) => option.height <= 480).at(-1) || options[0]
  return { options, recommendedHeight: recommended.height }
}
