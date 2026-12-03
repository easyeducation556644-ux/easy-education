"use client"

import { useEffect, useMemo, useState } from "react"
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderPlus,
  FolderTree,
  Loader2,
  Pencil,
  Plus,
  Save,
  Trash2,
  Wand2,
  X,
} from "lucide-react"
import { collection, getDocs, query, where } from "../../lib/cacheV2Firestore"
import { db } from "../../lib/firebase"
import { useAuth } from "../../contexts/AuthContext"
import { toast } from "../../hooks/use-toast"
import ConfirmDialog from "../../components/ConfirmDialog"
import { isFullAdmin } from "../../lib/adminPermissions"
import {
  buildLegacyFolderTree,
  classFolderId,
  getCourseFolders,
  mergeFolderTree,
  cleanPresetTree,
  countTreeFolders,
  courseUsesFolders,
  loadFolderPresets,
  migrateCourseToFolders,
  newPresetId,
  saveFolderPresets,
} from "../../lib/classFolders"

const newNodeKey = () => `n_${Math.random().toString(36).slice(2, 10)}`

// Editor nodes carry a local key so React can track rows while typing.
const withKeys = (nodes) =>
  (Array.isArray(nodes) ? nodes : []).map((node) => ({
    key: newNodeKey(),
    title: node.title || "",
    imageUrl: node.imageUrl || "",
    children: withKeys(node.children),
    open: true,
  }))

const updateNode = (nodes, key, change) =>
  nodes.map((node) => {
    if (node.key === key) return change(node)
    return { ...node, children: updateNode(node.children, key, change) }
  })

const removeNode = (nodes, key) =>
  nodes.filter((node) => node.key !== key).map((node) => ({ ...node, children: removeNode(node.children, key) }))

