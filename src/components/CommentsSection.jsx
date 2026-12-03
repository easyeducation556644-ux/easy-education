import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { AnimatePresence, motion } from "framer-motion"
import { ChevronDown, Image as ImageIcon, Loader2, MessageCircle, MoreHorizontal, Send, Trash2, User as UserIcon, X } from "lucide-react"
import { addDoc, collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, where } from "firebase/firestore"
import { formatDistanceToNow } from "date-fns"
import { db } from "../lib/firebase"
import { uploadImageToImgBB } from "../lib/imgbb"
import { useAuth } from "../contexts/AuthContext"
import ClassReactions from "./ClassReactions"

const toMillis = (value) => (value?.toDate ? value.toDate().getTime() : value?.seconds ? value.seconds * 1000 : 0)

function Avatar({ name, photo, size = 36 }) {
  const [failed, setFailed] = useState(false)
  if (photo && !failed) {
    return <img src={photo} alt={name || "User"} onError={() => setFailed(true)} className="rounded-full object-cover bg-muted shrink-0" style={{ width: size, height: size }} />
  }
  return (
    <div className="rounded-full bg-gradient-to-br from-primary to-secondary flex items-center justify-center text-white font-semibold shrink-0" style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {name ? name.trim().charAt(0).toUpperCase() : <UserIcon className="w-1/2 h-1/2" />}
    </div>
  )
}

function ImageLightbox({ url, onClose }) {
  useEffect(() => {
    const onKey = (event) => event.key === "Escape" && onClose()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])
  return createPortal(
    <motion.div className="fixed inset-0 z-[95] bg-black/90 flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <button onClick={onClose} className="absolute top-4 right-4 p-2 rounded-full bg-white/10 text-white hover:bg-white/20" aria-label="Close"><X className="w-6 h-6" /></button>
      <motion.img src={url} alt="" className="max-w-full max-h-full rounded-lg object-contain" initial={{ scale: 0.95 }} animate={{ scale: 1 }} onClick={(event) => event.stopPropagation()} />
    </motion.div>,
    document.body,
  )
}

