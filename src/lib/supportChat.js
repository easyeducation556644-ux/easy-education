import { auth } from "./firebase"
import { uploadImageToImgBB } from "./imgbb"

const BASE = "/api/version?resource=support-chat"
export const MAX_VIDEO_MB = 60

async function authHeaders() {
  const token = await auth.currentUser?.getIdToken()
  if (!token) throw new Error("Please sign in first")
  return { Authorization: `Bearer ${token}` }
}

export async function chatGet(params = {}) {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined && value !== "" && value !== null))
  const response = await fetch(`${BASE}${query.toString() ? `&${query}` : ""}`, { headers: await authHeaders() })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.error || "Request failed")
  return result
}

export async function chatPost(body) {
  const response = await fetch(BASE, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await authHeaders()) },
    body: JSON.stringify(body),
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.error || "Request failed")
  return result
}

// Phone photos are big: shrink to at most 1600px JPEG so they fit the 3 MB image limit.
async function shrinkImage(file) {
  if (file.type === "image/gif") return file
  const bitmap = await createImageBitmap(file).catch(() => null)
  if (!bitmap) return file
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement("canvas")
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82))
  return blob ? new File([blob], `${file.name.replace(/\.[^.]+$/, "") || "photo"}.jpg`, { type: "image/jpeg" }) : file
}

// Returns an attachment ready to be sent with a message. `ownerId` is the student's uid (admins upload into it).
export async function uploadAttachment(file, { ownerId, onProgress } = {}) {
  if (file.type.startsWith("image/")) {
    const url = await uploadImageToImgBB(await shrinkImage(file))
    return { type: "image", url, name: file.name }
  }
  if (file.type.startsWith("video/")) {
    if (file.size > MAX_VIDEO_MB * 1024 * 1024) throw new Error(`Video must be ${MAX_VIDEO_MB} MB or smaller`)
    const { uploadUrl, path } = await chatPost({ action: "upload-url", contentType: file.type, size: file.size, userId: ownerId })
    await new Promise((resolve, reject) => {
      const request = new XMLHttpRequest()
      request.open("PUT", uploadUrl)
      request.setRequestHeader("Content-Type", file.type)
      request.upload.onprogress = (event) => event.lengthComputable && onProgress?.(Math.round((event.loaded / event.total) * 100))
      request.onload = () => (request.status >= 200 && request.status < 300 ? resolve() : reject(new Error("Video upload failed")))
      request.onerror = () => reject(new Error("Video upload failed. Check your connection."))
      request.send(file)
    })
    return { type: "video", path, name: file.name }
  }
  throw new Error("Only photos and videos can be sent")
}

export const chatTime = (ms) =>
  new Date(ms).toLocaleTimeString("en-GB", { timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit", hour12: true })

export const chatDay = (ms) =>
  new Date(ms).toLocaleDateString("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", year: "numeric" })
