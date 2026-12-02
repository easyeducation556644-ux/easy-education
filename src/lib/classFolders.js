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

import { doc, getDocFromServer, updateDoc } from "./cacheV2Firestore"
import { db } from "./firebase"

export const ROOT_FOLDER_ID = ""

export const getCourseFolders = (course) =>
  Array.isArray(course?.classFolders) ? course.classFolders.filter((folder) => folder && folder.id) : []

export const courseUsesFolders = (course) => course?.classLayout === "folders"

export const classFolderId = (cls) => (typeof cls?.folderId === "string" ? cls.folderId : ROOT_FOLDER_ID)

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

// Only empty folders can be deleted, so no class is ever lost by accident.
export async function deleteFolder(courseId, folderId, classesInCourse = []) {
  return mutateFolders(courseId, (folders) => {
    if (folders.some((folder) => folder.parentId === folderId)) {
      throw new Error("This folder has folders inside it. Delete or move them first.")
    }
    if (classesInCourse.some((cls) => classFolderId(cls) === folderId)) {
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
