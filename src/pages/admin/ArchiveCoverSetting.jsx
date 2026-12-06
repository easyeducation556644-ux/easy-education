"use client"

import { useEffect, useState } from "react"
import { Archive, Loader2, Upload } from "lucide-react"
import { doc, getDocFromServer, setDoc } from "../../lib/cacheV2Firestore"
import { db } from "../../lib/firebase"
import { uploadImageToImgBB } from "../../lib/imgbb"
import { toast } from "../../hooks/use-toast"
import { ARCHIVE_COVER_DOC } from "../../lib/archiveCover"

// One image for the "Archive" card of every course (students see it on each course's folder page).
export default function ArchiveCoverSetting() {
  const [saved, setSaved] = useState("")
  const [value, setValue] = useState("")
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)

  useEffect(() => {
    getDocFromServer(doc(db, ...ARCHIVE_COVER_DOC))
      .then((snapshot) => {
        const url = snapshot.exists() ? snapshot.data()?.imageUrl || "" : ""
        setSaved(url)
        setValue(url)
      })
      .catch((error) => console.error("Could not load archive cover:", error))
  }, [])

  const save = async (url) => {
    setSaving(true)
    try {
      await setDoc(doc(db, ...ARCHIVE_COVER_DOC), { imageUrl: url.trim() })
      setSaved(url.trim())
      setValue(url.trim())
      toast({ title: "Archive image saved", description: "It now shows on the Archive card of every course." })
    } catch (error) {
      toast({ variant: "error", title: "Could not save", description: error.message })
    } finally {
      setSaving(false)
    }
  }

  const upload = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    setUploading(true)
    try {
      setValue(await uploadImageToImgBB(file))
    } catch (error) {
      toast({ variant: "error", title: "Upload failed", description: error.message })
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="bg-card border border-border rounded-xl p-4 sm:p-6 space-y-3">
      <div>
        <h2 className="text-lg font-semibold flex items-center gap-2"><Archive className="w-5 h-5 text-orange-500" /> Archive card image</h2>
        <p className="text-sm text-muted-foreground">Set once here. The same image is used on the Archive card in every course (16:9).</p>
      </div>
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="w-full sm:w-56 shrink-0 aspect-video rounded-lg overflow-hidden bg-muted flex items-center justify-center border border-border">
          {value ? <img src={value} alt="Archive cover" className="w-full h-full object-cover" /> : <Archive className="w-8 h-8 text-muted-foreground" />}
        </div>
        <div className="flex-1 space-y-2">
          <input value={value} onChange={(event) => setValue(event.target.value)} placeholder="https://... image link" className="w-full px-3 py-2 bg-background border border-border rounded-lg text-sm" />
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-muted hover:bg-muted/80 text-sm cursor-pointer">
              {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
              Upload image
              <input type="file" accept="image/*" className="hidden" onChange={upload} disabled={uploading} />
            </label>
            <button type="button" onClick={() => save(value)} disabled={saving || value.trim() === saved} className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm disabled:opacity-50">{saving ? "Saving..." : "Save"}</button>
            {saved && <button type="button" onClick={() => save("")} disabled={saving} className="px-3 py-2 rounded-lg border border-border text-sm hover:bg-muted">Remove</button>}
          </div>
        </div>
      </div>
    </div>
  )
}
