"use client"

import { useEffect, useState } from "react"
import { Loader2, Send } from "lucide-react"
import { doc, getDocFromServer, setDoc } from "../../lib/cacheV2Firestore"
import { db, auth } from "../../lib/firebase"
import { toast } from "../../hooks/use-toast"

// Every new order (paid, free, admin grant) is sent to Telegram. Chat IDs set here win over the server defaults.
export default function TelegramOrderSetting() {
  const [enabled, setEnabled] = useState(true)
  const [chatIds, setChatIds] = useState("")
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)

  useEffect(() => {
    getDocFromServer(doc(db, "settings", "telegramOrders"))
      .then((snapshot) => {
        if (!snapshot.exists()) return
        setEnabled(snapshot.data().enabled !== false)
        setChatIds(snapshot.data().chatIds || "")
      })
      .catch((error) => console.error("Could not load Telegram order settings:", error))
  }, [])

  const save = async () => {
    setSaving(true)
    try {
      await setDoc(doc(db, "settings", "telegramOrders"), { enabled, chatIds: chatIds.trim() })
      toast({ title: "Saved", description: "Telegram order messages updated." })
    } catch (error) {
      toast({ variant: "error", title: "Could not save", description: error.message })
    } finally {
      setSaving(false)
    }
  }

  const sendTest = async () => {
    setTesting(true)
    try {
      const token = await auth.currentUser?.getIdToken()
      const response = await fetch("/api/version?resource=telegram-order-test", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(result.error || "Request failed")
      if (result.sent > 0) {
        toast({ title: "Test message sent", description: `Delivered to ${result.sent} of ${result.total} chat(s).` })
      } else {
        toast({ variant: "error", title: "Not sent", description: result.reason || (result.errors || []).join(" | ") || "Telegram did not accept it." })
      }
    } catch (error) {
      toast({ variant: "error", title: "Test failed", description: error.message })
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="bg-card border border-border rounded-xl p-4 sm:p-6 space-y-3">
      <div>
        <h2 className="text-lg font-semibold flex items-center gap-2"><Send className="w-5 h-5 text-sky-500" /> Telegram order messages</h2>
        <p className="text-sm text-muted-foreground">Every new order (paid, free or admin grant) is sent to Telegram with Order ID, student, course, amount, coupon and time.</p>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
        Send order messages
      </label>
      <div>
        <label className="block text-sm font-medium mb-1">Chat / group / channel IDs</label>
        <input value={chatIds} onChange={(event) => setChatIds(event.target.value)} placeholder="e.g. -1001234567890, 123456789 (empty = admin IDs set on the server)" className="w-full px-3 py-2 bg-background border border-border rounded-lg text-sm" />
        <p className="mt-1 text-xs text-muted-foreground">Separate several IDs with commas. For a group or channel, add the bot there as an admin first.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={save} disabled={saving} className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm disabled:opacity-50">{saving ? "Saving..." : "Save"}</button>
        <button type="button" onClick={sendTest} disabled={testing} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border text-sm hover:bg-muted disabled:opacity-50">
          {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          Send test message
        </button>
      </div>
      <p className="text-xs text-muted-foreground">Save first, then send a test (it uses the saved IDs).</p>
    </div>
  )
}
