// Folder tree for a course's classes.
//
// Folders live on the course document itself (`course.classFolders`) so that:
//  - no new Firestore collection or security rule is needed (admins can already update courses),
//  - students get the whole tree with the course document they already load (zero extra reads).
//
// Folder shape: { id, parentId, title, imageUrl, order, createdAt }
//  - parentId "" means the folder sits at the course root.
// Classes point to their folder with `folderId` ("" or missing = course root).
// A course switches the student view to folders with `classLayout: "folders"`.

import { doc, getDocFromServer, setDoc, updateDoc } from "./cacheV2Firestore"
import { db } from "./firebase"

export const ROOT_FOLDER_ID = ""

export const getCourseFolders = (course) =>
  Array.isArray(course?.classFolders) ? course.classFolders.filter((folder) => folder && folder.id) : []

export const courseUsesFolders = (course) => course?.classLayout === "folders"

// Folders made from the old Subject/Chapter system carry `legacy: { subject, chapter }`.
// A class that was never placed in a folder (no `folderId` field at all) is shown in the
// folder whose legacy subject/chapter matches its own, so old classes need no rewrite.
const legacyText = (value) => String(value || "").trim().toLowerCase()
const legacyKey = (subject, chapter) => `${legacyText(subject)}\u0001${legacyText(chapter)}`
const legacyNames = (value) =>
  (Array.isArray(value) ? value : [value])
    .map((item) => String(item || "").trim())
    .filter((item) => item && item.toLowerCase() !== "archive")

const legacyIndexCache = new WeakMap()
const legacyIndex = (folders) => {
  if (!Array.isArray(folders)) return null
  if (legacyIndexCache.has(folders)) return legacyIndexCache.get(folders)
  const index = new Map()
  for (const folder of folders) {
    if (!folder?.legacy) continue
    const key = legacyKey(folder.legacy.subject, folder.legacy.chapter)
    if (!index.has(key)) index.set(key, folder.id)
  }
  legacyIndexCache.set(folders, index)
  return index
}

export const legacyFolderIdForClass = (cls, folders) => {
  const index = legacyIndex(folders)
  if (!index || index.size === 0) return ROOT_FOLDER_ID
  const subjects = legacyNames(cls?.subject)
  const chapters = legacyNames(cls?.chapter)
  for (const subject of subjects) {
    for (const chapter of chapters) {
      const id = index.get(legacyKey(subject, chapter))
      if (id) return id
    }
  }
  for (const subject of subjects) {
    const id = index.get(legacyKey(subject, ""))
    if (id) return id
  }
  for (const chapter of chapters) {
    const id = index.get(legacyKey("", chapter))
    if (id) return id
  }
  return ROOT_FOLDER_ID
}

// Stored when an admin deliberately puts a class at the course root, so it is not
// pulled into a Subject/Chapter folder by its old subject/chapter names.
export const ROOT_FOLDER_PIN = "/"
export const storedFolderId = (folderId) => folderId || ROOT_FOLDER_PIN

// `folders` is optional; pass the course folders so old classes resolve to their Subject/Chapter folder.
export const classFolderId = (cls, folders) => {
  const stored = typeof cls?.folderId === "string" ? cls.folderId : ""
  if (stored === ROOT_FOLDER_PIN) return ROOT_FOLDER_ID
  if (stored) return stored
  return folders ? legacyFolderIdForClass(cls, folders) : ROOT_FOLDER_ID
}

// Where "Continue course" should open for a course.
export const courseContentPath = (course, courseKey = course?.slug || course?.id) => {
  if (courseUsesFolders(course)) return `/course/${courseKey}/folders`
  return course?.type === "batch" ? `/course/${courseKey}/subjects` : `/course/${courseKey}/chapters`
}

export const sortFolders = (folders) =>
  [...folders].sort((a, b) => Number(a.order || 0) - Number(b.order || 0) || String(a.title).localeCompare(String(b.title)))

export const childFolders = (folders, parentId = ROOT_FOLDER_ID) =>
  sortFolders(folders.filter((folder) => (folder.parentId || ROOT_FOLDER_ID) === parentId))

export const findFolder = (folders, folderId) =>
  folderId ? folders.find((folder) => folder.id === folderId) || null : null

// Root → … → folder. Guards against broken parent loops.
export const folderPath = (folders, folderId) => {
  const path = []
  const seen = new Set()
  let current = findFolder(folders, folderId)
  while (current && !seen.has(current.id)) {
    seen.add(current.id)
    path.unshift(current)
    current = findFolder(folders, current.parentId)
  }
  return path
}

