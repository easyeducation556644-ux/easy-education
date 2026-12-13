"use client"

import { useRef, useState } from "react"
import { Image as ImageIcon, Loader2, Send, X } from "lucide-react"
import ImageLightbox from "./ImageLightbox"
import { chatTime, uploadAttachment } from "../lib/supportChat"
import { toast } from "../hooks/use-toast"

// One chat bubble. `mine` decides side/colour; `signature` is the "Easy Education থেকে … বলছি।" line.
export function ChatBubble({ message, mine, signature, label }) {
  const [lightbox, setLightbox] = useState(null)
  const images = message.attachments.filter((item) => item.type === "image").map((item) => item.url)
  return (
    <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
      <div className={`max-w-[82%] rounded-2xl px-3 py-2 text-sm shadow-sm ${mine ? "bg-primary text-primary-foreground rounded-br-md" : "bg-muted text-foreground rounded-bl-md"}`}>
        {signature && <p className="text-[11px] font-semibold opacity-80 mb-1">{signature}</p>}
        {label && <p className="text-[11px] font-semibold opacity-80 mb-1">{label}</p>}
        {message.attachments.map((item, index) =>
          item.type === "image" ? (
            <img key={index} src={item.url} alt="" onClick={() => setLightbox(images.indexOf(item.url))} className="mb-1 max-h-56 w-full rounded-lg object-cover cursor-pointer" />
          ) : item.url ? (
            <video key={index} src={item.url} controls preload="metadata" className="mb-1 max-h-60 w-full rounded-lg bg-black" />
          ) : (
            <p key={index} className="text-xs opacity-70 mb-1">Video unavailable</p>
          ),
        )}
        {message.text && <p className="whitespace-pre-wrap break-words">{message.text}</p>}
        <p className={`mt-1 text-[10px] ${mine ? "text-primary-foreground/70" : "text-muted-foreground"} text-right`}>{chatTime(message.createdAt)}</p>
      </div>
      <ImageLightbox images={images} index={lightbox} onIndexChange={setLightbox} onClose={() => setLightbox(null)} />
    </div>
  )
}

// Text box + photo/video picker. onSend(text, attachments) must return a promise.
export function ChatComposer({ onSend, ownerId, placeholder = "Type a message…" }) {
  const [text, setText] = useState("")
  const [pending, setPending] = useState([])
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [sending, setSending] = useState(false)
  const fileRef = useRef(null)

  const pick = async (event) => {
    const files = [...(event.target.files || [])].slice(0, 4 - pending.length)
    event.target.value = ""
    if (files.length === 0) return
    setUploading(true)
    try {
      for (const file of files) {
        setProgress(0)
        const attachment = await uploadAttachment(file, { ownerId, onProgress: setProgress })
        setPending((current) => [...current, { ...attachment, preview: file.type.startsWith("image/") ? URL.createObjectURL(file) : "" }])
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
      await onSend(text.trim(), pending.map(({ preview, ...rest }) => rest))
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
      {(pending.length > 0 || uploading) && (
        <div className="flex gap-2 mb-2 overflow-x-auto">
          {pending.map((item, index) => (
            <div key={index} className="relative h-16 w-16 flex-shrink-0 rounded-lg bg-muted overflow-hidden flex items-center justify-center text-[10px] text-muted-foreground">
              {item.preview ? <img src={item.preview} alt="" className="h-full w-full object-cover" /> : "🎥 Video"}
              <button type="button" onClick={() => setPending((current) => current.filter((_, i) => i !== index))} className="absolute right-0.5 top-0.5 rounded-full bg-black/60 p-0.5 text-white"><X className="h-3 w-3" /></button>
            </div>
          ))}
          {uploading && (
            <div className="h-16 w-16 flex-shrink-0 rounded-lg bg-muted flex flex-col items-center justify-center text-[10px] text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />{progress > 0 && progress < 100 ? `${progress}%` : ""}
            </div>
          )}
        </div>
      )}
      <div className="flex items-end gap-2">
        <input ref={fileRef} type="file" accept="image/*,video/mp4,video/webm,video/quicktime" multiple className="hidden" onChange={pick} />
        <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading || pending.length >= 4} className="p-2 rounded-full hover:bg-muted text-primary disabled:opacity-40" aria-label="Attach photo or video"><ImageIcon className="h-5 w-5" /></button>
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
