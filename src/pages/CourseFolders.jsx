"use client"

import { useEffect, useMemo, useState } from "react"
import { readCachedAccess, writeCachedAccess } from "../lib/accessCache"
import { useParams, useNavigate } from "react-router-dom"
import { motion } from "framer-motion"
import { Play, ArrowLeft, Lock, Archive, FileText, Folder, ChevronRight, Home, FileQuestion } from "lucide-react"
import { doc, getDoc, collection, query, where, getDocs, onSnapshot } from "../lib/cacheV2Firestore"
import { db } from "../lib/firebase"
import { useAuth } from "../contexts/AuthContext"
import { isFirebaseId } from "../lib/utils/slugUtils"
import { ARCHIVE_COVER_DOC } from "../lib/archiveCover"
import {
  ROOT_FOLDER_ID,
  childFolders,
  classFolderId,
  courseContentPath,
  courseUsesFolders,
  descendantFolderIds,
  findFolder,
  folderPath,
  getCourseFolders,
} from "../lib/classFolders"

const arrayValue = (value) => Array.isArray(value) ? value : value ? [value] : []

function isArchivedClass(cls) {
  if (cls.isArchived === true) return true
  return arrayValue(cls.subject).includes("archive") || arrayValue(cls.chapter).includes("archive")
}

