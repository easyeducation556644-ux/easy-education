"use client"

import { useRef, useState } from "react"
import { Image as ImageIcon, Loader2, Reply, Send, Smile, X } from "lucide-react"
import ImageLightbox from "./ImageLightbox"
import { chatTime, uploadAttachment } from "../lib/supportChat"
import { toast } from "../hooks/use-toast"

export const REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"]

// One chat bubble. `mine` decides side/colour; `signature` is the "Easy Education থেকে … বলছি।" line.
// mySide is "user" (student view) or "admin" (admin view): the reaction slot that belongs to this viewer.
export function ChatBubble({ message, mine, signature, label, mySide, onReact, onReply, replyName }) {
  const [lightbox, setLightbox] = useState(null)
  const [actions, setActions] = useState(false)
  const [picker, setPicker] = useState(false)
  const images = message.attachments.filter((item) => item.type === "image").map((item) => item.url)
  const shown = [...new Set([message.reactions?.user, message.reactions?.admin].filter(Boolean))]
  const mineReaction = message.reactions?.[mySide] || ""

  const choose = (emoji) => {
    onReact?.(message, mineReaction === emoji ? "" : emoji)
    setPicker(false)
    setActions(false)
  }

  const actionButtons = (onReact || onReply) && (
    <div className={`relative flex items-center gap-1 self-center transition-opacity ${actions ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}>
      {onReact && (
        <button type="button" onClick={() => setPicker((value) => !value)} className="rounded-full p-1.5 text-muted-foreground hover:bg-muted" aria-label="React"><Smile className="h-4 w-4" /></button>
      )}
      {onReply && (
        <button type="button" onClick={() => { onReply(message); setActions(false) }} className="rounded-full p-1.5 text-muted-foreground hover:bg-muted" aria-label="Reply"><Reply className="h-4 w-4" /></button>
      )}
      {picker && (
        <div className={`absolute bottom-full mb-1 z-10 flex gap-1 rounded-full border border-border bg-card px-2 py-1 shadow-lg ${mine ? "right-0" : "left-0"}`}>
          {REACTIONS.map((emoji) => (
            <button key={emoji} type="button" onClick={() => choose(emoji)} className={`text-lg leading-none rounded-full p-1 hover:scale-125 transition ${mineReaction === emoji ? "bg-primary/20" : ""}`}>{emoji}</button>
          ))}
        </div>
      )}
    </div>
  )

  return (
    <div id={`msg-${message.id}`} className={`group flex items-end gap-1 ${mine ? "flex-row-reverse" : "flex-row"}`}>
      <div className="max-w-[82%]">
        <div onClick={() => setActions((value) => !value)} className={`rounded-2xl px-3 py-2 text-sm shadow-sm ${mine ? "bg-primary text-primary-foreground rounded-br-md" : "bg-muted text-foreground rounded-bl-md"}`}>
          {signature && <p className="text-[11px] font-semibold opacity-80 mb-1">{signature}</p>}
          {label && <p className="text-[11px] font-semibold opacity-80 mb-1">{label}</p>}
          {message.replyTo && (
            <button
              type="button"
              onClick={(event) => { event.stopPropagation(); document.getElementById(`msg-${message.replyTo.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }) }}
              className={`mb-1.5 block w-full rounded-lg border-l-4 px-2 py-1 text-left text-xs ${mine ? "border-white/70 bg-white/15" : "border-primary bg-black/10 dark:bg-white/10"}`}
            >
              <span className="block font-semibold opacity-80">{replyName?.(message.replyTo.sender) || ""}</span>
              <span className="block truncate opacity-80">{message.replyTo.text || (message.replyTo.hasImage ? "📷 Photo" : "")}</span>
            </button>
          )}
          {message.attachments.map((item, index) =>
            item.type === "image" ? (
              <img key={index} src={item.url} alt="" onClick={(event) => { event.stopPropagation(); setLightbox(images.indexOf(item.url)) }} className="mb-1 max-h-56 w-full rounded-lg object-cover cursor-pointer" />
            ) : null,
          )}
          {message.text && <p className="whitespace-pre-wrap break-words">{message.text}</p>}
          <p className={`mt-1 text-[10px] ${mine ? "text-primary-foreground/70" : "text-muted-foreground"} text-right`}>{chatTime(message.createdAt)}</p>
        </div>
        {shown.length > 0 && (
          <div className={`-mt-2 flex ${mine ? "justify-end pr-2" : "justify-start pl-2"}`}>
            <span className="rounded-full border border-border bg-card px-1.5 py-0.5 text-xs shadow-sm">{shown.join(" ")}</span>
          </div>
        )}
      </div>
      {actionButtons}
      <ImageLightbox images={images} index={lightbox} onIndexChange={setLightbox} onClose={() => setLightbox(null)} />
    </div>
  )
}

