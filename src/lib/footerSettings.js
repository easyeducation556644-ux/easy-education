// Footer content (brand, tagline, contact + follow links, copyright), managed in Admin → Footer.
export const FOOTER_DOC = ["settings", "footer"]
export const FOOTER_CACHE_KEY = "ee_footer_settings_v1"

export const FOOTER_LINK_TYPES = [
  { value: "email", label: "Email" },
  { value: "phone", label: "Phone" },
  { value: "telegram", label: "Telegram" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "youtube", label: "YouTube" },
  { value: "facebook", label: "Facebook" },
  { value: "link", label: "Other link" },
]

export const DEFAULT_FOOTER = {
  brandName: "Easy Education",
  tagline: "HSC academic & admission courses  at low price.",
  contacts: [
    { type: "email", label: "easyeducation556644@gmail.com", url: "easyeducation556644@gmail.com" },
    { type: "phone", label: "+8801969752197", url: "+8801969752197" },
    { type: "telegram", label: "Support Bot", url: "https://t.me/Chatbox67_bot" },
    { type: "telegram", label: "Support ID", url: "https://t.me/eesupport01" },
    { type: "telegram", label: "Telegram", url: "https://t.me/Easy_Education_01" },
  ],
  socials: [
    { type: "youtube", label: "YouTube 01", url: "https://youtube.com/@easyeducation19" },
    { type: "youtube", label: "YouTube 02", url: "https://youtube.com/@easyeducation-01" },
  ],
  copyright: "Easy Education © All rights reserved",
}

const cleanLinks = (links) =>
  Array.isArray(links)
    ? links
        .filter((link) => link && (link.url || link.label))
        .map((link) => ({ type: link.type || "link", label: String(link.label || ""), url: String(link.url || "") }))
    : null

export const normalizeFooter = (data) => ({
  brandName: typeof data?.brandName === "string" ? data.brandName : DEFAULT_FOOTER.brandName,
  tagline: typeof data?.tagline === "string" ? data.tagline : DEFAULT_FOOTER.tagline,
  contacts: cleanLinks(data?.contacts) ?? DEFAULT_FOOTER.contacts,
  socials: cleanLinks(data?.socials) ?? DEFAULT_FOOTER.socials,
  copyright: typeof data?.copyright === "string" ? data.copyright : DEFAULT_FOOTER.copyright,
})

// Turns a saved link into a usable href (bare emails / phone numbers become mailto:/tel:).
export const footerHref = (link) => {
  const value = String(link?.url || "").trim()
  if (!value) return ""
  if (link.type === "email" && !value.startsWith("mailto:")) return `mailto:${value}`
  if (link.type === "phone" && !value.startsWith("tel:")) return `tel:${value.replace(/\s+/g, "")}`
  if (link.type === "whatsapp" && !/^https?:/i.test(value)) return `https://wa.me/${value.replace(/[^\d]/g, "")}`
  if (!/^(https?:|mailto:|tel:)/i.test(value)) return `https://${value}`
  return value
}

export const readCachedFooter = () => {
  try {
    const raw = localStorage.getItem(FOOTER_CACHE_KEY)
    return raw ? normalizeFooter(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

export const writeCachedFooter = (footer) => {
  try {
    localStorage.setItem(FOOTER_CACHE_KEY, JSON.stringify(footer))
  } catch {
    // Storage can be unavailable (private mode); the footer still renders from Firestore.
  }
}
