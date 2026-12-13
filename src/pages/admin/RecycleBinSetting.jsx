"use client"

import { useCallback, useEffect, useState } from "react"
import { Loader2, RotateCcw, Trash2 } from "lucide-react"
import { auth } from "../../lib/firebase"
import { toast } from "../../hooks/use-toast"

async function callBin(method, body) {
  const token = await auth.currentUser?.getIdToken()
  const response = await fetch("/api/version?resource=recycle-bin", {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: method === "POST" ? JSON.stringify(body) : undefined,
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.error || "Request failed")
  return result
}

const formatDate = (ms) =>
  ms ? new Date(ms).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—"

// Classes removed from the Classes page wait here until an admin restores or erases them.
export default function RecycleBinSetting() {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState("")

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setItems((await callBin("GET")).items || [])
    } catch (error) {
      toast({ variant: "error", title: "Could not load Recycle Bin", description: error.message })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const run = async (id, body, message) => {
    setBusyId(id)
    try {
      await callBin("POST", body)
      toast({ title: message })
      await load()
    } catch (error) {
      toast({ variant: "error", title: "Failed", description: error.message })
    } finally {
      setBusyId("")
    }
  }

  const purge = (item) => {
    if (window.confirm(`Delete "${item.title || "this class"}" forever? This cannot be undone.`)) {
      run(item.id, { action: "purge", id: item.id }, "Deleted permanently")
    }
  }

  const emptyAll = () => {
    if (window.confirm("Delete everything in the Recycle Bin forever? This cannot be undone.")) {
      run("all", { action: "empty" }, "Recycle Bin emptied")
    }
  }

  return (
    <div className="bg-card border border-border rounded-xl p-5 mt-6">
      <div className="flex items-center justify-between gap-3 mb-1">
        <h2 className="text-lg font-bold flex items-center gap-2"><Trash2 className="w-5 h-5" /> Recycle Bin</h2>
        {items.length > 0 && (
          <button onClick={emptyAll} disabled={busyId === "all"} className="px-3 py-1.5 text-xs bg-red-500/10 text-red-500 rounded-lg disabled:opacity-50">Empty bin</button>
        )}
      </div>
      <p className="text-sm text-muted-foreground mb-4">Classes removed by admins are kept here. Restore puts a class back in its course exactly as it was.</p>

      {loading ? (
        <div className="py-6 flex justify-center"><Loader2 className="w-5 h-5 animate-spin" /></div>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground py-4 text-center">The Recycle Bin is empty.</p>
      ) : (
        <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
          {items.map((item) => (
            <div key={item.id} className="border border-border rounded-lg p-3 flex flex-col sm:flex-row sm:items-center gap-3">
              <div className="flex-1 min-w-0">
                <p className="font-medium text-sm truncate">{item.title || "Untitled class"}</p>
                <p className="text-xs text-muted-foreground truncate">{item.courseTitle || "Unknown course"}</p>
                <p className="text-xs text-muted-foreground">Removed by {item.deletedByName || item.deletedByEmail || "an admin"} · {formatDate(item.deletedAt)}</p>
              </div>
              <div className="flex gap-2">
                <button onClick={() => run(item.id, { action: "restore", id: item.id }, "Class restored")} disabled={busyId === item.id} className="px-3 py-1.5 text-xs bg-primary/10 text-primary rounded-lg flex items-center gap-1 disabled:opacity-50">
                  <RotateCcw className="w-3.5 h-3.5" /> Restore
                </button>
                <button onClick={() => purge(item)} disabled={busyId === item.id} className="px-3 py-1.5 text-xs bg-red-500/10 text-red-500 rounded-lg disabled:opacity-50">Delete forever</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
