"use client"

import { useEffect, useState } from "react"
import { ArrowDown, ArrowUp, Loader2, PanelBottom, Plus, RotateCcw, Save, Trash2 } from "lucide-react"
import { doc, getDocFromServer, setDoc } from "../../lib/cacheV2Firestore"
import { db } from "../../lib/firebase"
import { toast } from "../../hooks/use-toast"
import RichTextField from "../../components/RichTextField"
import {
  DEFAULT_FOOTER,
  FOOTER_DOC,
  FOOTER_LINK_TYPES,
  normalizeFooter,
  writeCachedFooter,
} from "../../lib/footerSettings"

const inputClass =
  "w-full px-3 py-2 bg-background border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"

const URL_HINTS = {
  email: "name@example.com",
  phone: "+8801XXXXXXXXX",
  telegram: "https://t.me/username",
  whatsapp: "+8801XXXXXXXXX বা https://wa.me/...",
  youtube: "https://youtube.com/@channel",
  facebook: "https://facebook.com/page",
  link: "https://...",
}

function LinkListEditor({ title, description, links, onChange }) {
  const update = (index, patch) => onChange(links.map((link, i) => (i === index ? { ...link, ...patch } : link)))
  const move = (index, delta) => {
    const target = index + delta
    if (target < 0 || target >= links.length) return
    const next = [...links]
    ;[next[index], next[target]] = [next[target], next[index]]
    onChange(next)
  }

  return (
    <section className="bg-card border border-border rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">{title}</h2>
          <p className="text-xs text-muted-foreground">{description}</p>
        </div>
        <button
          type="button"
          onClick={() => onChange([...links, { type: "link", label: "", url: "" }])}
          className="flex items-center gap-1.5 px-3 py-1.5 text-sm border border-border rounded-lg hover:bg-muted"
        >
          <Plus className="w-4 h-4" /> Add
        </button>
      </div>

      {links.length === 0 && (
        <p className="text-sm text-muted-foreground py-3 text-center">কোনো লিংক নেই — এই অংশটা Footer-এ লুকানো থাকবে।</p>
      )}

      {links.map((link, index) => (
        <div
          key={index}
          className="grid gap-2 md:grid-cols-[140px_1fr_1.4fr_auto] items-center p-3 rounded-lg bg-muted/40 border border-border"
        >
          <select value={link.type} onChange={(e) => update(index, { type: e.target.value })} className={inputClass}>
            {FOOTER_LINK_TYPES.map((type) => (
              <option key={type.value} value={type.value}>
                {type.label}
              </option>
            ))}
          </select>
          <input
            value={link.label}
            onChange={(e) => update(index, { label: e.target.value })}
            placeholder="যে লেখা দেখাবে (যেমন Support ID)"
            className={inputClass}
          />
          <input
            value={link.url}
            onChange={(e) => update(index, { url: e.target.value })}
            placeholder={URL_HINTS[link.type] || URL_HINTS.link}
            className={inputClass}
          />
          <div className="flex items-center gap-1 justify-end">
            <button type="button" onClick={() => move(index, -1)} disabled={index === 0} className="p-2 rounded-lg hover:bg-muted disabled:opacity-30" aria-label="Move up">
              <ArrowUp className="w-4 h-4" />
            </button>
            <button type="button" onClick={() => move(index, 1)} disabled={index === links.length - 1} className="p-2 rounded-lg hover:bg-muted disabled:opacity-30" aria-label="Move down">
              <ArrowDown className="w-4 h-4" />
            </button>
            <button type="button" onClick={() => onChange(links.filter((_, i) => i !== index))} className="p-2 rounded-lg text-red-500 hover:bg-red-500/10" aria-label="Remove">
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      ))}
    </section>
  )
}

// Everything in the site footer except Quick Links is edited here and saved to settings/footer.
export default function FooterSettings() {
  const [footer, setFooter] = useState(DEFAULT_FOOTER)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    getDocFromServer(doc(db, ...FOOTER_DOC))
      .then((snapshot) => {
        if (snapshot.exists()) setFooter(normalizeFooter(snapshot.data()))
      })
      .catch((error) => {
        console.error("Failed to load footer settings:", error)
        toast({ variant: "error", title: "Error", description: "Footer settings লোড হয়নি।" })
      })
      .finally(() => setLoading(false))
  }, [])

  const save = async () => {
    setSaving(true)
    try {
      const clean = normalizeFooter({
        ...footer,
        brandName: footer.brandName.trim(),
        tagline: footer.tagline.trim(),
        copyright: footer.copyright.trim(),
        contacts: footer.contacts.filter((link) => link.url.trim() || link.label.trim()),
        socials: footer.socials.filter((link) => link.url.trim() || link.label.trim()),
      })
      await setDoc(doc(db, ...FOOTER_DOC), { ...clean, updatedAt: new Date().toISOString() })
      writeCachedFooter(clean)
      setFooter(clean)
      toast({ title: "Saved", description: "Footer আপডেট হয়েছে।" })
    } catch (error) {
      console.error("Failed to save footer settings:", error)
      toast({ variant: "error", title: "Save failed", description: error.message || "আবার চেষ্টা করুন।" })
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <PanelBottom className="w-6 h-6 text-primary" /> Footer
          </h1>
          <p className="text-sm text-muted-foreground">ওয়েবসাইটের নিচের অংশের লেখা আর লিংকগুলো এখান থেকে বদলান।</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setFooter(DEFAULT_FOOTER)}
            className="flex items-center justify-center gap-2 px-3 py-2 border border-border rounded-lg hover:bg-muted text-sm"
          >
            <RotateCcw className="w-4 h-4" /> Default
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="flex items-center justify-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:opacity-90 disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save
          </button>
        </div>
      </div>

      <section className="bg-card border border-border rounded-xl p-4 grid gap-4">
        <div>
          <span className="block text-sm font-medium mb-1">নাম (বড় করে লেখা)</span>
          <RichTextField
            value={footer.brandName}
            onChange={(brandName) => setFooter((current) => ({ ...current, brandName }))}
            placeholder="Easy Education"
          />
          <p className="text-xs text-muted-foreground mt-1">কোনো ফরম্যাট না দিলে আগের মতো রঙিন (গ্রেডিয়েন্ট) নাম দেখাবে।</p>
        </div>
        <div>
          <span className="block text-sm font-medium mb-1">নামের নিচের ছোট বর্ণনা</span>
          <RichTextField
            value={footer.tagline}
            onChange={(tagline) => setFooter((current) => ({ ...current, tagline }))}
            placeholder="এক-দুই লাইনের বর্ণনা"
            minHeight={64}
          />
        </div>
        <label className="block">
          <span className="block text-sm font-medium mb-1">কপিরাইট লেখা (একদম নিচে)</span>
          <input value={footer.copyright} onChange={(e) => setFooter({ ...footer, copyright: e.target.value })} className={inputClass} />
        </label>
      </section>

      <LinkListEditor
        title="Contact"
        description="ইমেইল, ফোন, টেলিগ্রাম সাপোর্ট ইত্যাদি।"
        links={footer.contacts}
        onChange={(contacts) => setFooter({ ...footer, contacts })}
      />
      <LinkListEditor
        title="Follow Us"
        description="YouTube, Facebook বা অন্য সোশ্যাল লিংক।"
        links={footer.socials}
        onChange={(socials) => setFooter({ ...footer, socials })}
      />
    </div>
  )
}
