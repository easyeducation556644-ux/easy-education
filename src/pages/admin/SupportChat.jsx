"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { ArrowLeft, Info, Loader2, Search, Trash2, X } from "lucide-react"
import { useAuth } from "../../contexts/AuthContext"
import { isFullAdmin } from "../../lib/adminPermissions"
import { chatGet, chatPost, chatDay } from "../../lib/supportChat"
import { ChatBubble, ChatComposer } from "../../components/SupportChatParts"

const MAIN_ACCOUNT_EMAIL = "easyeducation556644@gmail.com"

const initials = (name, email) => String(name || email || "?").trim().charAt(0).toUpperCase()
const shortTime = (ms) =>
  ms ? new Date(ms).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: true }) : ""

export default function SupportChat() {
  const { userProfile, currentUser } = useAuth()
  const [chats, setChats] = useState([])
  const [loadingList, setLoadingList] = useState(true)
  const [search, setSearch] = useState("")
  const [selected, setSelected] = useState(null)
  const [messages, setMessages] = useState([])
  const [details, setDetails] = useState(null)
  const [showDetails, setShowDetails] = useState(false)
  const [replyTo, setReplyTo] = useState(null)
  const bottomRef = useRef(null)
  const lastRef = useRef(0)
  const selectedId = selected?.userId

  const myEmail = String(userProfile?.email || currentUser?.email || "").toLowerCase()
  const myName = userProfile?.name || userProfile?.displayName || currentUser?.displayName || myEmail.split("@")[0]
  const signedReply = myEmail !== MAIN_ACCOUNT_EMAIL

  const loadList = useCallback(async () => {
    try {
      setChats((await chatGet({ admin: "list" })).chats || [])
    } catch (error) {
      console.error("Support chat list failed:", error)
    } finally {
      setLoadingList(false)
    }
  }, [])

  useEffect(() => {
    loadList()
    const timer = setInterval(() => { if (!document.hidden) loadList() }, 5000)
    return () => clearInterval(timer)
  }, [loadList])

  const refreshThread = useCallback(async () => {
    if (!selectedId) return
    try {
      const result = await chatGet({ admin: "thread", userId: selectedId, since: lastRef.current > 0 ? lastRef.current - 1500 : 0 })
      const incoming = result.messages || []
      if (incoming.length === 0) return
      setMessages((current) => {
        const byId = new Map(incoming.map((item) => [item.id, item]))
        const known = new Set(current.map((item) => item.id))
        return [...current.map((item) => byId.get(item.id) || item), ...incoming.filter((item) => !known.has(item.id))]
      })
      lastRef.current = Math.max(lastRef.current, ...incoming.map((item) => item.updatedAt || item.createdAt))
    } catch (error) {
      console.error("Support chat thread failed:", error)
    }
  }, [selectedId])

  useEffect(() => {
    setMessages([])
    setDetails(null)
    setShowDetails(false)
    setReplyTo(null)
    lastRef.current = 0
    if (!selectedId) return undefined
    refreshThread()
    const timer = setInterval(() => { if (!document.hidden) refreshThread() }, 3500)
    return () => clearInterval(timer)
  }, [selectedId, refreshThread])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" })
  }, [messages.length, selectedId])

  const openDetails = async () => {
    setShowDetails((value) => !value)
    if (details || !selectedId) return
    try {
      setDetails(await chatGet({ admin: "user", userId: selectedId }))
    } catch (error) {
      setDetails({ error: error.message })
    }
  }

  const send = async (text, attachments, replyId) => {
    await chatPost({ action: "admin-send", userId: selectedId, text, attachments, replyTo: replyId })
    setReplyTo(null)
    await refreshThread()
    loadList()
  }

  const react = async (message, emoji) => {
    setMessages((current) => current.map((item) => (item.id === message.id ? { ...item, reactions: { ...item.reactions, admin: emoji } } : item)))
    try {
      await chatPost({ action: "react", userId: selectedId, messageId: message.id, emoji })
    } catch {
      refreshThread()
    }
  }

  const replyName = (sender) => (sender === "user" ? selected?.name || "Student" : "Support")

  const deleteChat = async () => {
    if (!isFullAdmin(userProfile) || !selected) return
    if (!window.confirm(`Delete the whole conversation with ${selected.name || selected.email}? This cannot be undone.`)) return
    try {
      await chatPost({ action: "delete-chat", userId: selected.userId })
      setSelected(null)
      setChats((current) => current.filter((chat) => chat.userId !== selected.userId))
    } catch (error) {
      window.alert(error.message)
    }
  }

  const term = search.trim().toLowerCase()
  const visible = term ? chats.filter((chat) => `${chat.name} ${chat.email}`.toLowerCase().includes(term)) : chats
  let lastDay = ""

  return (
    <div className="flex h-[calc(100vh-9rem)] min-h-[420px] rounded-xl border border-border bg-card overflow-hidden">
      <aside className={`${selected ? "hidden md:flex" : "flex"} w-full md:w-80 flex-shrink-0 flex-col border-r border-border`}>
        <div className="p-3 border-b border-border">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or email" className="w-full rounded-lg border border-border bg-background pl-9 pr-3 py-2 text-sm outline-none focus:border-primary" />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          {loadingList ? (
            <div className="py-10 flex justify-center"><Loader2 className="h-5 w-5 animate-spin" /></div>
          ) : visible.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">No conversations yet.</p>
          ) : (
            visible.map((chat) => (
              <button key={chat.userId} type="button" onClick={() => setSelected(chat)} className={`w-full flex items-center gap-3 px-3 py-3 text-left hover:bg-muted ${selectedId === chat.userId ? "bg-muted" : ""}`}>
                {chat.photoURL ? <img src={chat.photoURL} alt="" className="h-10 w-10 rounded-full object-cover" /> : <div className="h-10 w-10 rounded-full bg-primary/15 text-primary flex items-center justify-center font-semibold">{initials(chat.name, chat.email)}</div>}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className={`truncate text-sm ${chat.unread ? "font-bold" : "font-medium"}`}>{chat.name || chat.email || "Student"}</p>
                    <span className="text-[10px] text-muted-foreground flex-shrink-0">{shortTime(chat.lastMessageAt)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <p className={`truncate text-xs ${chat.unread ? "text-foreground font-semibold" : "text-muted-foreground"}`}>{chat.lastSender === "admin" ? "You: " : ""}{chat.lastMessage}</p>
                    {chat.unread > 0 && <span className="min-w-5 h-5 px-1 rounded-full bg-red-500 text-white text-[11px] font-bold flex items-center justify-center">{chat.unread}</span>}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </aside>

      <section className={`${selected ? "flex" : "hidden md:flex"} flex-1 min-w-0 flex-col`}>
        {!selected ? (
          <div className="flex-1 flex items-center justify-center text-sm text-muted-foreground">Select a conversation</div>
        ) : (
          <>
            <div className="flex items-center gap-3 border-b border-border px-3 py-2.5">
              <button type="button" onClick={() => setSelected(null)} className="md:hidden p-1.5 rounded-full hover:bg-muted" aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
              <div className="flex-1 min-w-0">
                <p className="font-semibold truncate">{selected.name || selected.email || "Student"}</p>
                <p className="text-xs text-muted-foreground truncate">{selected.email}</p>
              </div>
              {isFullAdmin(userProfile) && <button type="button" onClick={deleteChat} className="flex items-center gap-1.5 rounded-lg border border-red-500/30 px-3 py-1.5 text-xs font-medium text-red-500 hover:bg-red-500/10"><Trash2 className="h-4 w-4" /> Delete chat</button>}
              <button type="button" onClick={openDetails} className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"><Info className="h-4 w-4" /> Details</button>
            </div>

            {showDetails && (
              <div className="border-b border-border bg-muted/30 p-3 text-sm max-h-60 overflow-y-auto relative">
                <button type="button" onClick={() => setShowDetails(false)} className="absolute right-2 top-2 p-1 rounded-full hover:bg-muted" aria-label="Close details"><X className="h-4 w-4" /></button>
                {!details ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : details.error ? (
                  <p className="text-red-500">{details.error}</p>
                ) : (
                  <>
                    <p><span className="text-muted-foreground">Name:</span> {details.name || "—"}</p>
                    <p><span className="text-muted-foreground">Gmail:</span> {details.email || selected.email || "—"}</p>
                    {details.phone && <p><span className="text-muted-foreground">Phone:</span> {details.phone}</p>}
                    <p className="mt-2 font-semibold">Courses ({details.courses.length})</p>
                    {details.courses.length === 0 ? (
                      <p className="text-muted-foreground">No courses purchased yet.</p>
                    ) : (
                      <ul className="mt-1 space-y-1">
                        {details.courses.map((course, index) => (
                          <li key={`${course.id}-${index}`} className="flex justify-between gap-3 text-xs">
                            <span className="min-w-0 break-words">{course.title}{course.source === "admin" ? " (admin grant)" : ""}</span>
                            <span className="text-muted-foreground flex-shrink-0">{course.at ? chatDay(course.at) : ""}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-3 space-y-2 bg-background">
              {messages.map((message) => {
                const day = chatDay(message.createdAt)
                const showDay = day !== lastDay
                lastDay = day
                return (
                  <div key={message.id} className="space-y-2">
                    {showDay && <p className="text-center text-[11px] text-muted-foreground">{day}</p>}
                    <ChatBubble message={message} mine={message.sender === "admin"} mySide="admin" onReact={react} onReply={setReplyTo} replyName={replyName} label={message.sender === "admin" ? `${message.adminName || "Admin"}${message.signed ? "" : " (main account)"}` : ""} />
                  </div>
                )
              })}
              <div ref={bottomRef} />
            </div>

            <p className="px-3 py-1 text-[11px] text-muted-foreground border-t border-border">
              {signedReply ? <>Student will see: <b>Easy Education থেকে {myName} বলছি।</b> above your reply.</> : "Replies from this account show without a name."}
            </p>
            <ChatComposer onSend={send} replyTo={replyTo} replyName={replyName} onCancelReply={() => setReplyTo(null)} placeholder="Write a reply…" />
          </>
        )}
      </section>
    </div>
  )
}
