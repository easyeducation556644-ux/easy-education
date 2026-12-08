"use client"

import { useEffect, useState } from "react"
import { PlayCircle, X, Video } from "lucide-react"
import { doc, getDoc } from "../lib/cacheV2Firestore"
import { db } from "../lib/firebase"
import { TUTORIAL_VIDEOS_DOC, youtubeIdFromUrl } from "../lib/tutorialVideos"

// Public list of every tutorial video from Admin → Tutorial Videos, in the admin's order.
export default function TutorialVideos() {
  const [videos, setVideos] = useState([])
  const [loading, setLoading] = useState(true)
  const [playing, setPlaying] = useState(null)

  useEffect(() => {
    let active = true
    getDoc(doc(db, ...TUTORIAL_VIDEOS_DOC))
      .then((snapshot) => {
        const saved = snapshot.exists() ? snapshot.data()?.videos : []
        if (active) setVideos(Array.isArray(saved) ? saved.filter((video) => youtubeIdFromUrl(video?.url)) : [])
      })
      .catch(() => {})
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  return (
    <div className="min-h-screen py-8 md:py-12 px-4">
      <div className="mx-auto max-w-5xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="rounded-xl bg-primary/10 p-3 text-primary"><PlayCircle className="h-6 w-6" /></div>
          <div>
            <h1 className="text-2xl md:text-3xl font-bold">Tutorial Videos</h1>
            <p className="text-sm text-muted-foreground">ওয়েবসাইট ব্যবহারের সব টিউটোরিয়াল এক জায়গায়।</p>
          </div>
        </div>

        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((item) => <div key={item} className="aspect-video animate-pulse rounded-xl bg-muted" />)}
          </div>
        ) : videos.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-10 text-center text-muted-foreground">
            <Video className="mx-auto mb-2 h-10 w-10 opacity-60" />
            এখনো কোনো টিউটোরিয়াল ভিডিও নেই।
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {videos.map((video, index) => {
              const id = youtubeIdFromUrl(video.url)
              return (
                <button
                  key={`${video.url}-${index}`}
                  type="button"
                  onClick={() => setPlaying({ id, title: video.title })}
                  className="group overflow-hidden rounded-xl border border-border bg-card text-left transition-shadow hover:shadow-lg"
                >
                  <div className="relative aspect-video bg-muted">
                    <img src={`https://img.youtube.com/vi/${id}/hqdefault.jpg`} alt="" loading="lazy" className="h-full w-full object-cover" />
                    <span className="absolute inset-0 flex items-center justify-center bg-black/25 transition-colors group-hover:bg-black/40">
                      <PlayCircle className="h-12 w-12 text-white drop-shadow" />
                    </span>
                  </div>
                  <p className="p-3 text-sm font-medium leading-snug">{video.title}</p>
                </button>
              )
            })}
          </div>
        )}
      </div>

      {playing && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4" onClick={() => setPlaying(null)}>
          <div className="w-full max-w-3xl" onClick={(event) => event.stopPropagation()}>
            <div className="mb-2 flex items-center justify-between gap-3 text-white">
              <p className="truncate font-medium">{playing.title}</p>
              <button type="button" onClick={() => setPlaying(null)} className="rounded-full bg-white/10 p-2 hover:bg-white/20" aria-label="Close"><X className="h-5 w-5" /></button>
            </div>
            <div className="aspect-video overflow-hidden rounded-xl bg-black">
              <iframe
                src={`https://www.youtube-nocookie.com/embed/${playing.id}?autoplay=1&rel=0&modestbranding=1`}
                title={playing.title}
                className="h-full w-full"
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                allowFullScreen
              />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