const linesToNodes = (text) =>
  String(text || "")
    .split(/\r?\n|,/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((title) => ({ key: newNodeKey(), title, imageUrl: "", children: [], open: true }))

function TreeRows({ nodes, depth, onChange, onRemove, onAddChildren }) {
  return nodes.map((node) => (
    <div key={node.key}>
      <div className="flex items-center gap-2 py-1" style={{ paddingLeft: depth * 20 }}>
        <button
          type="button"
          onClick={() => onChange(node.key, (item) => ({ ...item, open: !item.open }))}
          className={`w-5 h-5 flex items-center justify-center text-muted-foreground ${node.children.length ? "" : "invisible"}`}
          aria-label={node.open ? "Collapse" : "Expand"}
        >
          {node.open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        </button>
        <Folder className="w-4 h-4 text-primary flex-shrink-0" />
        <input
          value={node.title}
          onChange={(event) => onChange(node.key, (item) => ({ ...item, title: event.target.value }))}
          placeholder="Folder name"
          className="flex-1 min-w-0 px-2 py-1.5 bg-background border border-border rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-primary"
        />
        <button
          type="button"
          onClick={() => onAddChildren(node.key)}
          className="flex items-center gap-1 px-2 py-1.5 text-xs rounded-md bg-primary/10 text-primary hover:bg-primary/20 whitespace-nowrap"
          title="Add folders inside"
        >
          <FolderPlus className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Inside</span>
        </button>
        <button
          type="button"
          onClick={() => onRemove(node.key)}
          className="p-1.5 rounded-md text-muted-foreground hover:text-red-600 hover:bg-red-500/10"
          title="Remove folder"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      {node.open && node.children.length > 0 && (
        <TreeRows nodes={node.children} depth={depth + 1} onChange={onChange} onRemove={onRemove} onAddChildren={onAddChildren} />
      )}
    </div>
  ))
}

function PresetPreview({ tree }) {
  const lines = []
  const walk = (nodes, depth) => {
    for (const node of nodes || []) {
      lines.push({ depth, title: node.title })
      if (lines.length < 12) walk(node.children, depth + 1)
    }
  }
  walk(tree, 0)
  return (
    <div className="text-xs text-muted-foreground space-y-0.5">
      {lines.slice(0, 10).map((line, index) => (
        <div key={index} className="truncate" style={{ paddingLeft: line.depth * 12 }}>
          {line.depth ? "└ " : ""}{line.title}
        </div>
      ))}
      {countTreeFolders(tree) > 10 && <div>…</div>}
    </div>
  )
}

export default function FolderPresets() {
  const { userProfile } = useAuth()
  const fullAdmin = isFullAdmin(userProfile)
  const [presets, setPresets] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [editor, setEditor] = useState(null) // { id, name, nodes }
  const [bulk, setBulk] = useState(null) // { parentKey, text }
  const [deleteTarget, setDeleteTarget] = useState(null)

  const loadPresets = async () => {
    setLoading(true)
    try {
      setPresets(await loadFolderPresets())
    } catch (error) {
      console.error("Failed to load folder presets:", error)
      toast({ variant: "error", title: "Error", description: "Could not load folder presets." })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadPresets()
  }, [])

  const openNew = () => setEditor({ id: "", name: "", nodes: [] })
  const openEdit = (preset) => setEditor({ id: preset.id, name: preset.name, nodes: withKeys(preset.tree), createdAt: preset.createdAt })

  const changeNode = (key, change) => setEditor((current) => ({ ...current, nodes: updateNode(current.nodes, key, change) }))
  const deleteNode = (key) => setEditor((current) => ({ ...current, nodes: removeNode(current.nodes, key) }))

  const addBulk = () => {
    const added = linesToNodes(bulk?.text)
    if (!added.length) {
      setBulk(null)
      return
    }
    setEditor((current) => ({
      ...current,
      nodes: bulk.parentKey
        ? updateNode(current.nodes, bulk.parentKey, (node) => ({ ...node, open: true, children: [...node.children, ...added] }))
        : [...current.nodes, ...added],
    }))
    setBulk(null)
  }

  const bulkParentTitle = useMemo(() => {
    if (!bulk?.parentKey || !editor) return ""
    let found = ""
    const walk = (nodes) => nodes.forEach((node) => {
      if (node.key === bulk.parentKey) found = node.title
      walk(node.children)
    })
    walk(editor.nodes)
    return found
  }, [bulk, editor])

  const savePreset = async () => {
    const name = editor.name.trim()
    const tree = cleanPresetTree(editor.nodes)
    if (!name) {
      toast({ variant: "error", title: "Name needed", description: "Give the preset a name." })
      return
    }
    if (!tree.length) {
      toast({ variant: "error", title: "No folders", description: "Add at least one folder." })
      return
    }
    setSaving(true)
    try {
      const latest = await loadFolderPresets()
      const now = new Date().toISOString()
      const preset = { id: editor.id || newPresetId(), name, tree, createdAt: editor.createdAt || now, updatedAt: now }
      const next = editor.id && latest.some((item) => item.id === editor.id)
        ? latest.map((item) => item.id === editor.id ? preset : item)
        : [...latest, preset]
      setPresets(await saveFolderPresets(next))
      setEditor(null)
      toast({ title: "Preset saved", description: `${name} · ${countTreeFolders(tree)} folders` })
    } catch (error) {
      console.error("Failed to save preset:", error)
      toast({ variant: "error", title: "Save failed", description: error.message || "Could not save the preset." })
    } finally {
      setSaving(false)
    }
  }

  const confirmDelete = async () => {
    const target = deleteTarget
    setDeleteTarget(null)
    if (!target) return
    try {
      const latest = await loadFolderPresets()
      setPresets(await saveFolderPresets(latest.filter((item) => item.id !== target.id)))
      toast({ title: "Preset deleted", description: target.name })
    } catch (error) {
      toast({ variant: "error", title: "Delete failed", description: error.message || "Could not delete the preset." })
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Folder Presets</h1>
          <p className="text-sm text-muted-foreground">
            Save a folder tree once (for example Physics → Chapter 1). In Classes &amp; PDF → New Folder, pick the preset to create all of it.
          </p>
        </div>
        {!editor && (
          <button onClick={openNew} className="flex items-center justify-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:opacity-90">
            <Plus className="w-4 h-4" />
            New Preset
          </button>
        )}
      </div>

      {editor && (
        <div className="bg-card border border-border rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">{editor.id ? "Edit preset" : "New preset"}</h2>
            <button onClick={() => setEditor(null)} className="p-1.5 rounded-md hover:bg-muted" aria-label="Close editor">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Preset name</label>
            <input
              value={editor.name}
              onChange={(event) => setEditor((current) => ({ ...current, name: event.target.value }))}
              placeholder="e.g. HSC Science"
              className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-sm font-medium">Folders ({countTreeFolders(cleanPresetTree(editor.nodes))})</label>
              <button
                type="button"
                onClick={() => setBulk({ parentKey: "", text: "" })}
                className="flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-lg bg-primary/10 text-primary hover:bg-primary/20"
              >
                <FolderPlus className="w-4 h-4" />
                Add folders
              </button>
            </div>
            <div className="border border-border rounded-lg p-2 bg-muted/20 min-h-[60px]">
              {editor.nodes.length === 0 ? (
                <p className="text-sm text-muted-foreground p-3">No folders yet. Use “Add folders”, e.g. Physics, Chemistry, Math, Biology.</p>
              ) : (
                <TreeRows
                  nodes={editor.nodes}
                  depth={0}
                  onChange={changeNode}
                  onRemove={deleteNode}
                  onAddChildren={(key) => setBulk({ parentKey: key, text: "" })}
                />
              )}
            </div>
          </div>

          {bulk && (
            <div className="border border-primary/30 bg-primary/5 rounded-lg p-3 space-y-2">
              <p className="text-sm font-medium">
                {bulk.parentKey ? `Folders inside “${bulkParentTitle || "folder"}”` : "Top-level folders"}
              </p>
              <textarea
                autoFocus
                rows={4}
                value={bulk.text}
                onChange={(event) => setBulk((current) => ({ ...current, text: event.target.value }))}
                placeholder={bulk.parentKey ? "Chapter 1\nChapter 2\nChapter 3" : "Physics\nChemistry\nMath\nBiology"}
                className="w-full px-3 py-2 bg-background border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
              />
              <p className="text-xs text-muted-foreground">One folder per line (or separate with commas).</p>
              <div className="flex gap-2 justify-end">
                <button onClick={() => setBulk(null)} className="px-3 py-1.5 text-sm rounded-lg bg-muted hover:bg-muted/80">Cancel</button>
                <button onClick={addBulk} className="px-3 py-1.5 text-sm rounded-lg bg-primary text-primary-foreground hover:opacity-90">Add</button>
              </div>
            </div>
          )}

          <div className="flex gap-2 justify-end">
            <button onClick={() => setEditor(null)} className="px-4 py-2 rounded-lg bg-muted hover:bg-muted/80">Cancel</button>
            <button
              onClick={savePreset}
              disabled={saving}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Save preset
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> Loading presets…</div>
      ) : presets.length === 0 ? (
        !editor && (
          <div className="border border-dashed border-border rounded-xl p-8 text-center text-muted-foreground">
            <FolderTree className="w-10 h-10 mx-auto mb-2 opacity-60" />
            No presets yet.
          </div>
        )
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {presets.map((preset) => (
            <div key={preset.id} className="bg-card border border-border rounded-xl p-4 flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-semibold truncate">{preset.name}</h3>
                  <p className="text-xs text-muted-foreground">{countTreeFolders(preset.tree)} folders</p>
                </div>
                <div className="flex gap-1">
                  <button onClick={() => openEdit(preset)} className="p-1.5 rounded-md hover:bg-muted" title="Edit">
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button onClick={() => setDeleteTarget(preset)} className="p-1.5 rounded-md hover:bg-red-500/10 text-red-600" title="Delete">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <PresetPreview tree={preset.tree} />
            </div>
          ))}
        </div>
      )}

      {fullAdmin && <LegacyMigration />}

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        variant="danger"
        title="Delete preset?"
        message={`“${deleteTarget?.name || ""}” will be removed. Folders already created in courses stay.`}
        confirmText="Delete"
      />
    </div>
  )
}

// One-time tool: build Subject/Chapter folders for every course that still uses the old view.
function LegacyMigration() {
  const [scan, setScan] = useState(null) // [{ course, tree, classCount, folderCount }]
  const [sources, setSources] = useState(null)
  const [scanning, setScanning] = useState(false)
  const [running, setRunning] = useState("")
  const [done, setDone] = useState({})

  const runScan = async () => {
    setScanning(true)
    try {
      const [coursesSnap, chaptersSnap, subjectsSnap] = await Promise.all([
        getDocs(collection(db, "courses")),
        getDocs(collection(db, "chapters")),
        getDocs(collection(db, "subjects")),
      ])
      const nextSources = {
        chapterDocs: chaptersSnap.docs.map((item) => ({ id: item.id, ...item.data() })),
        subjectDocs: subjectsSnap.docs.map((item) => ({ id: item.id, ...item.data() })),
      }
      const courses = coursesSnap.docs.map((item) => ({ id: item.id, ...item.data() }))
      const rows = []
      for (const course of courses) {
        const classSnap = await getDocs(query(collection(db, "classes"), where("courseId", "==", course.id)))
        const classes = classSnap.docs.map((item) => ({ id: item.id, ...item.data() }))
        if (!classes.length) continue
        const { tree, classCount } = buildLegacyFolderTree(course, classes, nextSources)
        const existing = getCourseFolders(course)
        const missingFolders = mergeFolderTree(existing, "", tree).created
        // Already converted courses are listed again only if some classes still have no folder.
        if (courseUsesFolders(course) && missingFolders === 0) continue
        const unplaced = courseUsesFolders(course)
          ? classes.filter((cls) => !cls.isArchived && classFolderId(cls, existing) === "" && (cls.subject?.length || cls.chapter?.length)).length
          : classCount
        rows.push({ course, classes, tree, classCount, unplaced, missingFolders, update: courseUsesFolders(course), folderCount: countTreeFolders(tree), total: classes.length })
      }
      setSources(nextSources)
      setScan(rows)
    } catch (error) {
      console.error("Legacy scan failed:", error)
      toast({ variant: "error", title: "Scan failed", description: error.message || "Could not read courses." })
    } finally {
      setScanning(false)
    }
  }

  const convert = async (row) => {
    setRunning(row.course.id)
    try {
      const { result } = await migrateCourseToFolders(row.course.id, row.classes, sources)
      setDone((current) => ({ ...current, [row.course.id]: result }))
      return true
    } catch (error) {
      console.error("Convert failed:", row.course.id, error)
      toast({ variant: "error", title: `Failed: ${row.course.title}`, description: error.message || "Could not convert." })
      return false
    } finally {
      setRunning("")
    }
  }

  const convertAll = async () => {
    let ok = 0
    for (const row of scan || []) {
      if (done[row.course.id]) continue
      if (await convert(row)) ok += 1
    }
    toast({ title: "Conversion finished", description: `${ok} course(s) now use folders.` })
  }

  const pending = (scan || []).filter((row) => !done[row.course.id])

  return (
    <div className="bg-card border border-border rounded-xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2"><Wand2 className="w-5 h-5 text-primary" /> Old classes → folders</h2>
          <p className="text-sm text-muted-foreground">
            Creates folders from each class’s Subject/Chapter (batch: Subject → Chapter, others: Chapter) and switches the course to the folder view.
            Class data is not changed; archived classes stay in Archive.
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={runScan} disabled={scanning || Boolean(running)} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-muted hover:bg-muted/80 disabled:opacity-60 whitespace-nowrap">
            {scanning && <Loader2 className="w-4 h-4 animate-spin" />}
            {scan ? "Scan again" : "Scan courses"}
          </button>
          {pending.length > 0 && (
            <button onClick={convertAll} disabled={Boolean(running)} className="px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-60 whitespace-nowrap">
              Convert all ({pending.length})
            </button>
          )}
        </div>
      </div>

      {scan && (
        scan.length === 0 ? (
          <p className="text-sm text-muted-foreground">Every class with a Subject/Chapter is already inside a folder.</p>
        ) : (
          <div className="divide-y divide-border border border-border rounded-lg">
            {scan.map((row) => {
              const result = done[row.course.id]
              return (
                <div key={row.course.id} className="flex flex-col sm:flex-row sm:items-center gap-2 p-3">
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{row.course.title || row.course.id}</p>
                    <p className="text-xs text-muted-foreground">
                      {row.course.type === "batch" ? "Batch" : "Subject"} · {row.total} classes · {row.update
                        ? `${row.missingFolders} new folders for ${row.unplaced} classes not in a folder yet`
                        : `${row.folderCount} folders for ${row.classCount} live classes`}
                    </p>
                  </div>
                  {result ? (
                    <span className="text-sm text-green-600 whitespace-nowrap">✓ {result.created} folders created</span>
                  ) : (
                    <button
                      onClick={() => convert(row)}
                      disabled={Boolean(running)}
                      className="flex items-center justify-center gap-2 px-3 py-1.5 text-sm rounded-lg bg-primary/10 text-primary hover:bg-primary/20 disabled:opacity-60 whitespace-nowrap"
                    >
                      {running === row.course.id && <Loader2 className="w-4 h-4 animate-spin" />}
                      {row.update ? "Update" : "Convert"}
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        )
      )}
    </div>
  )
}
