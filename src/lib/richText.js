// Tiny allow-list sanitizer for admin-authored rich text (footer name / tagline).
const ALLOWED_TAGS = new Set(["B", "STRONG", "I", "EM", "U", "S", "STRIKE", "BR", "DIV", "P", "SPAN", "FONT", "UL", "OL", "LI", "A"])
const ALLOWED_STYLES = ["color", "font-size", "font-weight", "font-style", "text-decoration", "text-decoration-line", "text-align", "background-color"]

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char])

export const isRichHtml = (value) => /<[a-z][\s\S]*>/i.test(String(value || ""))

export function sanitizeRichText(value) {
  const input = String(value || "")
  if (!input) return ""
  if (!isRichHtml(input)) return escapeHtml(input).replace(/\n/g, "<br>")
  if (typeof globalThis.DOMParser === "undefined") return escapeHtml(input.replace(/<[^>]*>/g, ""))

  const parsed = new globalThis.DOMParser().parseFromString(`<div>${input}</div>`, "text/html")
  const root = parsed.body.firstChild

  const clean = (node) => {
    ;[...node.childNodes].forEach((child) => {
      if (child.nodeType === 3) return
      if (child.nodeType !== 1 || !ALLOWED_TAGS.has(child.tagName)) {
        if (child.nodeType === 1 && !["SCRIPT", "STYLE", "IFRAME", "OBJECT"].includes(child.tagName)) {
          clean(child)
          child.replaceWith(...child.childNodes)
        } else {
          child.remove()
        }
        return
      }
      ;[...child.attributes].forEach((attr) => {
        const name = attr.name.toLowerCase()
        if (child.tagName === "FONT" && (name === "size" || name === "color")) {
          if (name === "size" && !/^[1-7]$/.test(attr.value)) child.removeAttribute(attr.name)
          if (name === "color" && !/^#?[0-9a-z()., %]+$/i.test(attr.value)) child.removeAttribute(attr.name)
          return
        }
        if (child.tagName === "A" && name === "href") {
          if (!/^(https?:\/\/|mailto:)/i.test(attr.value.trim())) child.removeAttribute(attr.name)
          return
        }
        if (name === "align" && /^(left|right|center|justify)$/i.test(attr.value)) return
        if (name === "style") {
          const kept = attr.value
            .split(";")
            .map((rule) => rule.trim())
            .filter((rule) => {
              const [prop, ...rest] = rule.split(":")
              const val = rest.join(":")
              return ALLOWED_STYLES.includes(String(prop).trim().toLowerCase()) && !/url\(|expression|javascript/i.test(val)
            })
          if (kept.length) child.setAttribute("style", kept.join("; "))
          else child.removeAttribute("style")
          return
        }
        child.removeAttribute(attr.name)
      })
      clean(child)
    })
  }
  clean(root)
  root.querySelectorAll("a").forEach((anchor) => {
    anchor.setAttribute("target", "_blank")
    anchor.setAttribute("rel", "noopener noreferrer")
  })
  return root.innerHTML
}

const URL_PATTERN = /(https?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]])/g

// Sanitised HTML where bare links (e.g. a Google Drive URL) become clickable, opening in a new tab.
export function richTextToDisplayHtml(value) {
  const safe = sanitizeRichText(value)
  if (!safe || typeof globalThis.DOMParser === "undefined") return safe
  const parsed = new globalThis.DOMParser().parseFromString(`<div>${safe}</div>`, "text/html")
  const root = parsed.body.firstChild
  const walker = parsed.createTreeWalker(root, 4)
  const textNodes = []
  while (walker.nextNode()) textNodes.push(walker.currentNode)
  textNodes.forEach((node) => {
    if (node.parentElement?.closest("a") || !URL_PATTERN.test(node.nodeValue)) return
    URL_PATTERN.lastIndex = 0
    const fragment = parsed.createDocumentFragment()
    let last = 0
    node.nodeValue.replace(URL_PATTERN, (match, _group, offset) => {
      fragment.append(node.nodeValue.slice(last, offset))
      const anchor = parsed.createElement("a")
      anchor.href = match
      anchor.textContent = match
      anchor.target = "_blank"
      anchor.rel = "noopener noreferrer"
      fragment.append(anchor)
      last = offset + match.length
      return match
    })
    fragment.append(node.nodeValue.slice(last))
    node.replaceWith(fragment)
  })
  return root.innerHTML
}
