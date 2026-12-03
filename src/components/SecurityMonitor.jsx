import { useCallback, useEffect, useRef, useState } from "react"
import { onAuthStateChanged } from "firebase/auth"
import { collection, doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore"
import { auth, db } from "../lib/firebase"
import CopyrightWarning from "./CopyrightWarning"

const CLIENT_COOLDOWN_MS = 2 * 60 * 1000
const DEVTOOLS_GAP_THRESHOLD = 220

const getShortcutLabel = (event) => {
  const modifiers = [
    event.ctrlKey ? "Ctrl" : "",
    event.metaKey ? "Meta" : "",
    event.altKey ? "Alt" : "",
    event.shiftKey ? "Shift" : "",
  ].filter(Boolean)

  return [...modifiers, event.key].join("+")
}

const DEBUGGER_PAUSE_MS = 80
const DEVTOOLS_CHECK_MS = 1500

const isMobileDevice = () =>
  typeof window !== "undefined" &&
  (window.screen.width < 800 || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || Boolean(window.EasyEducationNative))

// A debugger statement only pauses when developer tools are open, so a long pause means they are.
// Unlike window-size checks this is not fooled by browser side panels.
const devtoolsPaused = () => {
  const started = performance.now()
  try {
    new Function("debugger")()
  } catch {
    return false
  }
  return performance.now() - started > DEBUGGER_PAUSE_MS
}

const isTypingTarget = (target) =>
  Boolean(target?.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""]'))

export default function SecurityMonitor() {
  const cooldownsRef = useRef(new Map())
  const devtoolsOpenRef = useRef(false)
  const exemptRef = useRef(false) // admins may use developer tools
  const [authResolved, setAuthResolved] = useState(false)
  const [exempt, setExempt] = useState(false)
  const [warningOpen, setWarningOpen] = useState(false)

  useEffect(() => onAuthStateChanged(auth, async (user) => {
    let admin = false
    if (user) {
      try {
        const profile = await getDoc(doc(db, "users", user.uid))
        admin = profile.exists() && profile.data()?.role === "admin"
      } catch {
        admin = false
      }
    }
    exemptRef.current = admin
    setExempt(admin)
    setAuthResolved(true)
  }), [])

  const showWarning = useCallback(() => {
    if (!exemptRef.current) setWarningOpen(true)
  }, [])

  // Developer tools check for students and visitors on desktop.
  useEffect(() => {
    if (!authResolved || exempt || isMobileDevice()) return undefined
    const timer = window.setInterval(() => {
      if (devtoolsPaused()) setWarningOpen(true)
    }, DEVTOOLS_CHECK_MS)
    return () => window.clearInterval(timer)
  }, [authResolved, exempt])

  useEffect(() => {
    let disposed = false

    const reportEvent = async (eventType, detectionMethod, details = {}) => {
      const user = auth.currentUser
      if (!user || disposed) return

      const route = `${window.location.pathname}${window.location.search}`
      const cooldownKey = `${eventType}:${route}`
      const lastSentAt = cooldownsRef.current.get(cooldownKey) || 0
      if (Date.now() - lastSentAt < CLIENT_COOLDOWN_MS) return
      cooldownsRef.current.set(cooldownKey, Date.now())

      try {
        const eventId = [
          "security",
          String(Date.now()).padStart(13, "0"),
          user.uid,
          crypto.randomUUID?.() || Math.random().toString(36).slice(2),
        ].join("_")
        const eventRef = doc(collection(db, "examAttempts"), eventId)

        await setDoc(eventRef, {
          eventCategory: "security_event",
          eventType,
          detectionMethod,
          route,
          userId: user.uid,
          userName: user.displayName || "Unknown User",
          userEmail: user.email || "",
          userAgent: navigator.userAgent || "",
          platform: navigator.userAgentData?.platform || navigator.platform || "",
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "",
          details: {
            ...details,
            viewport: `${window.innerWidth}x${window.innerHeight}`,
            screen: `${window.screen.width}x${window.screen.height}`,
          },
          hitCount: 1,
          firstDetectedAt: serverTimestamp(),
          lastDetectedAt: serverTimestamp(),
        })
      } catch {
        // Security telemetry must never interrupt normal site usage.
      }
    }

    const handleKeyDown = (event) => {
      const key = event.key.toLowerCase()
      const devtoolsShortcut =
        event.key === "F12" ||
        ((event.ctrlKey || event.metaKey) &&
          event.shiftKey &&
          ["i", "j", "c", "k"].includes(key)) ||
        (event.metaKey && event.altKey && ["i", "j", "c"].includes(key))

      const viewSourceShortcut =
        (event.ctrlKey && !event.shiftKey && key === "u") ||
        (event.metaKey && event.altKey && key === "u")

      if (devtoolsShortcut) {
        reportEvent("devtools_shortcut", "keyboard_shortcut", {
          shortcut: getShortcutLabel(event),
        })
      } else if (viewSourceShortcut) {
        reportEvent("view_source_shortcut", "keyboard_shortcut", {
          shortcut: getShortcutLabel(event),
        })
      }
      if ((devtoolsShortcut || viewSourceShortcut) && !exemptRef.current) {
        event.preventDefault()
        event.stopPropagation()
        showWarning()
      }
    }

    const handleContextMenu = (event) => {
      if (event.target.closest?.('[data-security-zone="video-player"]')) {
        reportEvent("video_context_menu", "video_context_menu")
      }
      // Right-click menu (with "Inspect") is off for students, except in text boxes.
      if (!exemptRef.current && !isTypingTarget(event.target)) event.preventDefault()
    }

    const checkDevtoolsGap = () => {
      const likelyMobile =
        window.screen.width < 800 ||
        /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)
      if (likelyMobile) return

      const widthGap = Math.max(0, window.outerWidth - window.innerWidth)
      const heightGap = Math.max(0, window.outerHeight - window.innerHeight)
      const looksOpen =
        widthGap > DEVTOOLS_GAP_THRESHOLD ||
        heightGap > DEVTOOLS_GAP_THRESHOLD

      if (looksOpen && !devtoolsOpenRef.current) {
        reportEvent("devtools_size_heuristic", "window_size_gap", {
          widthGap,
          heightGap,
        })
      }

      devtoolsOpenRef.current = looksOpen
    }

    window.addEventListener("keydown", handleKeyDown, true)
    document.addEventListener("contextmenu", handleContextMenu, true)
    window.addEventListener("resize", checkDevtoolsGap)

    const initialCheck = window.setTimeout(checkDevtoolsGap, 1500)
    const periodicCheck = window.setInterval(checkDevtoolsGap, 3000)

    return () => {
      disposed = true
      window.removeEventListener("keydown", handleKeyDown, true)
      document.removeEventListener("contextmenu", handleContextMenu, true)
      window.removeEventListener("resize", checkDevtoolsGap)
      window.clearTimeout(initialCheck)
      window.clearInterval(periodicCheck)
    }
  }, [showWarning])

  const tryReturn = () => {
    if (!isMobileDevice() && devtoolsPaused()) return false
    setWarningOpen(false)
    return true
  }

  return <CopyrightWarning open={warningOpen && !exempt} onReturn={tryReturn} />
}
