import { useEffect, useLayoutEffect, useRef } from "react"
import { useLocation, useNavigationType } from "react-router-dom"

const STORAGE_KEY = "ee_scroll_positions_v1"
const MAX_ENTRIES = 60
const RESTORE_FOR_MS = 4000

const readPositions = () => {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "{}") || {}
  } catch {
    return {}
  }
}

const writePosition = (key, y) => {
  try {
    const positions = readPositions()
    positions[key] = { y: Math.round(y), at: Date.now() }
    const keys = Object.keys(positions)
    if (keys.length > MAX_ENTRIES) {
      keys.sort((a, b) => positions[a].at - positions[b].at).slice(0, keys.length - MAX_ENTRIES).forEach((old) => delete positions[old])
    }
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(positions))
  } catch {
    // Storage can be unavailable (private mode); scrolling still works without it.
  }
}

// New pages open at the top. Going Back/Forward returns to where the page was left,
// and keeps nudging there while the page's data is still loading (the page may first
// render short, then grow). Any wheel/touch/key input from the user stops the nudging.
let restoring = false

export default function ScrollManager() {
  const location = useLocation()
  const navigationType = useNavigationType()
  const currentKey = useRef(location.key)

  useEffect(() => {
    if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual"
  }, [])

  useEffect(() => {
    let frame = 0
    const save = () => {
      if (restoring) return
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(() => {
        if (!restoring) writePosition(currentKey.current, window.scrollY)
      })
    }
    window.addEventListener("scroll", save, { passive: true })
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener("scroll", save)
    }
  }, [location.key])

  useLayoutEffect(() => {
    // Switch the key first so the scroll caused below is saved for the new page,
    // not written over the position of the page we just left.
    currentKey.current = location.key
    if (navigationType === "REPLACE") return undefined // e.g. typing in a search box
    if (navigationType !== "POP") {
      if (!location.hash) window.scrollTo(0, 0)
      return undefined
    }

    const target = readPositions()[location.key]?.y
    if (!target) {
      window.scrollTo(0, 0)
      return undefined
    }

    let stopped = false
    restoring = true
    const stop = () => {
      stopped = true
      restoring = false
    }
    const startedAt = Date.now()
    const userEvents = ["wheel", "touchstart", "keydown", "mousedown"]
    userEvents.forEach((name) => window.addEventListener(name, stop, { passive: true }))

    const tick = () => {
      if (stopped) return
      const reachable = document.documentElement.scrollHeight - window.innerHeight
      if (reachable >= target - 2) {
        if (Math.abs(window.scrollY - target) > 2) window.scrollTo(0, target)
      } else if (reachable > 0) {
        window.scrollTo(0, reachable)
      }
      if (Date.now() - startedAt < RESTORE_FOR_MS) timer = window.setTimeout(tick, 100)
      else restoring = false
    }
    let timer = window.setTimeout(tick, 0)

    return () => {
      stopped = true
      restoring = false
      window.clearTimeout(timer)
      userEvents.forEach((name) => window.removeEventListener(name, stop))
    }
  }, [location.key, navigationType])

  return null
}