// Student view of a course organised in folders:
//   /course/:courseId/folders            → course root
//   /course/:courseId/folders/:folderId  → inside a folder
export default function CourseFolders() {
  const { courseId, folderId = ROOT_FOLDER_ID } = useParams()
  const navigate = useNavigate()
  const { currentUser, isAdmin, canOpenAnyCourse, hasEveryCourse } = useAuth()
  const [course, setCourse] = useState(null)
  const [actualCourseId, setActualCourseId] = useState(null)
  const [classes, setClasses] = useState([])
  const [loading, setLoading] = useState(true)
  const [courseNotFound, setCourseNotFound] = useState(false)
  const [hasAccess, setHasAccess] = useState(() => readCachedAccess(currentUser?.uid, courseId))
  const [imageErrors, setImageErrors] = useState({})
  const [archiveCover, setArchiveCover] = useState("")

  useEffect(() => {
    getDoc(doc(db, ...ARCHIVE_COVER_DOC))
      .then((snapshot) => setArchiveCover(snapshot.exists() ? snapshot.data()?.imageUrl || "" : ""))
      .catch(() => {})
  }, [])

  useEffect(() => {
    fetchCourseData()
  }, [courseId, currentUser?.uid, isAdmin, hasEveryCourse])

  useEffect(() => {
    if (!actualCourseId) return
    const classesQuery = query(collection(db, "classes"), where("courseId", "==", actualCourseId))
    return onSnapshot(
      classesQuery,
      (snapshot) => {
        let data = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))
        // Legacy classes do not have isPublished. Only explicit false is hidden from students.
        if (!isAdmin) data = data.filter((item) => item.isPublished !== false)
        data.sort((a, b) => Number(a.order || 0) - Number(b.order || 0))
        setClasses(data)
      },
      (error) => console.error("Error reading cached classes:", error),
    )
  }, [actualCourseId, isAdmin])

  const fetchCourseData = async () => {
    // Keep the page on screen when only the signed-in profile changes; show the loader
    // only for the first load or a different course.
    if (!course || (course.id !== courseId && course.slug !== courseId)) setLoading(true)
    setCourseNotFound(false)
    try {
      let courseData = null
      let resolvedCourseId = courseId

      // Start the enrollment lookup at the same time as the course lookup.
      const enrollmentPromise = currentUser && isFirebaseId(courseId) && !isAdmin
        ? getDoc(doc(db, "userCourses", `${currentUser.uid}_${courseId}`)).catch(() => null)
        : null

      if (isFirebaseId(courseId)) {
        const courseDoc = await getDoc(doc(db, "courses", courseId))
        if (courseDoc.exists()) courseData = { id: courseDoc.id, ...courseDoc.data() }
      } else {
        const snapshot = await getDocs(query(collection(db, "courses"), where("slug", "==", courseId)))
        if (!snapshot.empty) {
          const courseDoc = snapshot.docs[0]
          courseData = { id: courseDoc.id, ...courseDoc.data() }
          resolvedCourseId = courseDoc.id
        }
      }

      if (!courseData) {
        setCourseNotFound(true)
        setCourse(null)
        setActualCourseId(null)
        return
      }

      // A course switched back to the old view sends students to Subject / Chapter pages.
      if (!courseUsesFolders(courseData)) {
        navigate(courseContentPath(courseData, courseId), { replace: true })
        return
      }

      setCourse(courseData)
      setActualCourseId(resolvedCourseId)

      if (isAdmin || canOpenAnyCourse(resolvedCourseId)) {
        setHasAccess(true)
      } else if (currentUser) {
        const userCourseDoc = enrollmentPromise && resolvedCourseId === courseId
          ? await enrollmentPromise
          : await getDoc(doc(db, "userCourses", `${currentUser.uid}_${resolvedCourseId}`))
        if (userCourseDoc?.exists()) {
          setHasAccess(true)
          writeCachedAccess(currentUser.uid, courseId, true)
        } else {
          const paymentsSnapshot = await getDocs(query(
            collection(db, "payments"),
            where("userId", "==", currentUser.uid),
            where("status", "==", "approved"),
          ))
          const paid = paymentsSnapshot.docs.some((item) => item.data().courses?.some((entry) => entry.id === resolvedCourseId))
          setHasAccess(paid)
          writeCachedAccess(currentUser.uid, courseId, paid)
        }
      } else {
        setHasAccess(false)
      }
    } catch (error) {
      console.error("Error fetching course data:", error)
      setCourseNotFound(true)
    } finally {
      setLoading(false)
    }
  }

  const folders = useMemo(() => getCourseFolders(course), [course])
  const currentFolder = findFolder(folders, folderId)
  const breadcrumb = folderPath(folders, folderId)
  const liveClasses = useMemo(() => classes.filter((cls) => !isArchivedClass(cls)), [classes])
  const archivedCount = useMemo(() => classes.filter(isArchivedClass).length, [classes])

  // Students only see folders that contain at least one class somewhere inside.
  const folderCounts = useMemo(() => {
    const counts = new Map()
    for (const folder of folders) {
      const inside = descendantFolderIds(folders, folder.id)
      counts.set(folder.id, liveClasses.filter((cls) => inside.has(classFolderId(cls, folders))).length)
    }
    return counts
  }, [folders, liveClasses])

  const shownFolders = childFolders(folders, folderId).filter((folder) => isAdmin || (folderCounts.get(folder.id) || 0) > 0)
  const shownClasses = liveClasses.filter((cls) => {
    const id = classFolderId(cls, folders)
    // Classes pointing at a folder that was removed fall back to the course root.
    if (!folderId) return id === ROOT_FOLDER_ID || !findFolder(folders, id)
    return id === folderId
  })

  const basePath = `/course/${courseId}/folders`
  const openFolder = (id) => navigate(id ? `${basePath}/${id}` : basePath)

  const handleBack = () => {
    if (currentFolder) openFolder(currentFolder.parentId || ROOT_FOLDER_ID)
    else navigate("/my-courses")
  }

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center"><div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-primary" /></div>
  }

  if (courseNotFound) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-card border border-border rounded-xl p-8 text-center">
          <div className="w-20 h-20 bg-red-500/10 rounded-full flex items-center justify-center mx-auto mb-6"><Lock className="w-10 h-10 text-red-500" /></div>
          <h2 className="text-2xl font-bold mb-3">Course Not Found</h2>
          <p className="text-muted-foreground mb-6">The course you're looking for doesn't exist or has been removed.</p>
          <button onClick={() => navigate("/courses")} className="w-full py-3 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg font-medium">Browse Courses</button>
        </div>
      </div>
    )
  }

  if (!course) return null

  if (!hasAccess && !isAdmin) {
    return (
      <div data-course-access-denied="true" className="min-h-screen flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-card border border-border rounded-xl p-8 text-center">
          <div className="w-20 h-20 bg-red-500/10 rounded-full flex items-center justify-center mx-auto mb-6"><Lock className="w-10 h-10 text-red-500" /></div>
          <h2 className="text-2xl font-bold mb-3">Access Restricted</h2>
          <p className="text-muted-foreground mb-6">You need to purchase this course to watch the videos.</p>
          <button onClick={() => navigate(`/course/${courseId}`)} className="w-full py-3 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg font-medium">Purchase Course</button>
        </div>
      </div>
    )
  }

  const folderMissing = folderId && !currentFolder

  return (
    <div className="min-h-screen bg-background">
      <div className="container mx-auto max-w-7xl px-4 py-6">
        <div className="mb-6">
          <button onClick={handleBack} className="flex items-center gap-2 text-primary hover:text-primary/80 mb-4">
            <ArrowLeft className="w-5 h-5" />Back
          </button>
          <h1 className="text-2xl sm:text-3xl font-bold mb-3">{currentFolder?.title || course.title}</h1>
          <nav className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground" aria-label="Folder path">
            <button onClick={() => openFolder(ROOT_FOLDER_ID)} className="flex items-center gap-1 hover:text-primary"><Home className="w-4 h-4" /><span className="max-w-[200px] truncate">{course.title}</span></button>
            {breadcrumb.map((folder) => (
              <span key={folder.id} className="flex items-center gap-1">
                <ChevronRight className="w-4 h-4" />
                <button onClick={() => openFolder(folder.id)} className={folder.id === folderId ? "text-foreground font-medium" : "hover:text-primary"}>{folder.title}</button>
              </span>
            ))}
          </nav>
        </div>

        {!folderId && (
          <div className="mb-6 flex flex-wrap gap-3">
            <button onClick={() => navigate(`/course/${courseId}/exams`)} className="flex items-center gap-2 px-4 py-2 bg-card border border-border rounded-lg text-sm hover:border-primary/50"><FileQuestion className="w-4 h-4 text-primary" />Exams</button>
          </div>
        )}

        {folderMissing ? (
          <div className="text-center py-12">
            <p className="text-muted-foreground text-lg mb-4">This folder is not available any more.</p>
            <button onClick={() => openFolder(ROOT_FOLDER_ID)} className="px-4 py-2 bg-primary text-primary-foreground rounded-lg">Go to course</button>
          </div>
        ) : (
          <>
            {(shownFolders.length > 0 || (!folderId && archivedCount > 0)) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5 mb-8">
                {shownFolders.map((folder, index) => {
                  const count = folderCounts.get(folder.id) || 0
                  const hasImage = folder.imageUrl && !imageErrors[`folder:${folder.id}`]
                  return (
                    <motion.button
                      key={folder.id}
                      initial={{ opacity: 0, y: 16 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: Math.min(index * 0.05, 0.3) }}
                      onClick={() => openFolder(folder.id)}
                      className="group h-full flex flex-col justify-start items-stretch bg-card border border-slate-300 dark:border-border rounded-xl shadow-[0_6px_18px_-6px_rgba(15,23,42,0.32)] dark:shadow-none hover:-translate-y-1 hover:border-primary/60 hover:shadow-[0_18px_36px_-12px_rgba(15,23,42,0.35)] dark:hover:shadow-[0_18px_36px_-12px_rgba(0,0,0,0.8)] transition-all duration-300 ease-out overflow-hidden text-left"
                    >
                      <div className="w-full aspect-video bg-primary/10 flex items-center justify-center overflow-hidden">
                        {hasImage ? (
                          <img src={folder.imageUrl} alt={folder.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" loading="lazy" onError={() => setImageErrors((current) => ({ ...current, [`folder:${folder.id}`]: true }))} />
                        ) : (
                          <Folder className="w-16 h-16 text-primary fill-primary/20" />
                        )}
                      </div>
                      <div className="flex-1 p-4 border-t border-slate-200 dark:border-border bg-gradient-to-b from-slate-50 to-slate-100 dark:from-transparent dark:to-transparent">
                        <h3 className="text-base font-bold line-clamp-2 group-hover:text-primary">{folder.title}</h3>
                        <p className="text-xs text-muted-foreground mt-1">{count} class{count === 1 ? "" : "es"}</p>
                      </div>
                    </motion.button>
                  )
                })}
                {!folderId && archivedCount > 0 && (
                  <motion.button
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    onClick={() => navigate(`/course/${courseId}/subjects/archive/chapters`)}
                    className="group h-full flex flex-col justify-start items-stretch bg-card border border-slate-300 dark:border-border rounded-xl shadow-[0_6px_18px_-6px_rgba(15,23,42,0.32)] dark:shadow-none hover:-translate-y-1 hover:border-primary/60 hover:shadow-[0_18px_36px_-12px_rgba(15,23,42,0.35)] dark:hover:shadow-[0_18px_36px_-12px_rgba(0,0,0,0.8)] transition-all duration-300 ease-out overflow-hidden text-left"
                  >
                    <div className="w-full aspect-video bg-orange-500/10 flex items-center justify-center overflow-hidden">
                      {archiveCover ? <img src={archiveCover} alt="Archive" className="w-full h-full object-cover" loading="lazy" /> : <Archive className="w-14 h-14 text-orange-500" />}
                    </div>
                    <div className="flex-1 p-4 border-t border-slate-200 dark:border-border bg-gradient-to-b from-slate-50 to-slate-100 dark:from-transparent dark:to-transparent">
                      <h3 className="text-lg font-bold group-hover:text-primary">Archive</h3>
                      <p className="text-xs text-muted-foreground mt-1">{archivedCount} class{archivedCount === 1 ? "" : "es"}</p>
                    </div>
                  </motion.button>
                )}
              </div>
            )}

            {shownClasses.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
                {shownClasses.map((cls, index) => (
                  <motion.button
                    key={cls.id}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(index * 0.06, 0.36) }}
                    onClick={() => navigate(`/course/${courseId}/watch/${cls.id}`)}
                    className="group relative bg-card border border-slate-300 dark:border-border rounded-xl shadow-[0_6px_18px_-6px_rgba(15,23,42,0.32)] dark:shadow-none hover:-translate-y-1 hover:border-primary/60 hover:shadow-[0_18px_36px_-12px_rgba(15,23,42,0.35)] dark:hover:shadow-[0_18px_36px_-12px_rgba(0,0,0,0.8)] transition-all duration-300 ease-out overflow-hidden text-left flex flex-col"
                  >
                    <div className="relative w-full aspect-video overflow-hidden bg-muted flex-shrink-0">
                      {cls.imageURL && !imageErrors[cls.id] ? (
                        <img src={cls.imageURL} alt={cls.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" loading="lazy" onError={() => setImageErrors((current) => ({ ...current, [cls.id]: true }))} />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-primary/10 group-hover:bg-primary/20"><Play className="w-12 h-12 fill-current text-primary" /></div>
                      )}
                    </div>
                    <div className="relative p-4 flex-1 flex flex-col border-t border-slate-200 dark:border-border bg-gradient-to-b from-slate-50 to-slate-100 dark:from-transparent dark:to-transparent">
                      <h3 className="text-base font-bold mb-2 line-clamp-2 group-hover:text-primary">{cls.title}</h3>
                      {arrayValue(cls.teacherName).length > 0 && <div className="mb-2 text-sm text-muted-foreground truncate">{arrayValue(cls.teacherName).join(", ")}</div>}
                      {Array.isArray(cls.resourceLinks) && cls.resourceLinks.length > 0 && (
                        <div className="mt-auto pt-3 space-y-1">
                          <div className="flex items-center gap-2 text-sm font-medium mb-1"><FileText className="w-4 h-4" /><span>Resources:</span></div>
                          <div className="pl-6 space-y-1">{cls.resourceLinks.map((resource, resourceIndex) => <div key={resourceIndex} className="text-sm text-muted-foreground truncate">• {resource.label || `Resource ${resourceIndex + 1}`}</div>)}</div>
                        </div>
                      )}
                    </div>
                  </motion.button>
                ))}
              </div>
            )}

            {shownFolders.length === 0 && shownClasses.length === 0 && !(!folderId && archivedCount > 0) && (
              <div className="text-center py-12"><p className="text-muted-foreground text-lg">No classes here yet.</p></div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