// Text box + photo picker. onSend(text, attachments) must return a promise.
export function ChatComposer({ onSend, replyTo, replyName, onCancelReply, placeholder = "Type a message…" }) {
  const [text, setText] = useState("")
  const [pending, setPending] = useState([])
  const [uploading, setUploading] = useState(false)
  const [sending, setSending] = useState(false)
  const fileRef = useRef(null)

  const pick = async (event) => {
    const files = [...(event.target.files || [])].slice(0, 4 - pending.length)
    event.target.value = ""
    if (files.length === 0) return
    setUploading(true)
    try {
      for (const file of files) {
        const attachment = await uploadAttachment(file)
        setPending((current) => [...current, { ...attachment, preview: URL.createObjectURL(file) }])
      }
    } catch (error) {
      toast({ variant: "error", title: "Could not attach", description: error.message })
    } finally {
      setUploading(false)
    }
  }

  const submit = async () => {
    if (sending || uploading || (!text.trim() && pending.length === 0)) return
    setSending(true)
    try {
      await onSend(text.trim(), pending.map(({ preview, ...rest }) => rest), replyTo?.id)
      setText("")
      setPending([])
    } catch (error) {
      toast({ variant: "error", title: "Message not sent", description: error.message })
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="border-t border-border p-2 bg-card">
      {replyTo && (
        <div className="mb-2 flex items-center gap-2 rounded-lg border-l-4 border-primary bg-muted px-2 py-1 text-xs">
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Replying to {replyName?.(replyTo.sender) || ""}</p>
            <p className="truncate text-muted-foreground">{replyTo.text || (replyTo.attachments?.length ? "📷 Photo" : "")}</p>
          </div>
          <button type="button" onClick={onCancelReply} className="rounded-full p-1 hover:bg-background" aria-label="Cancel reply"><X className="h-3.5 w-3.5" /></button>
        </div>
      )}
      {(pending.length > 0 || uploading) && (
        <div className="flex gap-2 mb-2 overflow-x-auto">
          {pending.map((item, index) => (
            <div key={index} className="relative h-16 w-16 flex-shrink-0 rounded-lg bg-muted overflow-hidden flex items-center justify-center text-[10px] text-muted-foreground">
              <img src={item.preview} alt="" className="h-full w-full object-cover" />
              <button type="button" onClick={() => setPending((current) => current.filter((_, i) => i !== index))} className="absolute right-0.5 top-0.5 rounded-full bg-black/60 p-0.5 text-white"><X className="h-3 w-3" /></button>
            </div>
          ))}
          {uploading && (
            <div className="h-16 w-16 flex-shrink-0 rounded-lg bg-muted flex flex-col items-center justify-center text-[10px] text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
            </div>
          )}
        </div>
      )}
      <div className="flex items-end gap-2">
        <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={pick} />
        <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading || pending.length >= 4} className="p-2 rounded-full hover:bg-muted text-primary disabled:opacity-40" aria-label="Attach photo"><ImageIcon className="h-5 w-5" /></button>
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); submit() } }}
          rows={1}
          maxLength={2000}
          placeholder={placeholder}
          className="flex-1 resize-none rounded-2xl border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary max-h-28"
        />
        <button type="button" onClick={submit} disabled={sending || uploading || (!text.trim() && pending.length === 0)} className="p-2.5 rounded-full bg-primary text-primary-foreground disabled:opacity-40" aria-label="Send">
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </button>
      </div>
    </div>
  )
}