// Facebook-style composer: avatar · growing text box with a photo button · send.
function Composer({ me, placeholder, autoFocus, onSubmit, compact = false, onCancel }) {
  const [text, setText] = useState("")
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const textRef = useRef(null)
  const fileRef = useRef(null)

  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview])

  useEffect(() => {
    const el = textRef.current
    if (!el) return
    el.style.height = "0px"
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [text])

  const pickFile = (event) => {
    const chosen = event.target.files?.[0]
    event.target.value = ""
    if (!chosen) return
    if (!chosen.type.startsWith("image/")) return setError("শুধু ছবি দেওয়া যাবে।")
    if (chosen.size > 3 * 1024 * 1024) return setError("ছবি ৩MB-এর কম হতে হবে।")
    setError("")
    if (preview) URL.revokeObjectURL(preview)
    setFile(chosen)
    setPreview(URL.createObjectURL(chosen))
  }

  const clearFile = () => {
    if (preview) URL.revokeObjectURL(preview)
    setFile(null)
    setPreview("")
  }

  const submit = async (event) => {
    event?.preventDefault()
    if (busy || (!text.trim() && !file)) return
    setBusy(true)
    setError("")
    try {
      const imageUrl = file ? await uploadImageToImgBB(file) : ""
      await onSubmit({ text: text.trim(), imageUrl })
      setText("")
      clearFile()
    } catch (submitError) {
      console.error("Comment failed:", submitError)
      setError(file ? "ছবি আপলোড হয়নি, আবার চেষ্টা করুন।" : "কমেন্ট পাঠানো যায়নি।")
    } finally {
      setBusy(false)
    }
  }

  const onKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      submit()
    }
    if (event.key === "Escape" && onCancel) onCancel()
  }

  const canSend = !busy && (text.trim() || file)
  const avatarSize = compact ? 28 : 36

  return (
    <form onSubmit={submit} className="flex gap-2">
      <Avatar name={me.name} photo={me.photo} size={avatarSize} />
      <div className="flex-1 min-w-0">
        <div className="flex items-end gap-1 rounded-2xl bg-muted px-3 py-1.5 focus-within:ring-2 focus-within:ring-primary/40">
          <textarea
            ref={textRef}
            rows={1}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            autoFocus={autoFocus}
            disabled={busy}
            className="flex-1 resize-none bg-transparent py-1 text-sm leading-5 outline-none placeholder:text-muted-foreground max-h-40"
          />
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={pickFile} />
          <button type="button" onClick={() => fileRef.current?.click()} disabled={busy} className="p-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-background/60 disabled:opacity-50" title="ছবি যোগ করুন" aria-label="Add photo">
            <ImageIcon className="w-5 h-5" />
          </button>
          <button type="submit" disabled={!canSend} className="p-1.5 rounded-full text-primary hover:bg-background/60 disabled:text-muted-foreground disabled:opacity-50" aria-label="Send">
            {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
          </button>
        </div>
        {preview && (
          <div className="relative mt-2 inline-block">
            <img src={preview} alt="" className="h-24 rounded-lg object-cover border border-border" />
            {!busy && (
              <button type="button" onClick={clearFile} className="absolute -top-2 -right-2 p-1 rounded-full bg-card border border-border shadow hover:bg-muted" aria-label="Remove photo">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            {busy && <div className="absolute inset-0 rounded-lg bg-black/40 flex items-center justify-center"><Loader2 className="w-6 h-6 text-white animate-spin" /></div>}
          </div>
        )}
        {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
        {compact && onCancel && <button type="button" onClick={onCancel} className="mt-1 text-xs text-muted-foreground hover:underline">Cancel</button>}
      </div>
    </form>
  )
}

function CommentItem({ comment, me, currentUser, isAdmin, onReply, onDelete, onOpenImage, depth = 0 }) {
  const [replying, setReplying] = useState(false)
  const [replies, setReplies] = useState([])
  const [showReplies, setShowReplies] = useState(true)
  const [menuOpen, setMenuOpen] = useState(false)

  useEffect(() => {
    if (depth > 6) return undefined
    const repliesQuery = query(collection(db, "classComments"), where("parentId", "==", comment.id))
    return onSnapshot(repliesQuery, (snapshot) => {
      setReplies(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })).sort((a, b) => toMillis(a.timestamp) - toMillis(b.timestamp)))
    })
  }, [comment.id, depth])

  useEffect(() => {
    if (!menuOpen) return undefined
    const close = () => setMenuOpen(false)
    document.addEventListener("click", close)
    return () => document.removeEventListener("click", close)
  }, [menuOpen])

  const canDelete = currentUser && (currentUser.uid === comment.userId || isAdmin)
  const millis = toMillis(comment.timestamp)
  const size = depth > 0 ? 28 : 36

  return (
    <div className={depth > 0 ? "mt-2" : "mt-4"}>
      <div className="flex gap-2">
        <Avatar name={comment.userName} photo={comment.userPhoto} size={size} />
        <div className="flex-1 min-w-0">
          <div className="group flex items-start gap-1">
            <div className="min-w-0 max-w-full">
              {(comment.text || !comment.imageUrl) && (
                <div className="inline-block max-w-full rounded-2xl bg-muted px-3 py-2">
                  <p className="text-[13px] font-semibold leading-tight">{comment.userName || "User"}</p>
                  {comment.text && <p className="text-sm whitespace-pre-wrap break-words mt-0.5">{comment.text}</p>}
                </div>
              )}
              {comment.imageUrl && (
                <div className="mt-1">
                  {!comment.text && <p className="text-[13px] font-semibold mb-1 px-1">{comment.userName || "User"}</p>}
                  <button type="button" onClick={() => onOpenImage(comment.imageUrl)} className="block">
                    <img src={comment.imageUrl} alt="" loading="lazy" className="max-h-64 max-w-[16rem] sm:max-w-xs rounded-2xl object-cover border border-border" />
                  </button>
                </div>
              )}
            </div>
            {canDelete && (
              <div className="relative shrink-0">
                <button
                  onClick={(event) => { event.stopPropagation(); setMenuOpen((open) => !open) }}
                  className="p-1.5 rounded-full text-muted-foreground opacity-60 sm:opacity-0 group-hover:opacity-100 hover:bg-muted focus:opacity-100"
                  aria-label="Comment options"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>
                {menuOpen && (
                  <div className="absolute right-0 top-full mt-1 z-20 min-w-32 rounded-lg border border-border bg-card py-1 shadow-xl">
                    <button onClick={() => onDelete(comment.id)} className="flex w-full items-center gap-2 px-3 py-2 text-sm text-red-500 hover:bg-muted">
                      <Trash2 className="w-4 h-4" /> Delete
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-3 mt-0.5 px-3 text-xs text-muted-foreground">
            <span title={millis ? new Date(millis).toLocaleString() : ""}>{millis ? formatDistanceToNow(new Date(millis), { addSuffix: true }) : "Just now"}</span>
            <ClassReactions classId={`comment:${comment.id}`} currentUser={currentUser} compact />
            {depth < 6 && <button onClick={() => setReplying((open) => !open)} className="font-semibold hover:underline">Reply</button>}
          </div>

          {replies.length > 0 && !showReplies && (
            <button onClick={() => setShowReplies(true)} className="mt-1 px-3 text-xs font-semibold text-muted-foreground hover:underline">
              View {replies.length} {replies.length === 1 ? "reply" : "replies"}
            </button>
          )}

          {showReplies && replies.length > 0 && (
            <div className="pl-0 sm:pl-1">
              {replies.map((reply) => (
                <CommentItem key={reply.id} comment={reply} me={me} currentUser={currentUser} isAdmin={isAdmin} onReply={onReply} onDelete={onDelete} onOpenImage={onOpenImage} depth={depth + 1} />
              ))}
              {replies.length > 2 && (
                <button onClick={() => setShowReplies(false)} className="mt-1 px-3 text-xs font-semibold text-muted-foreground hover:underline">Hide replies</button>
              )}
            </div>
          )}

          {replying && (
            <div className="mt-2">
              <Composer
                me={me}
                compact
                autoFocus
                placeholder={`Reply to ${comment.userName || "User"}…`}
                onCancel={() => setReplying(false)}
                onSubmit={async (payload) => {
                  await onReply(comment.id, payload)
                  setReplying(false)
                  setShowReplies(true)
                }}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default function CommentsSection({ classId, currentUser, isAdmin }) {
  const { userProfile } = useAuth()
  const [comments, setComments] = useState([])
  const [totalCount, setTotalCount] = useState(0)
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [lightbox, setLightbox] = useState("")

  const me = {
    name: userProfile?.name || currentUser?.displayName || currentUser?.email || "User",
    photo: userProfile?.photoURL || currentUser?.photoURL || null,
  }

  useEffect(() => {
    if (!classId) return undefined
    setLoading(true)
    const commentsQuery = query(collection(db, "classComments"), where("classId", "==", classId))
    return onSnapshot(
      commentsQuery,
      (snapshot) => {
        const topLevelKey = `${classId}_toplevel`
        setTotalCount(snapshot.size)
        const topLevel = snapshot.docs
          .map((item) => ({ id: item.id, ...item.data() }))
          .filter((comment) => comment.classTopLevelKey === topLevelKey || comment.isTopLevel === true || !comment.parentId)
          .filter((comment) => !comment.parentId || comment.classTopLevelKey === topLevelKey)
          .sort((a, b) => toMillis(b.timestamp) - toMillis(a.timestamp))
        setComments(topLevel)
        setLoading(false)
      },
      (error) => {
        console.error("Error reading comments:", error)
        setLoading(false)
      },
    )
  }, [classId])

  const author = () => ({ userId: currentUser.uid, userName: me.name, userPhoto: me.photo })

  const postComment = async ({ text, imageUrl }) => {
    await addDoc(collection(db, "classComments"), {
      classId,
      classTopLevelKey: `${classId}_toplevel`,
      ...author(),
      text,
      ...(imageUrl ? { imageUrl } : {}),
      parentId: "",
      isTopLevel: true,
      timestamp: serverTimestamp(),
    })
  }

  const postReply = async (parentId, { text, imageUrl }) => {
    await addDoc(collection(db, "classComments"), {
      classId,
      ...author(),
      text,
      ...(imageUrl ? { imageUrl } : {}),
      parentId,
      isTopLevel: false,
      timestamp: serverTimestamp(),
    })
  }

  const deleteComment = async (commentId) => {
    if (!window.confirm("এই কমেন্টটি মুছে ফেলবেন?")) return
    try {
      await deleteDoc(doc(db, "classComments", commentId))
    } catch (error) {
      console.error("Error deleting comment:", error)
    }
  }

  if (!currentUser) {
    return (
      <div className="bg-card border border-border rounded-lg sm:rounded-xl p-6 text-center">
        <MessageCircle className="w-12 h-12 mx-auto mb-3 text-muted-foreground" />
        <p className="text-muted-foreground">Please log in to view and post comments</p>
      </div>
    )
  }

  return (
    <div className="bg-card border border-border rounded-lg sm:rounded-xl p-4 sm:p-6 shadow-lg">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-3 text-left group"
      >
        <span className="text-lg font-bold flex items-center gap-2">
          <MessageCircle className="w-5 h-5 text-primary" />
          Comments
          <span className="text-sm font-medium text-muted-foreground">({totalCount})</span>
        </span>
        <motion.span animate={{ rotate: open ? 180 : 0 }} transition={{ type: "spring", stiffness: 400, damping: 28 }} className="p-1.5 rounded-full bg-muted group-hover:bg-muted/70">
          <ChevronDown className="w-5 h-5" />
        </motion.span>
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="comments-body"
            initial={{ height: 0, opacity: 0, overflow: "hidden" }}
            animate={{ height: "auto", opacity: 1, transitionEnd: { overflow: "visible" } }}
            exit={{ height: 0, opacity: 0, overflow: "hidden" }}
            transition={{ duration: 0.3, ease: [0.4, 0, 0.2, 1] }}
          >
            <div className="pt-4">
              <Composer me={me} placeholder="Write a comment…" onSubmit={postComment} />

              <div className="mt-2">
                {loading ? (
                  <div className="py-8 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>
                ) : comments.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    <MessageCircle className="w-10 h-10 mx-auto mb-2 opacity-50" />
                    <p className="text-sm">No comments yet. Be the first to comment!</p>
                  </div>
                ) : (
                  comments.map((comment) => (
                    <CommentItem key={comment.id} comment={comment} me={me} currentUser={currentUser} isAdmin={isAdmin} onReply={postReply} onDelete={deleteComment} onOpenImage={setLightbox} />
                  ))
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>{lightbox && <ImageLightbox url={lightbox} onClose={() => setLightbox("")} />}</AnimatePresence>
    </div>
  )
}
