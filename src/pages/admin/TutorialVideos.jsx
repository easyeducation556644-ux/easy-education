"use client"

import { useEffect, useState } from "react"
import { ArrowDown, ArrowUp, Check, Loader2, Pencil, Plus, Save, Trash2, Video, X } from "lucide-react"
import { collection, doc, getDocFromServer, getDocs, setDoc, updateDoc } from "../../lib/cacheV2Firestore"
import { db } from "../../lib/firebase"
import { toast } from "../../hooks/use-toast"
import { TUTORIAL_VIDEOS_DOC, youtubeIdFromUrl } from "../../lib/tutorialVideos"

// Videos saved here (e.g. "how to buy a course") are shown first in the Demo Videos
// section of every course page, before that course's own demo videos.
function CourseDemoCleanup() {
  const [scanning, setScanning] = useState(false)
  const [found, setFound] = useState(null)
  const [confirming, setConfirming] = useState(false)
  const [progress, setProgress] = useState(null)

  const scan = async () => {
    setScanning(true)
    setConfirming(false)
    try {
      const snapshot = await getDocs(collection(db, "courses"))
      const withDemo = snapshot.docs
        .map((item) => ({ id: item.id, title: item.data().title || "", demoVideos: item.data().demoVideos }))
        .filter((item) => Array.isArray(item.demoVideos) && item.demoVideos.length > 0)
      setFound({ total: snapshot.size, withDemo })
    } catch (error) {
      toast({ variant: "error", title: "Scan failed", description: error.message })
    } finally {
      setScanning(false)
    }
  }

  const clearAll = async () => {
    if (!found?.withDemo?.length) return
    // Save a backup file first so nothing is lost for good.
    const blob = new Blob([JSON.stringify(found.withDemo, null, 2)], { type: "application/json" })
    const link = document.createElement("a")
    link.href = URL.createObjectURL(blob)
    link.download = `course-demo-videos-backup-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(link.href)

    let done = 0
    let failed = 0
    setProgress({ done, failed, total: found.withDemo.length })
    for (const course of found.withDemo) {
      try {
        await updateDoc(doc(db, "courses", course.id), { demoVideos: [] })
        done += 1
      } catch (error) {
        console.error("Failed to clear demo videos:", course.id, error)
        failed += 1
      }
      setProgress({ done, failed, total: found.withDemo.length })
    }
    setConfirming(false)
    toast({ title: "Demo videos removed", description: `${done} course(s) cleared${failed ? `, ${failed} failed` : ""}.` })
    scan()
  }

  return (
    <div className="mt-8 rounded-xl border border-border bg-card p-4 space-y-3">
      <div>
        <h2 className="font-semibold">Remove old per-course demo videos</h2>
        <p className="text-xs text-muted-foreground">
          Clears the Demo Videos added inside individual courses, so only the videos above show on every course. A backup file is downloaded first.
        </p>
      </div>
      <button onClick={scan} disabled={scanning} className="px-3 py-2 rounded-lg border border-border text-sm hover:bg-muted disabled:opacity-50">
        {scanning ? "Scanning..." : "Scan courses"}
      </button>
      {found && (
        <div className="space-y-2">
          <p className="text-sm">{found.withDemo.length} of {found.total} courses have their own demo videos.</p>
          {found.withDemo.length > 0 && !confirming && (
            <button onClick={() => setConfirming(true)} className="px-3 py-2 rounded-lg bg-red-600 text-white text-sm hover:bg-red-700">
              Remove from all {found.withDemo.length} courses
            </button>
          )}
          {confirming && (
            <div className="flex items-center gap-2">
              <button onClick={clearAll} disabled={!!progress && progress.done + progress.failed < progress.total} className="px-3 py-2 rounded-lg bg-red-600 text-white text-sm hover:bg-red-700 disabled:opacity-50">
                Yes, remove them now
              </button>
              <button onClick={() => setConfirming(false)} className="px-3 py-2 rounded-lg border border-border text-sm hover:bg-muted">Cancel</button>
            </div>
          )}
          {progress && <p className="text-xs text-muted-foreground">{progress.done + progress.failed} / {progress.total} done{progress.failed ? `, ${progress.failed} failed` : ""}</p>}
        </div>
      )}
    </div>
  )
}

export default function TutorialVideos() {
  const [videos, setVideos] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [input, setInput] = useState({ title: "", url: "", showInCourse: false })
  const [editingIndex, setEditingIndex] = useState(null)
  const [draft, setDraft] = useState({ title: "", url: "", showInCourse: false })

  useEffect(() => {
    getDocFromServer(doc(db, ...TUTORIAL_VIDEOS_DOC))
      .then((snapshot) => {
        const saved = snapshot.exists() ? snapshot.data()?.videos : []
        setVideos(Array.isArray(saved) ? saved.filter((video) => video?.url).map((video) => ({ ...video, showInCourse: video.showInCourse !== false })) : [])
      })
      .catch((error) => {
        console.error("Failed to load tutorial videos:", error)
        toast({ variant: "error", title: "Error", description: "Could not load tutorial videos." })
      })
      .finally(() => setLoading(false))
  }, [])

  const change = (next) => {
    setVideos(next)
    setDirty(true)
  }

  const addVideo = (event) => {
    event.preventDefault()
    const title = input.title.trim()
    const url = input.url.trim()
    if (!title || !url) {
      toast({ variant: "error", title: "Missing info", description: "Give the video a title and a YouTube link." })
      return
    }
    if (!youtubeIdFromUrl(url)) {
      toast({ variant: "error", title: "Invalid link", description: "Use a YouTube video link." })
      return
    }
    change([...videos, { title, url, showInCourse: input.showInCourse }])
    setInput({ title: "", url: "", showInCourse: false })
  }

  const startEdit = (index) => {
    setEditingIndex(index)
    setDraft({ title: videos[index].title || "", url: videos[index].url || "", showInCourse: videos[index].showInCourse !== false })
  }

  const applyEdit = () => {
    const title = draft.title.trim()
    const url = draft.url.trim()
    if (!title || !youtubeIdFromUrl(url)) {
      toast({ variant: "error", title: "Check the fields", description: "Give a title and a valid YouTube link." })
      return
    }
    change(videos.map((video, i) => (i === editingIndex ? { ...video, title, url, showInCourse: draft.showInCourse } : video)))
    setEditingIndex(null)
  }

  const move = (index, delta) => {
    const target = index + delta
    if (target < 0 || target >= videos.length) return
    const next = [...videos]
    ;[next[index], next[target]] = [next[target], next[index]]
    change(next)
  }

  const save = async () => {
    setSaving(true)
    try {
      await setDoc(doc(db, ...TUTORIAL_VIDEOS_DOC), {
        videos: videos.map((video) => ({ title: String(video.title).trim(), url: String(video.url).trim(), showInCourse: video.showInCourse !== false })),
        updatedAt: new Date().toISOString(),
      })
      setDirty(false)
      toast({ title: "Saved", description: "Tutorial videos updated." })
    } catch (error) {
      console.error("Failed to save tutorial videos:", error)
      toast({ variant: "error", title: "Save failed", description: error.message || "Please try again." })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Tutorial Videos</h1>
          <p className="text-sm text-muted-foreground">
            All videos show on the website’s Tutorial Videos page. Only the ones marked “Show on course pages” (e.g. how to buy) also appear on every course page.
          </p>
        </div>
        <button
          onClick={save}
          disabled={saving || !dirty}
          className="flex items-center justify-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:opacity-90 disabled:opacity-50"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          Save changes
        </button>
      </div>

      <form onSubmit={addVideo} className="bg-card border border-border rounded-xl p-4 grid gap-3 md:grid-cols-[1fr_1.4fr_auto] items-end">
        <label className="block">
          <span className="block text-sm font-medium mb-1">Title</span>
          <input
            value={input.title}
            onChange={(event) => setInput((current) => ({ ...current, title: event.target.value }))}
            placeholder="কিভাবে কোর্স কিনবে"
            className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
          />
        </label>
        <label className="block">
          <span className="block text-sm font-medium mb-1">YouTube link</span>
          <input
            value={input.url}
            onChange={(event) => setInput((current) => ({ ...current, url: event.target.value }))}
            placeholder="https://youtu.be/..."
            className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
          />
        </label>
        <label className="flex items-center gap-2 text-sm md:col-span-3">
          <input type="checkbox" checked={input.showInCourse} onChange={(event) => setInput((current) => ({ ...current, showInCourse: event.target.checked }))} />
          Also show on course pages (use for “how to buy”)
        </label>
        <button type="submit" className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-primary/10 text-primary hover:bg-primary/20">
          <Plus className="w-4 h-4" />
          Add
        </button>
      </form>

      {loading ? (
        <div className="flex items-center gap-2 text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</div>
      ) : videos.length === 0 ? (
        <div className="border border-dashed border-border rounded-xl p-8 text-center text-muted-foreground">
          <Video className="w-10 h-10 mx-auto mb-2 opacity-60" />
          No tutorial videos yet.
        </div>
      ) : (
        <div className="grid gap-3">
          {videos.map((video, index) => {
            const id = youtubeIdFromUrl(video.url)
            return (
              <div key={`${video.url}-${index}`} className="bg-card border border-border rounded-xl p-3 flex items-center gap-3">
                <div className="w-32 aspect-video rounded-md overflow-hidden bg-muted flex-shrink-0">
                  {id ? <img src={`https://img.youtube.com/vi/${id}/mqdefault.jpg`} alt="" className="w-full h-full object-cover" /> : null}
                </div>
                {editingIndex === index ? (
                  <div className="flex-1 min-w-0 space-y-2">
                    <input value={draft.title} onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))} placeholder="Title" className="w-full px-3 py-1.5 bg-background border border-border rounded-lg text-sm" />
                    <input value={draft.url} onChange={(event) => setDraft((current) => ({ ...current, url: event.target.value }))} placeholder="YouTube link" className="w-full px-3 py-1.5 bg-background border border-border rounded-lg text-sm" />
                    <label className="flex items-center gap-2 text-xs">
                      <input type="checkbox" checked={draft.showInCourse} onChange={(event) => setDraft((current) => ({ ...current, showInCourse: event.target.checked }))} />
                      Show on course pages
                    </label>
                    <div className="flex gap-2">
                      <button onClick={applyEdit} className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs"><Check className="w-3.5 h-3.5" />Done</button>
                      <button onClick={() => setEditingIndex(null)} className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border text-xs"><X className="w-3.5 h-3.5" />Cancel</button>
                    </div>
                  </div>
                ) : (
                <div className="flex-1 min-w-0">
                  <p className="font-medium truncate">{video.title}</p>
                  <p className="text-xs text-muted-foreground truncate">{video.url}</p>
                  <span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] ${video.showInCourse !== false ? "bg-green-500/10 text-green-500" : "bg-muted text-muted-foreground"}`}>
                    {video.showInCourse !== false ? "Tutorial page + course pages" : "Tutorial page only"}
                  </span>
                </div>
                )}
                <div className="flex items-center gap-1">
                  <button onClick={() => startEdit(index)} className="p-2 rounded-md hover:bg-muted" title="Edit">
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button onClick={() => move(index, -1)} disabled={index === 0} className="p-2 rounded-md hover:bg-muted disabled:opacity-30" title="Move up">
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button onClick={() => move(index, 1)} disabled={index === videos.length - 1} className="p-2 rounded-md hover:bg-muted disabled:opacity-30" title="Move down">
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button onClick={() => change(videos.filter((_, i) => i !== index))} className="p-2 rounded-md text-red-600 hover:bg-red-500/10" title="Remove">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
      <CourseDemoCleanup />
    </div>
  )
}