export const folderPathLabel = (folders, folderId) => {
  const path = folderPath(folders, folderId)
  return path.length ? path.map((folder) => folder.title).join(" / ") : "Course root"
}

// Every folder id inside `folderId`, including itself.
export const descendantFolderIds = (folders, folderId) => {
  const result = new Set([folderId])
  let added = true
  while (added) {
    added = false
    for (const folder of folders) {
      if (!result.has(folder.id) && result.has(folder.parentId || ROOT_FOLDER_ID)) {
        result.add(folder.id)
        added = true
      }
    }
  }
  return result
}

// Flat list for <select>: [{ id, label, depth }], depth-first.
export const folderOptions = (folders) => {
  const options = []
  const walk = (parentId, depth, seen) => {
    for (const folder of childFolders(folders, parentId)) {
      if (seen.has(folder.id)) continue
      const nextSeen = new Set(seen).add(folder.id)
      options.push({ id: folder.id, label: `${"— ".repeat(depth)}${folder.title}`, depth })
      walk(folder.id, depth + 1, nextSeen)
    }
  }
  walk(ROOT_FOLDER_ID, 0, new Set())
  return options
}

const newFolderId = () =>
  `f_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

// Read the latest course from the server, change its folders, write back.
// Reading fresh first keeps two admins from silently overwriting each other's folders.
async function mutateFolders(courseId, mutate) {
  const ref = doc(db, "courses", courseId)
  const snapshot = await getDocFromServer(ref)
  if (!snapshot.exists()) throw new Error("Course not found")
  const course = { id: snapshot.id, ...snapshot.data() }
  const { folders, extra = {}, result } = mutate(getCourseFolders(course), course)
  await updateDoc(ref, { classFolders: folders, ...extra })
  return { folders, result, course: { ...course, classFolders: folders, ...extra } }
}

export async function createFolder(courseId, { title, parentId = ROOT_FOLDER_ID, imageUrl = "" }) {
  const cleanTitle = String(title || "").trim()
  if (!cleanTitle) throw new Error("Folder name is required")
  return mutateFolders(courseId, (folders, course) => {
    if (parentId && !findFolder(folders, parentId)) throw new Error("Parent folder no longer exists")
    const siblings = childFolders(folders, parentId)
    const folder = {
      id: newFolderId(),
      parentId: parentId || ROOT_FOLDER_ID,
      title: cleanTitle,
      imageUrl: String(imageUrl || "").trim(),
      order: siblings.length ? Math.max(...siblings.map((item) => Number(item.order || 0))) + 1 : 0,
      createdAt: new Date().toISOString(),
    }
    // The first folder switches students to the folder view automatically.
    const extra = course.classLayout ? {} : { classLayout: "folders" }
    return { folders: [...folders, folder], extra, result: folder }
  })
}

export async function updateFolder(courseId, folderId, changes) {
  return mutateFolders(courseId, (folders) => {
    if (!findFolder(folders, folderId)) throw new Error("Folder no longer exists")
    const next = folders.map((folder) => {
      if (folder.id !== folderId) return folder
      const updated = { ...folder }
      if (changes.title !== undefined) {
        const title = String(changes.title).trim()
        if (!title) throw new Error("Folder name is required")
        updated.title = title
      }
      if (changes.imageUrl !== undefined) updated.imageUrl = String(changes.imageUrl || "").trim()
      if (changes.order !== undefined) updated.order = Number.parseInt(changes.order, 10) || 0
      updated.updatedAt = new Date().toISOString()
      return updated
    })
    return { folders: next }
  })
}

// Saves a new order for the folders inside one parent. `orderedIds` is the full list, first to last.
// Students read the same `order` field, so they see this order straight away.
export async function reorderFolders(courseId, parentId, orderedIds) {
  return mutateFolders(courseId, (folders) => {
    const position = new Map(orderedIds.map((id, index) => [id, (index + 1) * 10]))
    const next = folders.map((folder) =>
      position.has(folder.id) && (folder.parentId || ROOT_FOLDER_ID) === (parentId || ROOT_FOLDER_ID)
        ? { ...folder, order: position.get(folder.id), updatedAt: new Date().toISOString() }
        : folder,
    )
    return { folders: next }
  })
}

// Only empty folders can be deleted, so no class is ever lost by accident.
export async function deleteFolder(courseId, folderId, classesInCourse = []) {
  return mutateFolders(courseId, (folders) => {
    if (folders.some((folder) => folder.parentId === folderId)) {
      throw new Error("This folder has folders inside it. Delete or move them first.")
    }
    if (classesInCourse.some((cls) => classFolderId(cls, folders) === folderId)) {
      throw new Error("This folder still has classes. Move or delete them first.")
    }
    return { folders: folders.filter((folder) => folder.id !== folderId) }
  })
}

export async function setCourseLayout(courseId, layout) {
  return mutateFolders(courseId, (folders) => ({
    folders,
    extra: { classLayout: layout === "folders" ? "folders" : "legacy" },
  }))
}

// ---------------------------------------------------------------------------
// Folder trees (presets and Subject/Chapter migration)
//
// Tree node: { title, imageUrl?, legacy?, children?: Node[] }
// Nodes merge into existing folders with the same name at the same level, so
// applying a preset twice never creates duplicates.
// ---------------------------------------------------------------------------

const sameTitle = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase()

export const countTreeFolders = (tree) =>
  (Array.isArray(tree) ? tree : []).reduce((total, node) => total + 1 + countTreeFolders(node?.children), 0)

export const mergeFolderTree = (folders, parentId, tree) => {
  const next = [...folders]
  let created = 0
  const now = new Date().toISOString()
  const walk = (parent, nodes) => {
    for (const node of Array.isArray(nodes) ? nodes : []) {
      const title = String(node?.title || "").trim()
      if (!title) continue
      let folder = next.find((item) => (item.parentId || ROOT_FOLDER_ID) === parent && sameTitle(item.title, title))
      if (!folder) {
        const siblings = next.filter((item) => (item.parentId || ROOT_FOLDER_ID) === parent)
        folder = {
          id: newFolderId(),
          parentId: parent,
          title,
          imageUrl: String(node.imageUrl || "").trim(),
          order: siblings.length ? Math.max(...siblings.map((item) => Number(item.order || 0))) + 1 : 0,
          createdAt: now,
          ...(node.legacy ? { legacy: { subject: String(node.legacy.subject || ""), chapter: String(node.legacy.chapter || "") } } : {}),
        }
        next.push(folder)
        created += 1
      } else if (node.legacy && !folder.legacy) {
        const index = next.indexOf(folder)
        folder = { ...folder, legacy: { subject: String(node.legacy.subject || ""), chapter: String(node.legacy.chapter || "") } }
        next[index] = folder
      }
      walk(folder.id, node.children)
    }
  }
  walk(parentId || ROOT_FOLDER_ID, tree)
  return { folders: next, created }
}

// Create a whole tree (e.g. a preset) under `parentId` with one course update.
export async function applyFolderTree(courseId, parentId, tree) {
  if (countTreeFolders(tree) === 0) throw new Error("This preset has no folders")
  return mutateFolders(courseId, (folders, course) => {
    if (parentId && !findFolder(folders, parentId)) throw new Error("Parent folder no longer exists")
    const { folders: next, created } = mergeFolderTree(folders, parentId, tree)
    const extra = course.classLayout ? {} : { classLayout: "folders" }
    return { folders: next, extra, result: { created } }
  })
}

const isArchivedLegacyClass = (cls) =>
  cls?.isArchived === true ||
  (Array.isArray(cls?.subject) ? cls.subject.includes("archive") : cls?.subject === "archive") ||
  (Array.isArray(cls?.chapter) ? cls.chapter.includes("archive") : cls?.chapter === "archive")

// Build a Subject → Chapter (batch courses) or Chapter (other courses) tree from the
// classes' own subject/chapter names. Only live classes without a folder count.
// `subjectDocs` / `chapterDocs` give images and the old display order (higher order first).
export const buildLegacyFolderTree = (course, classes, { subjectDocs = [], chapterDocs = [] } = {}) => {
  const isBatch = course?.type === "batch"
  const forCourse = (item) =>
    !Array.isArray(item?.courseIds) || item.courseIds.includes(course?.id) || item.courseId === course?.id
  const metaByTitle = (docs) => {
    const map = new Map()
    for (const item of docs.filter(forCourse)) {
      const key = legacyText(item.title)
      const order = Number(item.order)
      const current = map.get(key)
      if (!current || (Number.isFinite(order) ? order : 0) > current.order) {
        map.set(key, { order: Number.isFinite(order) ? order : 0, imageUrl: item.imageUrl || current?.imageUrl || "" })
      } else if (!current.imageUrl && item.imageUrl) {
        current.imageUrl = item.imageUrl
      }
    }
    return map
  }
  const subjectMeta = metaByTitle(subjectDocs)
  const chapterMeta = metaByTitle(chapterDocs)
  const byOldOrder = (meta) => (a, b) =>
    (meta.get(legacyText(b))?.order || 0) - (meta.get(legacyText(a))?.order || 0) || a.localeCompare(b)

  const groups = new Map() // subject title -> Set(chapter titles)  ("" subject for non-batch)
  const titleOf = new Map()
  const remember = (name) => {
    const key = legacyText(name)
    if (!titleOf.has(key)) titleOf.set(key, String(name).trim())
    return titleOf.get(key)
  }
  let placed = 0
  for (const cls of classes) {
    // Class Card (classGroupId) classes are placed by Subject/Chapter too: the folder
    // system replaces Class Cards, and some cards were deleted while their classes stayed.
    if (isArchivedLegacyClass(cls) || (typeof cls?.folderId === "string" && cls.folderId)) continue
    const subject = isBatch ? legacyNames(cls.subject)[0] : ""
    const chapter = legacyNames(cls.chapter)[0] || ""
    if (!subject && !chapter) continue
    const subjectTitle = subject ? remember(subject) : ""
    if (!groups.has(subjectTitle)) groups.set(subjectTitle, new Set())
    if (chapter) groups.get(subjectTitle).add(remember(chapter))
    placed += 1
  }

  const chapterNodes = (subjectTitle, chapters) =>
    [...chapters].sort(byOldOrder(chapterMeta)).map((chapter) => ({
      title: chapter,
      imageUrl: chapterMeta.get(legacyText(chapter))?.imageUrl || "",
      legacy: { subject: subjectTitle, chapter },
    }))

  const tree = []
  const subjects = [...groups.keys()].filter(Boolean).sort(byOldOrder(subjectMeta))
  for (const subject of subjects) {
    tree.push({
      title: subject,
      imageUrl: subjectMeta.get(legacyText(subject))?.imageUrl || "",
      legacy: { subject, chapter: "" },
      children: chapterNodes(subject, groups.get(subject)),
    })
  }
  if (groups.has("")) tree.push(...chapterNodes("", groups.get("")))
  return { tree, classCount: placed }
}

// Create Subject/Chapter folders for a course and switch students to the folder view.
// Class documents are not modified: old classes find their folder through `legacy`.
export async function migrateCourseToFolders(courseId, classes, sources = {}) {
  return mutateFolders(courseId, (folders, course) => {
    const { tree, classCount } = buildLegacyFolderTree(course, classes, sources)
    const { folders: next, created } = mergeFolderTree(folders, ROOT_FOLDER_ID, tree)
    return { folders: next, extra: { classLayout: "folders" }, result: { created, classCount } }
  })
}

// ---------------------------------------------------------------------------
// Saved presets: one settings document, so no new collection or rule is needed.
// ---------------------------------------------------------------------------

export const FOLDER_PRESETS_DOC = ["settings", "folderPresets"]

export const cleanPresetTree = (nodes) =>
  (Array.isArray(nodes) ? nodes : [])
    .map((node) => ({
      title: String(node?.title || "").trim().slice(0, 120),
      imageUrl: String(node?.imageUrl || "").trim(),
      children: cleanPresetTree(node?.children),
    }))
    .filter((node) => node.title)

export async function loadFolderPresets() {
  const snapshot = await getDocFromServer(doc(db, ...FOLDER_PRESETS_DOC))
  const presets = snapshot.exists() ? snapshot.data()?.presets : []
  return (Array.isArray(presets) ? presets : []).filter((preset) => preset?.id && preset?.name)
}

export async function saveFolderPresets(presets) {
  const clean = presets.map((preset) => ({
    id: preset.id,
    name: String(preset.name || "").trim().slice(0, 120),
    tree: cleanPresetTree(preset.tree),
    createdAt: preset.createdAt || new Date().toISOString(),
    updatedAt: preset.updatedAt || new Date().toISOString(),
  }))
  await setDoc(doc(db, ...FOLDER_PRESETS_DOC), { presets: clean, updatedAt: new Date().toISOString() })
  return clean
}

export const newPresetId = () => `p_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
