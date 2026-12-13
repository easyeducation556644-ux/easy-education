"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Link, useLocation } from "react-router-dom"
import { MessageCircle, X } from "lucide-react"
import { useAuth } from "../contexts/AuthContext"
import { chatGet, chatPost, chatDay } from "../lib/supportChat"
import { ChatBubble, ChatComposer } from "./SupportChatParts"

const GREETING = "আসসালামু আলাইকুম, আপনাকে কীভাবে সাহায্য করতে পারি...?"
const SHOW_ON = [/^\/$/, /^\/courses$/, /^\/course\/[^/]+$/, /^\/my-courses$/, /^\/dashboard$/, /^\/announcements/, /^\/tutorial-videos$/, /^\/problem-box$/, /^\/profile$/]

// Floating support button (bottom right) with a Messenger-style chat. The page has no live
// connection to the server, so an open chat refreshes every few seconds.
export default function SupportChatWidget({ nativeApp = false }) {
  const { currentUser } = useAuth()
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState([])
  const [unread, setUnread] = useState(0)
  const [loaded, setLoaded] = useState(false)
  const [replyTo, setReplyTo] = useState(null)
  const bottomRef = useRef(null)
  const lastRef = useRef(0)
  const uid = currentUser?.uid

  // New messages are added; messages that changed (a reaction) replace the old copy.
  const merge = useCallback((incoming) => {
    if (incoming.length === 0) return
    setMessages((current) => {
      const byId = new Map(incoming.map((item) => [item.id, item]))
      const known = new Set(current.map((item) => item.id))
      const updated = current.map((item) => byId.get(item.id) || item)
      const fresh = incoming.filter((item) => !known.has(item.id))
      return [...updated, ...fresh]
    })
    lastRef.current = Math.max(lastRef.current, ...incoming.map((item) => item.updatedAt || item.createdAt))
  }, [])

  const refresh = useCallback(async () => {
    try {
      const result = await chatGet({ since: lastRef.current > 0 ? lastRef.current - 1500 : 0 })
      merge(result.messages || [])
      setLoaded(true)
    } catch {
      // A failed poll is retried on the next tick.
    }
  }, [merge])

  // Reset when the signed-in person changes.
  useEffect(() => {
    setMessages([])
    setLoaded(false)
    setUnread(0)
    lastRef.current = 0
  }, [uid])

  // Closed: only check the unread badge once in a while.
  useEffect(() => {
    if (!uid || open) return undefined
    let stopped = false
    const check = async () => {
      if (document.hidden) return
      try {
        const result = await chatGet({ badge: 1 })
        if (!stopped) setUnread(result.unread || 0)
      } catch {
        // Ignore.
      }
    }
    check()
    const timer = setInterval(check, 45000)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [uid, open])

  // Open: load the conversation and keep it fresh.
  useEffect(() => {
    if (!uid || !open) return undefined
    setUnread(0)
    refresh()
    const timer = setInterval(() => { if (!document.hidden) refresh() }, 3500)
    return () => clearInterval(timer)
  }, [uid, open, refresh])

  useEffect(() => {
    if (open) bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" })
  }, [messages.length, open])

  if (!SHOW_ON.some((pattern) => pattern.test(pathname))) return null

  const send = async (text, attachments, replyId) => {
    await chatPost({ action: "send", text, attachments, replyTo: replyId })
    setReplyTo(null)
    await refresh()
  }

  const react = async (message, emoji) => {
    // Show it straight away, then tell the server.
    setMessages((current) => current.map((item) => (item.id === message.id ? { ...item, reactions: { ...item.reactions, user: emoji } } : item)))
    try {
      await chatPost({ action: "react", messageId: message.id, emoji })
    } catch {
      refresh()
    }
  }

  const replyName = (sender) => (sender === "user" ? "You" : "Easy Education")

  let lastDay = ""
  return (
    <>
      {!open && (
        <div className={`fixed right-4 sm:right-6 z-40 flex flex-col items-end gap-2 ${nativeApp ? "bottom-24" : "bottom-5 sm:bottom-6"}`}>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="relative max-w-[220px] rounded-2xl rounded-br-sm border border-border bg-card px-3 py-2 text-xs font-medium text-foreground shadow-lg hover:bg-muted transition"
          >
            যেকোনো সমস্যায় আমাকে মেসেজ করো
          </button>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="relative h-14 w-14 rounded-full bg-primary text-primary-foreground shadow-lg hover:shadow-xl hover:scale-105 transition flex items-center justify-center"
            aria-label="Support chat"
          >
            <MessageCircle className="h-6 w-6" />
            {unread > 0 && <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-red-500 text-white text-[11px] font-bold flex items-center justify-center">{unread > 9 ? "9+" : unread}</span>}
          </button>
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-50 sm:inset-auto sm:bottom-6 sm:right-6 sm:h-[560px] sm:w-[380px] flex flex-col bg-card sm:rounded-2xl sm:border sm:border-border shadow-2xl overflow-hidden">
          <div className="flex items-center gap-3 bg-primary text-primary-foreground px-4 py-3">
            <div className="h-9 w-9 rounded-full bg-white/20 flex items-center justify-center"><MessageCircle className="h-5 w-5" /></div>
            <div className="flex-1 min-w-0">
              <p className="font-semibold leading-tight">Easy Education Support</p>
              <p className="text-xs opacity-80">আমরা সাধারণত দ্রুত উত্তর দিই</p>
            </div>
            <button type="button" onClick={() => setOpen(false)} className="rounded-full p-1.5 hover:bg-white/15" aria-label="Close chat"><X className="h-5 w-5" /></button>
          </div>

          {!uid ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <p className="text-sm bg-muted rounded-2xl rounded-bl-md px-3 py-2">{GREETING}</p>
              <p className="text-sm text-muted-foreground">মেসেজ পাঠাতে আগে লগইন করুন।</p>
              <Link to="/login" onClick={() => setOpen(false)} className="px-5 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium">Login</Link>
            </div>
          ) : (
            <>
              <div className="flex-1 overflow-y-auto p-3 space-y-2 bg-background">
                <div className="flex justify-start">
                  <div className="max-w-[82%] rounded-2xl rounded-bl-md bg-muted px-3 py-2 text-sm">{GREETING}</div>
                </div>
                {messages.map((message) => {
                  const day = chatDay(message.createdAt)
                  const showDay = day !== lastDay
                  lastDay = day
                  return (
                    <div key={message.id} className="space-y-2">
                      {showDay && <p className="text-center text-[11px] text-muted-foreground">{day}</p>}
                      <ChatBubble
                        message={message}
                        mine={message.sender === "user"}
                        mySide="user"
                        onReact={react}
                        onReply={setReplyTo}
                        replyName={replyName}
                        signature={message.sender === "admin" && message.adminName ? `Easy Education থেকে ${message.adminName} বলছি।` : ""}
                      />
                    </div>
                  )
                })}
                {!loaded && messages.length === 0 && <p className="text-center text-xs text-muted-foreground py-2">Loading…</p>}
                <div ref={bottomRef} />
              </div>
              <ChatComposer onSend={send} replyTo={replyTo} replyName={replyName} onCancelReply={() => setReplyTo(null)} placeholder="মেসেজ লিখুন…" />
            </>
          )}
        </div>
      )}
    </>
  )
}
