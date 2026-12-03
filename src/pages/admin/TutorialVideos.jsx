"use client"

import { useEffect, useState } from "react"
import { ArrowDown, ArrowUp, Loader2, Plus, Save, Trash2, Video } from "lucide-react"
import { doc, getDocFromServer, setDoc } from "../../lib/cacheV2Firestore"
import { db } from "../../lib/firebase"
import { toast } from "../../hooks/use-toast"
import { TUTORIAL_VIDEOS_DOC, youtubeIdFromUrl } from "../../lib/tutorialVideos"

// Videos saved here (e.g. "how to buy a course") are shown first in the Demo Videos
// section of every course page, before that course's own demo videos.
export default function TutorialVideos() {
  const [videos, setVideos] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [input, setInput] = useState({ title: "", url: "" })

  useEffect(() => {
    getDocFromServer(doc(db, ...TUTORIAL_VIDEOS_DOC))
      .then((snapshot) => {
        const saved = snapshot.exists() ? snapshot.data()?.videos : []
        setVideos(Array.isArray(saved) ? saved.filter((video) => video?.url) : [])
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
    change([...videos, { title, url }])
    setInput({ title: "", url: "" })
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
        videos: videos.map((video) => ({ title: String(video.title).trim(), url: String(video.url).trim() })),
        updatedAt: new Date().toISOString(),
      })
      setDirty(false)
      toast({ title: "Saved", description: "Tutorial videos now show on every course page." })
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
            These videos appear first in “Demo Videos” on every course page, before the course’s own demo videos.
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
                <div className="flex-1 min-w-0">
                  <p className="font-medium truncate">{video.title}</p>
                  <p className="text-xs text-muted-foreground truncate">{video.url}</p>
                </div>
                <div className="flex items-center gap-1">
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
    </div>
  )
}
