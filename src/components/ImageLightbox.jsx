"use client"

import { useEffect } from "react"
import { ChevronLeft, ChevronRight, X } from "lucide-react"

// Full-screen image viewer with next / previous arrows (also ← → and Esc on the keyboard).
export default function ImageLightbox({ images, index, onIndexChange, onClose }) {
  const count = images.length
  const go = (step) => onIndexChange((index + step + count) % count)

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") onClose()
      else if (event.key === "ArrowRight" && count > 1) onIndexChange((index + 1) % count)
      else if (event.key === "ArrowLeft" && count > 1) onIndexChange((index - 1 + count) % count)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [index, count, onClose, onIndexChange])

  if (index == null || !images[index]) return null

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 p-4" onClick={onClose}>
      <button type="button" onClick={onClose} className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20" aria-label="Close"><X className="h-5 w-5" /></button>
      {count > 1 && (
        <button type="button" onClick={(event) => { event.stopPropagation(); go(-1) }} className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-3 text-white hover:bg-white/20" aria-label="Previous image"><ChevronLeft className="h-6 w-6" /></button>
      )}
      <img src={images[index]} alt={`Image ${index + 1}`} onClick={(event) => event.stopPropagation()} className="max-h-[88vh] max-w-[92vw] rounded-lg object-contain" />
      {count > 1 && (
        <button type="button" onClick={(event) => { event.stopPropagation(); go(1) }} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-3 text-white hover:bg-white/20" aria-label="Next image"><ChevronRight className="h-6 w-6" /></button>
      )}
      {count > 1 && <span className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-sm text-white">{index + 1} / {count}</span>}
    </div>
  )
}
