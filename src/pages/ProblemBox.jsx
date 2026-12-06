"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { LifeBuoy, ImagePlus, Loader2, Send, X, CheckCircle2 } from "lucide-react"
import { useAuth } from "../contexts/AuthContext"
import { auth } from "../lib/firebase"
import { uploadImageToImgBB } from "../lib/imgbb"
import { toast } from "../hooks/use-toast"
import ImageLightbox from "../components/ImageLightbox"

const MAX_IMAGES = 6

export default function ProblemBox() {
  const { currentUser, userProfile } = useAuth()
  const [courseName, setCourseName] = useState("")
  const [details, setDetails] = useState("")
  const [images, setImages] = useState([])
  const [uploading, setUploading] = useState(false)
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const fileRef = useRef(null)
  const [reports, setReports] = useState([])
  const [lightbox, setLightbox] = useState({ images: [], index: null })

  const loadReports = useCallback(async () => {
    try {
      const token = await auth.currentUser?.getIdToken()
      if (!token) return
      const response = await fetch("/api/version?resource=problem-box", { headers: { Authorization: `Bearer ${token}` } })
      if (!response.ok) return
      const payload = await response.json()
      setReports(Array.isArray(payload.reports) ? payload.reports : [])
    } catch {
      // The history is optional; the form still works without it.
    }
  }, [])

  useEffect(() => { loadReports() }, [loadReports])

  const name = userProfile?.name || currentUser?.displayName || ""
  const email = userProfile?.email || currentUser?.email || ""

  const addImages = async (event) => {
    const files = [...(event.target.files || [])]
    event.target.value = ""
    if (!files.length) return
    const room = MAX_IMAGES - images.length
    if (room <= 0) {
      toast({ variant: "error", title: `সর্বোচ্চ ${MAX_IMAGES}টা ছবি দেওয়া যাবে` })
      return
    }
    setUploading(true)
    const uploaded = []
    for (const file of files.slice(0, room)) {
      try {
        uploaded.push(await uploadImageToImgBB(file))
      } catch (error) {
        toast({ variant: "error", title: "ছবি আপলোড হয়নি", description: error.message })
      }
    }
    setImages((current) => [...current, ...uploaded])
    setUploading(false)
  }

  const submit = async (event) => {
    event.preventDefault()
    if (!courseName.trim() || details.trim().length < 5) return
    setSending(true)
    try {
      const token = await auth.currentUser?.getIdToken()
      const response = await fetch("/api/version?resource=problem-box", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ courseName, details, images }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.error || "পাঠানো যায়নি")
      setSent(true)
      loadReports()
      setCourseName("")
      setDetails("")
      setImages([])
    } catch (error) {
      toast({ variant: "error", title: "পাঠানো যায়নি", description: error.message })
    } finally {
      setSending(false)
    }
  }

  const fieldClass = "w-full px-4 py-2.5 bg-input border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary text-sm"

  return (
    <div className="min-h-screen py-8 md:py-12 px-4">
      <div className="mx-auto max-w-2xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="rounded-xl bg-primary/10 p-3 text-primary"><LifeBuoy className="h-6 w-6" /></div>
          <div>
            <h1 className="text-2xl md:text-3xl font-bold">Problem Box</h1>
            <p className="text-sm text-muted-foreground">কোনো সমস্যা হলে এখানে জানাও, আমরা দেখে সমাধান করে দেব।</p>
          </div>
        </div>

        {sent ? (
          <div className="rounded-xl border border-border bg-card p-8 text-center space-y-3">
            <CheckCircle2 className="mx-auto h-12 w-12 text-green-500" />
            <h2 className="text-xl font-semibold">তোমার সমস্যা পাঠানো হয়েছে</h2>
            <p className="text-sm text-muted-foreground">আমরা খুব দ্রুত দেখে তোমার সাথে যোগাযোগ করব।</p>
            <button type="button" onClick={() => setSent(false)} className="mt-2 rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground">আরেকটা সমস্যা জানাও</button>
          </div>
        ) : (
          <form onSubmit={submit} className="rounded-xl border border-border bg-card p-5 md:p-6 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium">Name</span>
                <input value={name} readOnly className={`${fieldClass} opacity-80`} />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium">Gmail</span>
                <input value={email} readOnly className={`${fieldClass} opacity-80`} />
              </label>
            </div>

            <label className="block">
              <span className="mb-1.5 block text-sm font-medium">Course Name</span>
              <input value={courseName} onChange={(event) => setCourseName(event.target.value)} required maxLength={200} placeholder="যেমন: HSC 27 ACS FRB" className={fieldClass} />
            </label>

            <label className="block">
              <span className="mb-1.5 block text-sm font-medium">Problem Details</span>
              <textarea value={details} onChange={(event) => setDetails(event.target.value)} required minLength={5} maxLength={4000} rows={7} placeholder="তোমার সমস্যাটা পুরোটা খুলে লেখো..." className={`${fieldClass} resize-y`} />
            </label>

            <div>
              <span className="mb-1.5 block text-sm font-medium">Images <span className="text-xs text-muted-foreground">(ঐচ্ছিক, সর্বোচ্চ {MAX_IMAGES}টা)</span></span>
              <div className="flex flex-wrap gap-3">
                {images.map((url) => (
                  <div key={url} className="relative h-20 w-20 overflow-hidden rounded-lg border border-border">
                    <img src={url} alt="Uploaded" className="h-full w-full object-cover" />
                    <button type="button" onClick={() => setImages((current) => current.filter((item) => item !== url))} className="absolute right-0.5 top-0.5 rounded-full bg-black/70 p-0.5 text-white" aria-label="Remove image"><X className="h-3.5 w-3.5" /></button>
                  </div>
                ))}
                {images.length < MAX_IMAGES && (
                  <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading} className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border text-xs text-muted-foreground hover:bg-muted disabled:opacity-60">
                    {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <ImagePlus className="h-5 w-5" />}
                    {uploading ? "Uploading" : "Add"}
                  </button>
                )}
              </div>
              <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={addImages} />
            </div>

            <button type="submit" disabled={sending || uploading || !courseName.trim() || details.trim().length < 5} className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-3 font-medium text-primary-foreground disabled:opacity-50">
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {sending ? "Sending..." : "Send"}
            </button>
          </form>
        )}

        {reports.length > 0 && (
          <div className="mt-8">
            <h2 className="mb-3 text-lg font-semibold">আগের Problem গুলো</h2>
            <div className="space-y-3">
              {reports.map((report) => (
                <div key={report.id} className="rounded-xl border border-border bg-card p-4">
                  <div className="mb-1 flex items-start justify-between gap-2">
                    <p className="font-medium">{report.courseName}</p>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${report.solved ? "bg-green-500/10 text-green-500" : "bg-yellow-500/10 text-yellow-500"}`}>{report.solved ? "Solved" : "Pending"}</span>
                  </div>
                  {report.createdAt > 0 && <p className="mb-2 text-xs text-muted-foreground">{new Date(report.createdAt).toLocaleString()}</p>}
                  <p className="whitespace-pre-wrap break-words text-sm">{report.details}</p>
                  {report.images.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {report.images.map((url, index) => (
                        <button key={url} type="button" onClick={() => setLightbox({ images: report.images, index })} className="h-16 w-16 overflow-hidden rounded-lg border border-border">
                          <img src={url} alt="Problem screenshot" className="h-full w-full object-cover" loading="lazy" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
        <ImageLightbox images={lightbox.images} index={lightbox.index} onIndexChange={(index) => setLightbox((current) => ({ ...current, index }))} onClose={() => setLightbox({ images: [], index: null })} />
      </div>
    </div>
  )
}
