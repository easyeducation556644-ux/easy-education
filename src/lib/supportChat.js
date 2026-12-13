import { auth } from "./firebase"
import { uploadImageToImgBB } from "./imgbb"

const BASE = "/api/version?resource=support-chat"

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

// Returns an image attachment ready to be sent with a message.
export async function uploadAttachment(file) {
  if (file.type.startsWith("image/")) {
    const url = await uploadImageToImgBB(await shrinkImage(file))
    return { type: "image", url, name: file.name }
  }
  throw new Error("Only photos can be sent")
}

export const chatTime = (ms) =>
  new Date(ms).toLocaleTimeString("en-GB", { timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit", hour12: true })

export const chatDay = (ms) =>
  new Date(ms).toLocaleDateString("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", year: "numeric" })
