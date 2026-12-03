import { useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { AnimatePresence, motion } from "framer-motion"
import { collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, setDoc, where } from "firebase/firestore"
import { User as UserIcon, X } from "lucide-react"
import { db } from "../lib/firebase"
import { useAuth } from "../contexts/AuthContext"

// Animated Noto emoji (Google, open licence) so reactions look the same on every device.
const notoEmoji = (code) => `https://fonts.gstatic.com/s/e/notoemoji/latest/${code}/512.webp`

export const REACTIONS = [
  { type: "like", label: "Like", emoji: "👍", code: "1f44d", color: "#2078f4" },
  { type: "love", label: "Love", emoji: "❤️", code: "2764_fe0f", color: "#f33e58" },
  { type: "care", label: "Care", emoji: "🤗", code: "1f917", color: "#f7b125" },
  { type: "wow", label: "Wow", emoji: "😮", code: "1f62e", color: "#f7b125" },
  { type: "sad", label: "Sad", emoji: "😢", code: "1f622", color: "#f7b125" },
]
// Older reactions stay counted and listed, but can no longer be picked.
const LEGACY_REACTIONS = [{ type: "haha", label: "Haha", emoji: "😂", code: "1f602", color: "#f7b125" }]
const ALL_REACTIONS = [...REACTIONS, ...LEGACY_REACTIONS]
const reactionOf = (type) => ALL_REACTIONS.find((reaction) => reaction.type === type)

const HOVER_OPEN_MS = 450
const HOVER_CLOSE_MS = 350
const LONG_PRESS_MS = 400

function ReactionIcon({ reaction, size = 20, animated = false, className = "" }) {
  const [failed, setFailed] = useState(false)
  if (!reaction) return null
  if (failed) {
    return <span className={`inline-flex items-center justify-center leading-none ${className}`} style={{ width: size, height: size, fontSize: size * 0.85 }}>{reaction.emoji}</span>
  }
  return (
    <img
      src={animated ? notoEmoji(reaction.code) : `https://fonts.gstatic.com/s/e/notoemoji/latest/${reaction.code}/emoji.svg`}
      alt={reaction.label}
      width={size}
      height={size}
      draggable={false}
      onError={() => setFailed(true)}
      className={`select-none shrink-0 max-w-none ${className}`}
      style={{ width: size, height: size }}
    />
  )
}

function Avatar({ name, photo, size = 40 }) {
  const [failed, setFailed] = useState(false)
  if (photo && !failed) {
    return <img src={photo} alt={name} onError={() => setFailed(true)} className="rounded-full object-cover bg-muted" style={{ width: size, height: size }} />
  }
  return (
    <div className="rounded-full bg-gradient-to-br from-primary to-secondary flex items-center justify-center text-white font-semibold" style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {name ? name.trim().charAt(0).toUpperCase() : <UserIcon className="w-1/2 h-1/2" />}
    </div>
  )
}

function ReactorsModal({ reactors, initialTab, onClose }) {
  const [tab, setTab] = useState(initialTab || "all")
  const tabs = useMemo(() => {
    const counts = new Map()
    reactors.forEach((item) => counts.set(item.type, (counts.get(item.type) || 0) + 1))
    return ALL_REACTIONS.filter((reaction) => counts.get(reaction.type)).map((reaction) => ({ reaction, count: counts.get(reaction.type) }))
  }, [reactors])
  const shown = tab === "all" ? reactors : reactors.filter((item) => item.type === tab)

  useEffect(() => {
    const onKey = (event) => event.key === "Escape" && onClose()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  return createPortal(
    <motion.div
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <motion.div
        role="dialog"
        aria-label="Reactions"
        className="w-full sm:max-w-md bg-card border border-border rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden"
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 40, opacity: 0 }}
        transition={{ type: "spring", stiffness: 380, damping: 32 }}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 border-b border-border px-2">
          <div className="flex items-center overflow-x-auto [scrollbar-width:none]">
            <button onClick={() => setTab("all")} className={`px-4 py-3.5 text-sm font-semibold border-b-[3px] whitespace-nowrap ${tab === "all" ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}>
              All {reactors.length}
            </button>
            {tabs.map(({ reaction, count }) => (
              <button
                key={reaction.type}
                onClick={() => setTab(reaction.type)}
                className={`flex items-center gap-1.5 px-3 py-3.5 text-sm font-semibold border-b-[3px] whitespace-nowrap ${tab === reaction.type ? "" : "border-transparent text-muted-foreground hover:text-foreground"}`}
                style={tab === reaction.type ? { borderColor: reaction.color, color: reaction.color } : undefined}
              >
                <ReactionIcon reaction={reaction} size={20} />
                {count}
              </button>
            ))}
          </div>
          <button onClick={onClose} className="p-2 rounded-full hover:bg-muted shrink-0" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>
        <div className="max-h-[60vh] overflow-y-auto py-2">
          {shown.map((item) => (
            <div key={item.id} className="flex items-center gap-3 px-4 py-2">
              <div className="relative shrink-0">
                <Avatar name={item.userName} photo={item.userPhoto} size={40} />
                <span className="absolute -bottom-1 -right-1 rounded-full bg-card p-[1px]"><ReactionIcon reaction={reactionOf(item.type)} size={18} /></span>
              </div>
              <p className="font-medium text-sm truncate">{item.userName || "User"}</p>
            </div>
          ))}
        </div>
      </motion.div>
    </motion.div>,
    document.body,
  )
}

// classId is the reaction target: a class id, or `comment_<commentId>` for a comment.
// One click gives the default reaction (Love); hover or long-press opens all five.
export default function ClassReactions({ classId, currentUser, compact = false, defaultType = "love" }) {
  const [reactors, setReactors] = useState([])
  const [pickerOpen, setPickerOpen] = useState(false)
  const [modalTab, setModalTab] = useState(null)
  const [pending, setPending] = useState(false)
  const openTimer = useRef(null)
  const closeTimer = useRef(null)
  const longPressTimer = useRef(null)
  const longPressed = useRef(false)
  const { userProfile } = useAuth()
  const myName = userProfile?.name || currentUser?.displayName || currentUser?.email || "User"
  const myPhoto = userProfile?.photoURL || currentUser?.photoURL || null

  useEffect(() => {
    if (!classId) return undefined
    const reactionsQuery = query(collection(db, "classReactions"), where("classId", "==", classId))
    return onSnapshot(
      reactionsQuery,
      (snapshot) => {
        const rows = snapshot.docs
          .map((item) => ({ id: item.id, ...item.data() }))
          .filter((item) => reactionOf(item.type))
          .sort((a, b) => (b.timestamp?.seconds ?? Number.MAX_SAFE_INTEGER) - (a.timestamp?.seconds ?? Number.MAX_SAFE_INTEGER))
        setReactors(rows)
      },
      (error) => console.error("Error reading reactions:", error),
    )
  }, [classId])

  useEffect(() => () => {
    clearTimeout(openTimer.current)
    clearTimeout(closeTimer.current)
    clearTimeout(longPressTimer.current)
  }, [])

  const myReaction = reactors.find((item) => item.userId === currentUser?.uid)?.type || null
  const current = reactionOf(myReaction)

  const summary = useMemo(() => {
    const counts = new Map()
    reactors.forEach((item) => counts.set(item.type, (counts.get(item.type) || 0) + 1))
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([type]) => reactionOf(type))
  }, [reactors])

  const total = reactors.length
  const othersLabel = (() => {
    if (!total) return ""
    if (!myReaction) return String(total)
    if (total === 1) return myName
    return `You and ${total - 1} other${total - 1 === 1 ? "" : "s"}`
  })()

  const react = async (type) => {
    if (!currentUser || !classId || pending) return
    setPickerOpen(false)
    setPending(true)
    const ref = doc(db, "classReactions", `${currentUser.uid}_${classId}`.replace(/[/:]/g, "_"))
    // Optimistic: update the list at once, the listener confirms it.
    const previous = reactors
    setReactors((rows) => {
      const others = rows.filter((item) => item.userId !== currentUser.uid)
      if (!type) return others
      return [{ id: ref.id, userId: currentUser.uid, userName: myName, userPhoto: myPhoto, classId, type, timestamp: { seconds: Date.now() / 1000 } }, ...others]
    })
    try {
      if (!type) await deleteDoc(ref)
      else {
        await setDoc(ref, {
          userId: currentUser.uid,
          userName: myName,
          userPhoto: myPhoto,
          classId,
          type,
          timestamp: serverTimestamp(),
        })
      }
    } catch (error) {
      console.error("Error saving reaction:", error)
      setReactors(previous)
    } finally {
      setPending(false)
    }
  }

  const scheduleOpen = () => {
    clearTimeout(closeTimer.current)
    clearTimeout(openTimer.current)
    openTimer.current = setTimeout(() => setPickerOpen(true), HOVER_OPEN_MS)
  }
  const scheduleClose = () => {
    clearTimeout(openTimer.current)
    clearTimeout(closeTimer.current)
    closeTimer.current = setTimeout(() => setPickerOpen(false), HOVER_CLOSE_MS)
  }

  const onMainClick = () => {
    if (longPressed.current) {
      longPressed.current = false
      return
    }
    clearTimeout(openTimer.current)
    react(myReaction ? null : defaultType)
  }

  const onTouchStart = () => {
    longPressed.current = false
    clearTimeout(longPressTimer.current)
    longPressTimer.current = setTimeout(() => {
      longPressed.current = true
      setPickerOpen(true)
    }, LONG_PRESS_MS)
  }
  const onTouchEnd = () => clearTimeout(longPressTimer.current)

  useEffect(() => {
    if (!pickerOpen) return undefined
    const close = (event) => {
      if (!event.target.closest?.("[data-reaction-zone]")) setPickerOpen(false)
    }
    document.addEventListener("pointerdown", close)
    return () => document.removeEventListener("pointerdown", close)
  }, [pickerOpen])

  const defaultReaction = reactionOf(defaultType)
  const modal = (
    <AnimatePresence>
      {modalTab && <ReactorsModal reactors={reactors} initialTab={modalTab} onClose={() => setModalTab(null)} />}
    </AnimatePresence>
  )

  const picker = (
    <AnimatePresence>
      {pickerOpen && (
        <motion.div
          className={`absolute bottom-full left-0 mb-2 z-30 w-max flex flex-nowrap items-end gap-1 sm:gap-1.5 rounded-full bg-card border border-border shadow-2xl ${compact ? "px-1.5 py-1" : "px-2 py-1.5"}`}
          initial={{ opacity: 0, y: 10, scale: 0.9 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 6, scale: 0.95 }}
          transition={{ type: "spring", stiffness: 500, damping: 30 }}
        >
          {REACTIONS.map((reaction, index) => (
            <motion.button
              key={reaction.type}
              type="button"
              aria-label={reaction.label}
              onClick={() => react(myReaction === reaction.type ? null : reaction.type)}
              className="group relative shrink-0 rounded-full p-0.5"
              initial={{ opacity: 0, y: 14, scale: 0.4 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ delay: index * 0.035, type: "spring", stiffness: 520, damping: 22 }}
              whileHover={{ scale: 1.35, y: -6 }}
              whileTap={{ scale: 1.1 }}
            >
              <span className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-black/85 px-2 py-0.5 text-[11px] font-semibold text-white opacity-0 group-hover:opacity-100 transition-opacity">
                {reaction.label}
              </span>
              <ReactionIcon reaction={reaction} size={compact ? 32 : 40} animated />
            </motion.button>
          ))}
        </motion.div>
      )}
    </AnimatePresence>
  )

  const pressHandlers = {
    onClick: onMainClick,
    onTouchStart,
    onTouchEnd,
    onTouchMove: onTouchEnd,
    onContextMenu: (event) => event.preventDefault(),
    disabled: !currentUser,
  }

  if (compact) {
    return (
      <span className="inline-flex items-center gap-2 select-none">
        <span className="relative inline-flex" data-reaction-zone onMouseEnter={scheduleOpen} onMouseLeave={scheduleClose}>
          {picker}
          <button
            type="button"
            {...pressHandlers}
            className="font-semibold hover:underline disabled:opacity-60"
            style={current ? { color: current.color } : undefined}
          >
            {current ? current.label : defaultReaction.label}
          </button>
        </span>
        {total > 0 && (
          <button type="button" onClick={() => setModalTab("all")} className="inline-flex items-center gap-1 rounded-full bg-card border border-border pl-0.5 pr-1.5 py-0.5 shadow-sm hover:bg-muted">
            <span className="flex items-center -space-x-1">
              {summary.map((reaction, index) => (
                <span key={reaction.type} className="rounded-full ring-1 ring-card" style={{ zIndex: 3 - index }}><ReactionIcon reaction={reaction} size={15} /></span>
              ))}
            </span>
            <span className="text-[11px] text-muted-foreground">{total}</span>
          </button>
        )}
        {modal}
      </span>
    )
  }

  return (
    <div className="select-none">
      {total > 0 && (
        <button
          type="button"
          onClick={() => setModalTab("all")}
          className="flex items-center gap-2 mb-2 text-sm text-muted-foreground hover:underline"
        >
          <span className="flex items-center -space-x-1">
            {summary.map((reaction, index) => (
              <span key={reaction.type} className="rounded-full ring-2 ring-card bg-card" style={{ zIndex: 3 - index }}>
                <ReactionIcon reaction={reaction} size={20} />
              </span>
            ))}
          </span>
          <span>{othersLabel}</span>
        </button>
      )}

      <div className="relative inline-block" data-reaction-zone onMouseEnter={scheduleOpen} onMouseLeave={scheduleClose}>
        {picker}

        <motion.button
          type="button"
          {...pressHandlers}
          whileTap={{ scale: 0.92 }}
          className="flex items-center gap-2 rounded-lg px-4 py-2 font-semibold text-sm hover:bg-muted transition-colors disabled:opacity-60"
          style={current ? { color: current.color } : undefined}
          aria-label={current ? `Remove ${current.label}` : defaultReaction.label}
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={current?.type || "none"}
              initial={{ scale: 0.3, rotate: -20 }}
              animate={{ scale: 1, rotate: 0 }}
              exit={{ scale: 0.3 }}
              transition={{ type: "spring", stiffness: 600, damping: 18 }}
              className="inline-flex"
            >
              {current ? (
                <ReactionIcon reaction={current} size={22} />
              ) : (
                defaultType === "love" ? (
                  <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" /></svg>
                ) : (
                  <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7 10v12" /><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" /></svg>
                )
              )}
            </motion.span>
          </AnimatePresence>
          <span>{current ? current.label : defaultReaction.label}</span>
        </motion.button>
      </div>

      {modal}
    </div>
  )
}
