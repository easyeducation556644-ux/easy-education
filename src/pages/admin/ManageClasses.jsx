"use client"

import { useEffect, useMemo, useState } from "react"
import { motion } from "framer-motion"
import { Plus, X, Wrench, Archive, Folder, FolderPlus, ChevronRight, ChevronLeft, ArrowLeft, Pencil, Trash2, Download, Search, Home } from "lucide-react"
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from "../../lib/cacheV2Firestore"
import { db, auth } from "../../lib/firebase"
import { syncChangedDocument } from "../../lib/cacheV2Firestore"
import { uploadImageToImgBB } from "../../lib/imgbb"
import { useExam } from "../../contexts/ExamContext"
import ConfirmDialog from "../../components/ConfirmDialog"
import RichTextField from "../../components/RichTextField"
import { useAuth } from "../../contexts/AuthContext"
import { toast } from "../../hooks/use-toast"
import {
  ADMIN_PERMISSION_KEYS,
  getAllowedCourseIds,
  hasAdminPermission,
  hasContentAdminAction,
  CONTENT_ADMIN_ACTION_KEYS,
  isFullAdmin,
} from "../../lib/adminPermissions"
import {
  ROOT_FOLDER_ID,
  childFolders,
  classFolderId,
  courseUsesFolders,
  createFolder,
  deleteFolder,
  descendantFolderIds,
  folderOptions,
  folderPath,
  folderPathLabel,
  getCourseFolders,
  storedFolderId,
  setCourseLayout,
  updateFolder,
  reorderFolders,
  applyFolderTree,
  countTreeFolders,
  loadFolderPresets,
} from "../../lib/classFolders"

const presetPreviewLines = (tree) => {
  const lines = []
  const walk = (nodes, depth) => {
    for (const node of nodes || []) {
      lines.push({ depth, title: node.title })
      walk(node.children, depth + 1)
    }
  }
  walk(tree, 0)
  return lines
}

const emptyForm = {
  title: "",
  topic: "",
  chapter: [],
  subject: [],
  order: 0,
  duration: "",
  youtubeLink: "",
  hlsLink: "",
  driveLink: "",
  dailymotionLink: "",
  rumbleLink: "",
  teacherName: [],
  imageType: "upload",
  imageLink: "",
  teacherImageType: "upload",
  teacherImageLink: "",
  resourceLinks: [],
  folderId: ROOT_FOLDER_ID,
}

const emptyFolderForm = {
  open: false,
  folder: null,
  title: "",
  order: 0,
  imageType: "link",
  imageLink: "",
  imageFile: null,
  presetId: "",
}

const isArchivedClass = (item) => {
  if (item?.isArchived === true) return true
  const subjects = Array.isArray(item?.subject) ? item.subject : [item?.subject]
  const chapters = Array.isArray(item?.chapter) ? item.chapter : [item?.chapter]
  return subjects.includes("archive") || chapters.includes("archive")
}

const arrayValue = (value) => Array.isArray(value) ? value : value ? [value] : []

export default function ManageClasses() {
  const { userProfile } = useAuth()
  const canRemoveClasses = hasContentAdminAction(userProfile, CONTENT_ADMIN_ACTION_KEYS.DELETE_CLASSES)
  const { getExamsByCourse, copyExamQuestions } = useExam()
  const [courses, setCourses] = useState([])
  const [classes, setClasses] = useState([])
  const [subjects, setSubjects] = useState([])
  const [chapters, setChapters] = useState([])
  const [teachers, setTeachers] = useState([])
  const [selectedCourse, setSelectedCourse] = useState("")
  const [classSubjectFilter, setClassSubjectFilter] = useState("")
  const [classChapterFilter, setClassChapterFilter] = useState("")
  const [courseSearchQuery, setCourseSearchQuery] = useState("")
  const [loading, setLoading] = useState(true)
  const [showArchivedClasses, setShowArchivedClasses] = useState(false)

  const [showModal, setShowModal] = useState(false)
  const [editingClass, setEditingClass] = useState(null)
  const [videoType, setVideoType] = useState("youtube")
  const [formData, setFormData] = useState(emptyForm)
  const [imageFile, setImageFile] = useState(null)
  const [teacherImageFile, setTeacherImageFile] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  const [showArchiveModal, setShowArchiveModal] = useState(false)
  const [archiveSourceCourse, setArchiveSourceCourse] = useState("")
  const [archiveClasses, setArchiveClasses] = useState([])
  const [selectedArchiveClasses, setSelectedArchiveClasses] = useState([])
  const [archiveExams, setArchiveExams] = useState([])
  const [selectedArchiveExams, setSelectedArchiveExams] = useState([])
  const [archiveSubject, setArchiveSubject] = useState("")
  const [archiveChapter, setArchiveChapter] = useState("")
  const [archiveCourseSearchQuery, setArchiveCourseSearchQuery] = useState("")
  const [archiveSubmitting, setArchiveSubmitting] = useState(false)

  // Folder browser
  const [allCourseClasses, setAllCourseClasses] = useState([])
  const [currentFolderId, setCurrentFolderId] = useState(ROOT_FOLDER_ID)
  const [folderForm, setFolderForm] = useState(emptyFolderForm)
  const [folderSaving, setFolderSaving] = useState(false)
  const [dragFolderId, setDragFolderId] = useState(null)
  const [dropFolderId, setDropFolderId] = useState(null)
  const [folderPresets, setFolderPresets] = useState(null)
  const [selectedClassIds, setSelectedClassIds] = useState([])
  const [moveTargetFolderId, setMoveTargetFolderId] = useState(ROOT_FOLDER_ID)
  const [moving, setMoving] = useState(false)

  // Import live classes from any course
  const [showImportModal, setShowImportModal] = useState(false)
  const [importSourceCourse, setImportSourceCourse] = useState("")
  const [importCourseSearch, setImportCourseSearch] = useState("")
  const [importTitleSearch, setImportTitleSearch] = useState("")
  const [importClasses, setImportClasses] = useState([])
  const [importLoadedAll, setImportLoadedAll] = useState(false)
  const [importLoading, setImportLoading] = useState(false)
  const [importSelected, setImportSelected] = useState([])
  const [importSubmitting, setImportSubmitting] = useState(false)

  const [confirmDialog, setConfirmDialog] = useState({
    isOpen: false,
    title: "",
    message: "",
    onConfirm: () => {},
  })

  const fullAdmin = isFullAdmin(userProfile)
  const canArchiveExams = fullAdmin || hasAdminPermission(userProfile, ADMIN_PERMISSION_KEYS.EXAMS)

  const [resourceLabels, setResourceLabels] = useState([])
  const [newResourceLabel, setNewResourceLabel] = useState("")

  useEffect(() => {
    getDoc(doc(db, "settings", "resourceLabels"))
      .then((snapshot) => {
        const saved = snapshot.exists() ? snapshot.data()?.labels : []
        setResourceLabels(Array.isArray(saved) ? saved.filter(Boolean) : [])
      })
      .catch((error) => console.error("Could not load resource labels:", error))
  }, [])

  const saveResourceLabels = async (labels) => {
    setResourceLabels(labels)
    try {
      await setDoc(doc(db, "settings", "resourceLabels"), { labels })
    } catch (error) {
      console.error("Could not save resource labels:", error)
      toast({ variant: "error", title: "Could not save label", description: error.message })
    }
  }

  const addResourceLabel = () => {
    const label = newResourceLabel.trim()
    if (!label || resourceLabels.includes(label)) return
    saveResourceLabels([...resourceLabels, label])
    setNewResourceLabel("")
  }

  useEffect(() => {
    Promise.all([fetchCourses(), fetchSubjects(), fetchChapters(), fetchTeachers()]).finally(() => setLoading(false))
  }, [userProfile])

  useEffect(() => {
    if (selectedCourse) fetchClasses()
    else setClasses([])
  }, [selectedCourse, showArchivedClasses])

  useEffect(() => {
    setClassSubjectFilter("")
    setClassChapterFilter("")
    setSelectedClassIds([])
  }, [selectedCourse, showArchivedClasses])

  useEffect(() => {
    setCurrentFolderId(ROOT_FOLDER_ID)
  }, [selectedCourse])

  useEffect(() => {
    setSelectedClassIds([])
  }, [currentFolderId])

  useEffect(() => {
    if (!archiveSourceCourse) {
      setArchiveClasses([])
      setArchiveExams([])
      return
    }
    fetchArchiveClasses(archiveSourceCourse)
    if (canArchiveExams) fetchArchiveExams(archiveSourceCourse)
  }, [archiveSourceCourse, canArchiveExams])

  const fetchCourses = async () => {
    try {
      const snapshot = await getDocs(collection(db, "courses"))
      const data = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))
      const allowedCourseIds = getAllowedCourseIds(userProfile, ADMIN_PERMISSION_KEYS.CLASSES)
      setCourses(allowedCourseIds === null ? data : data.filter((course) => allowedCourseIds.includes(course.id)))
    } catch (error) {
      console.error("Error fetching courses:", error)
      toast({ variant: "error", title: "Error", description: "Failed to load allowed courses." })
    }
  }

  const fetchSubjects = async () => {
    try {
      const snapshot = await getDocs(collection(db, "subjects"))
      setSubjects(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })))
    } catch (error) {
      console.error("Error fetching subjects:", error)
    }
  }

  const fetchChapters = async () => {
    try {
      const snapshot = await getDocs(collection(db, "chapters"))
      setChapters(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })))
    } catch (error) {
      console.error("Error fetching chapters:", error)
    }
  }

  const fetchTeachers = async () => {
    try {
      const snapshot = await getDocs(collection(db, "teachers"))
      setTeachers(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })))
    } catch (error) {
      console.error("Error fetching teachers:", error)
    }
  }

  const fetchClasses = async () => {
    try {
      const snapshot = await getDocs(query(collection(db, "classes"), where("courseId", "==", selectedCourse)))
      const everything = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))
      setAllCourseClasses(everything)
      setClasses(
        everything
          .filter((item) => showArchivedClasses ? isArchivedClass(item) : !isArchivedClass(item))
          .sort((a, b) => Number(a.order || 0) - Number(b.order || 0)),
      )
    } catch (error) {
      console.error("Error fetching classes:", error)
      toast({ variant: "error", title: "Error", description: "Failed to load classes." })
    }
  }

  const fetchArchiveClasses = async (courseId) => {
    try {
      const snapshot = await getDocs(query(collection(db, "classes"), where("courseId", "==", courseId)))
      setArchiveClasses(
        snapshot.docs
          .map((item) => ({ id: item.id, ...item.data() }))
          .filter((item) => !isArchivedClass(item))
          .sort((a, b) => Number(a.order || 0) - Number(b.order || 0)),
      )
    } catch (error) {
      console.error("Error fetching archive classes:", error)
      setArchiveClasses([])
    }
  }

  const fetchArchiveExams = async (courseId) => {
    try {
      const data = await getExamsByCourse(courseId)
      setArchiveExams(data.filter((exam) => !exam.isArchived))
    } catch (error) {
      console.error("Error fetching archive exams:", error)
      setArchiveExams([])
    }
  }

  const getNextActiveClassOrder = async () => {
    try {
      const snapshot = await getDocs(query(collection(db, "classes"), where("courseId", "==", selectedCourse)))
      const active = snapshot.docs.map((item) => item.data()).filter((item) => !isArchivedClass(item))
      if (active.length === 0) return 0
      return Math.max(...active.map((item) => Number(item.order || 0))) + 1
    } catch {
      return 0
    }
  }

  const handleOpenModal = async (classItem = null) => {
    if (classItem) {
      setEditingClass(classItem)
      setFormData({
        ...emptyForm,
        title: classItem.title || "",
        topic: classItem.topic || "",
        chapter: arrayValue(classItem.chapter),
        subject: arrayValue(classItem.subject),
        order: classItem.order || 0,
        duration: classItem.duration || "",
        youtubeLink: classItem.youtubeLink || "",
        hlsLink: classItem.hlsLink || "",
        driveLink: classItem.driveLink || "",
        dailymotionLink: classItem.dailymotionLink || "",
        rumbleLink: classItem.rumbleLink || "",
        teacherName: arrayValue(classItem.teacherName),
        imageType: classItem.imageURL?.startsWith("http") ? "link" : "upload",
        imageLink: classItem.imageURL || "",
        teacherImageType: classItem.teacherImageURL?.startsWith("http") ? "link" : "upload",
        teacherImageLink: classItem.teacherImageURL || "",
        resourceLinks: Array.isArray(classItem.resourceLinks) ? classItem.resourceLinks : [],
        folderId: classFolderId(classItem, getCourseFolders(selectedCourseData)),
      })
      setVideoType(
        classItem.youtubeLink ? "youtube"
          : classItem.driveLink ? "drive"
            : classItem.dailymotionLink ? "dailymotion"
              : classItem.rumbleLink ? "rumble"
                : "hls",
      )
    } else {
      setEditingClass(null)
      setFormData({ ...emptyForm, folderId: currentFolderId, order: await getNextActiveClassOrder() })
      setVideoType("youtube")
    }
    setImageFile(null)
    setTeacherImageFile(null)
    setShowModal(true)
  }

  const closeEditor = () => {
    setShowModal(false)
    setEditingClass(null)
    setImageFile(null)
    setTeacherImageFile(null)
  }

  const selectedVideoUrl = () => {
    if (videoType === "youtube") return formData.youtubeLink
    if (videoType === "drive") return formData.driveLink
    if (videoType === "dailymotion") return formData.dailymotionLink
    if (videoType === "rumble") return formData.rumbleLink
    if (videoType === "hls") return formData.hlsLink
    return ""
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (!selectedCourse) return
    setSubmitting(true)

    try {
      let imageURL = editingClass?.imageURL || ""
      let teacherImageURL = editingClass?.teacherImageURL || ""
      if (imageFile) imageURL = await uploadImageToImgBB(imageFile)
      else if (formData.imageType === "link") imageURL = formData.imageLink
      if (teacherImageFile) teacherImageURL = await uploadImageToImgBB(teacherImageFile)
      else if (formData.teacherImageType === "link") teacherImageURL = formData.teacherImageLink

      const classData = {
        courseId: selectedCourse,
        title: formData.title.trim(),
        topic: formData.topic.trim(),
        chapter: arrayValue(formData.chapter),
        subject: arrayValue(formData.subject),
        order: Number.parseInt(formData.order, 10) || 0,
        duration: formData.duration,
        youtubeLink: videoType === "youtube" ? formData.youtubeLink.trim() : "",
        hlsLink: videoType === "hls" ? formData.hlsLink.trim() : "",
        driveLink: videoType === "drive" ? formData.driveLink.trim() : "",
        dailymotionLink: videoType === "dailymotion" ? formData.dailymotionLink.trim() : "",
        rumbleLink: videoType === "rumble" ? formData.rumbleLink.trim() : "",
        videoURL: selectedVideoUrl().trim(),
        imageURL,
        teacherName: arrayValue(formData.teacherName),
        teacherImageURL,
        resourceLinks: Array.isArray(formData.resourceLinks)
          ? formData.resourceLinks.filter((item) => item?.label?.trim() && item?.url?.trim())
          : [],
        folderId: storedFolderId(formData.folderId),
        updatedAt: serverTimestamp(),
      }

      if (editingClass) {
        // Keep the original upload time intact. Old classes without createdAt remain legacy records.
        await updateDoc(doc(db, "classes", editingClass.id), classData)
      } else {
        // Server time is authoritative, so uploader clock/timezone cannot corrupt the upload date.
        await addDoc(collection(db, "classes"), { ...classData, createdAt: serverTimestamp() })
      }

      // cacheV2Firestore emits a targeted mutation hint. Other students keep their persistent
      // cache and fetch only this changed class document from the server.
      await fetchClasses()
      closeEditor()
      toast({ title: "Success", description: editingClass ? "Class updated successfully!" : "Class created successfully!" })
    } catch (error) {
      console.error("Error saving class:", error)
      toast({ variant: "error", title: "Error", description: `Failed to save class. ${error.message || "Please try again."}` })
    } finally {
      setSubmitting(false)
    }
  }

  const handleDelete = (classId) => {
    setConfirmDialog({
      isOpen: true,
      title: "Delete Class",
      message: "Remove this class? It moves to the Recycle Bin in Settings, where a Full Admin can restore it.",
      variant: "danger",
      confirmText: "Delete",
      onConfirm: async () => {
        try {
          // Goes through the server so the class lands in the Recycle Bin (Settings) instead of vanishing.
          const token = await auth.currentUser?.getIdToken()
          const response = await fetch("/api/version?resource=recycle-bin", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify({ action: "delete-class", classId }),
          })
          const result = await response.json().catch(() => ({}))
          if (!response.ok) throw new Error(result.error || "Failed to delete class")
          await syncChangedDocument("classes", classId).catch(() => null)
          await fetchClasses()
          toast({ title: "Removed", description: "Class moved to the Recycle Bin (Settings)." })
        } catch (error) {
          toast({ variant: "error", title: "Error", description: error.message || "Failed to delete class" })
        }
      },
    })
  }

  const fixAllVideoURLs = () => {
    if (!selectedCourse) return
    setConfirmDialog({
      isOpen: true,
      title: "Fix Video URLs",
      message: "Add videoURL to classes in this course that are missing it?",
      confirmText: "Fix URLs",
      onConfirm: async () => {
        setSubmitting(true)
        try {
          let updatedCount = 0
          for (const item of classes) {
            if (!item.videoURL && (item.youtubeLink || item.hlsLink || item.driveLink || item.dailymotionLink || item.rumbleLink)) {
              const videoURL = item.youtubeLink || item.driveLink || item.dailymotionLink || item.rumbleLink || item.hlsLink
              await updateDoc(doc(db, "classes", item.id), { videoURL, updatedAt: serverTimestamp() })
              updatedCount += 1
            }
          }
          await fetchClasses()
          toast({ title: "Success", description: `Updated ${updatedCount} class(es).` })
        } finally {
          setSubmitting(false)
        }
      },
    })
  }

  const openArchiveModal = () => {
    setShowArchiveModal(true)
    setArchiveSourceCourse("")
    setArchiveClasses([])
    setSelectedArchiveClasses([])
    setArchiveExams([])
    setSelectedArchiveExams([])
    setArchiveSubject("")
    setArchiveChapter("")
    setArchiveCourseSearchQuery("")
  }

  const archiveSourceCourseData = courses.find((course) => course.id === archiveSourceCourse)
  const selectedCourseData = courses.find((course) => course.id === selectedCourse)


  const archiveFilteredClasses = useMemo(() => archiveClasses.filter((item) => {
    const matchesSubject = !archiveSubject || arrayValue(item.subject).includes(archiveSubject)
    const matchesChapter = !archiveChapter || arrayValue(item.chapter).includes(archiveChapter)
    return matchesSubject && matchesChapter
  }), [archiveClasses, archiveSubject, archiveChapter])

  const handleArchiveSubmit = async () => {
    if (selectedArchiveClasses.length === 0 && selectedArchiveExams.length === 0) {
      toast({ variant: "error", title: "Selection Required", description: "Select at least one class or exam." })
      return
    }
    if (!archiveSourceCourseData || archiveSourceCourseData.type !== selectedCourseData?.type) {
      toast({ variant: "error", title: "Course Type Mismatch", description: "Archive source and destination courses must have the same type." })
      return
    }

    setArchiveSubmitting(true)
    try {
      let count = 0
      let nextOrder = classes.length > 0 ? Math.max(...classes.map((item) => Number(item.order || 0))) + 1 : 0
      for (const classId of selectedArchiveClasses) {
        const source = archiveClasses.find((item) => item.id === classId)
        if (!source) continue
        const { id, ...copy } = source
        // Remember which folder the class came from (name + image) so Archive shows the same card.
        const sourceFolders = getCourseFolders(archiveSourceCourseData)
        const sourceFolder = sourceFolders.find((folder) => folder.id === classFolderId(source, sourceFolders))
        const folderTitle = sourceFolder?.title || ""
        const hasChapter = arrayValue(copy.chapter).length > 0
        await addDoc(collection(db, "classes"), {
          ...copy,
          ...(folderTitle ? { archiveFolderTitle: folderTitle, archiveFolderImage: sourceFolder?.imageUrl || "" } : {}),
          ...(folderTitle && !hasChapter ? { chapter: [folderTitle] } : {}),
          courseId: selectedCourse,
          isArchived: true,
          archivedAt: new Date().toISOString(),
          archivedFrom: archiveSourceCourse,
          // Folder ids belong to the source course; archived copies live outside folders.
          folderId: ROOT_FOLDER_ID,
          order: nextOrder,
          createdAt: source.createdAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
        nextOrder += 1
        count += 1
      }

      if (canArchiveExams) {
        for (const examId of selectedArchiveExams) {
          const source = archiveExams.find((item) => item.id === examId)
          if (!source) continue
          const { id, ...copy } = source
          const ref = await addDoc(collection(db, "exams"), {
            ...copy,
            courseId: selectedCourse,
            isArchived: true,
            archivedAt: new Date().toISOString(),
            archivedFrom: archiveSourceCourse,
          })
          try {
            await copyExamQuestions(examId, ref.id)
          } catch (error) {
            console.error("Archived exam created but question copy failed:", error)
          }
          count += 1
        }
      }

      await fetchClasses()
      setShowArchiveModal(false)
      toast({ title: "Success", description: `Archived ${count} item(s).` })
    } catch (error) {
      toast({ variant: "error", title: "Archive Failed", description: error.message || "Failed to archive." })
    } finally {
      setArchiveSubmitting(false)
    }
  }

  const availableClassSubjects = useMemo(() => [...new Set(
    classes.flatMap((item) => arrayValue(item.subject)).filter((value) => value && value !== "archive"),
  )].sort(), [classes])

  const availableClassChapters = useMemo(() => [...new Set(
    classes
      .filter((item) => selectedCourseData?.type !== "batch" || !classSubjectFilter || arrayValue(item.subject).includes(classSubjectFilter))
      .flatMap((item) => arrayValue(item.chapter))
      .filter((value) => value && value !== "archive"),
  )].sort(), [classes, selectedCourseData?.type, classSubjectFilter])

  const filteredClasses = useMemo(() => classes.filter((item) => {
    const subjectMatches = selectedCourseData?.type !== "batch" || !classSubjectFilter || arrayValue(item.subject).includes(classSubjectFilter)
    const chapterMatches = !classChapterFilter || arrayValue(item.chapter).includes(classChapterFilter)
    return subjectMatches && chapterMatches
  }), [classes, selectedCourseData?.type, classSubjectFilter, classChapterFilter])

  const courseSubjects = subjects.filter((item) => !item.courseId || item.courseId === selectedCourse)
  const courseChapters = chapters.filter((item) => !item.courseId || item.courseId === selectedCourse)


  // ===== Folder browser =====
  const courseFolders = useMemo(() => getCourseFolders(selectedCourseData), [selectedCourseData])
  const usesFolders = courseUsesFolders(selectedCourseData)
  const currentFolder = courseFolders.find((folder) => folder.id === currentFolderId) || null
  const breadcrumb = folderPath(courseFolders, currentFolderId)
  const visibleFolders = showArchivedClasses ? [] : childFolders(courseFolders, currentFolderId)
  const allFolderOptions = folderOptions(courseFolders)

  // A folder that was deleted elsewhere must not leave the admin stuck inside it.
  useEffect(() => {
    if (currentFolderId && !courseFolders.some((folder) => folder.id === currentFolderId)) {
      setCurrentFolderId(ROOT_FOLDER_ID)
    }
  }, [currentFolderId, selectedCourseData])

  const folderStats = useMemo(() => {
    const stats = new Map()
    for (const folder of courseFolders) {
      const inside = descendantFolderIds(courseFolders, folder.id)
      stats.set(folder.id, {
        folders: courseFolders.filter((item) => item.parentId === folder.id).length,
        classes: allCourseClasses.filter((item) => !isArchivedClass(item) && inside.has(classFolderId(item, courseFolders))).length,
      })
    }
    return stats
  }, [courseFolders, allCourseClasses])

  const folderClasses = useMemo(() => (
    showArchivedClasses
      ? filteredClasses
      : filteredClasses.filter((item) => classFolderId(item, courseFolders) === currentFolderId)
  ), [filteredClasses, showArchivedClasses, currentFolderId, courseFolders])

  const replaceCourse = (updatedCourse) => {
    setCourses((current) => current.map((course) => course.id === updatedCourse.id ? { ...course, ...updatedCourse } : course))
  }

  const openFolderForm = (folder = null) => {
    setFolderForm({
      ...emptyFolderForm,
      open: true,
      folder,
      title: folder?.title || "",
      order: folder?.order ?? 0,
      imageType: "link",
      imageLink: folder?.imageUrl || "",
    })
    if (!folder) {
      loadFolderPresets()
        .then(setFolderPresets)
        .catch((error) => {
          console.error("Could not load folder presets:", error)
          setFolderPresets([])
        })
    }
  }

  const closeFolderForm = () => setFolderForm(emptyFolderForm)

  // Drag a folder card (or use the arrows) to change its position. Students see the same order.
  const moveFolderTo = async (folderId, targetIndex) => {
    const ids = visibleFolders.map((folder) => folder.id)
    const from = ids.indexOf(folderId)
    if (from < 0 || targetIndex < 0 || targetIndex >= ids.length || from === targetIndex) return
    ids.splice(targetIndex, 0, ids.splice(from, 1)[0])
    try {
      const { course } = await reorderFolders(selectedCourse, currentFolderId, ids)
      replaceCourse(course)
    } catch (error) {
      console.error("Error reordering folders:", error)
      toast({ variant: "error", title: "Order not saved", description: error.message || "Please try again." })
    }
  }

  const selectedFolderPreset = !folderForm.folder && folderForm.presetId
    ? (folderPresets || []).find((item) => item.id === folderForm.presetId) || null
    : null

  const handleFolderSubmit = async (event) => {
    event.preventDefault()
    if (!selectedCourse || folderSaving) return
    const preset = !folderForm.folder && folderForm.presetId
      ? (folderPresets || []).find((item) => item.id === folderForm.presetId)
      : null
    if (preset) {
      setFolderSaving(true)
      try {
        const { course, result } = await applyFolderTree(selectedCourse, currentFolderId, preset.tree)
        replaceCourse(course)
        toast({
          title: "Preset added",
          description: result.created
            ? `${preset.name}: ${result.created} folder(s) created`
            : `${preset.name}: all folders already existed`,
        })
        closeFolderForm()
      } catch (error) {
        console.error("Error applying preset:", error)
        toast({ variant: "error", title: "Preset not added", description: error.message || "Please try again." })
      } finally {
        setFolderSaving(false)
      }
      return
    }
    if (!folderForm.title.trim()) {
      toast({ variant: "error", title: "Name required", description: "Give the folder a name." })
      return
    }
    setFolderSaving(true)
    try {
      let imageUrl = folderForm.imageType === "link" ? folderForm.imageLink : folderForm.folder?.imageUrl || ""
      if (folderForm.imageType === "upload" && folderForm.imageFile) imageUrl = await uploadImageToImgBB(folderForm.imageFile)

      if (folderForm.folder) {
        const { course } = await updateFolder(selectedCourse, folderForm.folder.id, {
          title: folderForm.title,
          imageUrl,
          order: folderForm.order,
        })
        replaceCourse(course)
        toast({ title: "Folder updated", description: folderForm.title.trim() })
      } else {
        const { course, result } = await createFolder(selectedCourse, {
          title: folderForm.title,
          parentId: currentFolderId,
          imageUrl,
        })
        replaceCourse(course)
        // Like a computer: the new folder opens right away.
        setCurrentFolderId(result.id)
        toast({ title: "Folder created", description: result.title })
      }
      closeFolderForm()
    } catch (error) {
      console.error("Error saving folder:", error)
      toast({ variant: "error", title: "Folder not saved", description: error.message || "Please try again." })
    } finally {
      setFolderSaving(false)
    }
  }

  const handleDeleteFolder = (folder) => {
    setConfirmDialog({
      isOpen: true,
      title: "Delete folder",
      message: `Delete "${folder.title}"? Only empty folders can be deleted, so no class will be lost.`,
      variant: "danger",
      confirmText: "Delete folder",
      onConfirm: async () => {
        try {
          const { course } = await deleteFolder(selectedCourse, folder.id, allCourseClasses)
          replaceCourse(course)
          toast({ title: "Folder deleted", description: folder.title })
        } catch (error) {
          toast({ variant: "error", title: "Cannot delete folder", description: error.message })
        }
      },
    })
  }

  const handleLayoutChange = async (layout) => {
    try {
      const { course } = await setCourseLayout(selectedCourse, layout)
      replaceCourse(course)
      toast({
        title: "Student view updated",
        description: layout === "folders" ? "Students now see folders." : "Students now see the old Subject / Chapter view.",
      })
    } catch (error) {
      toast({ variant: "error", title: "Not updated", description: error.message })
    }
  }

  const toggleClassSelection = (classId) => {
    setSelectedClassIds((current) => current.includes(classId) ? current.filter((id) => id !== classId) : [...current, classId])
  }

  // Bulk remove is for Full Admins only; the server enforces it too.
  const handleRemoveSelected = () => {
    if (!isFullAdmin(userProfile) || !selectedClassIds.length) return
    const ids = [...selectedClassIds]
    setConfirmDialog({
      isOpen: true,
      title: "Remove selected classes",
      message: `Remove ${ids.length} selected class(es)? They move to the Recycle Bin in Settings, where they can be restored.`,
      variant: "danger",
      confirmText: `Remove ${ids.length}`,
      onConfirm: async () => {
        try {
          const token = await auth.currentUser?.getIdToken()
          const response = await fetch("/api/version?resource=recycle-bin", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify({ action: "delete-classes", classIds: ids }),
          })
          const result = await response.json().catch(() => ({}))
          if (!response.ok) throw new Error(result.error || "Failed to remove classes")
          await Promise.all(ids.map((id) => syncChangedDocument("classes", id).catch(() => null)))
          setSelectedClassIds([])
          await fetchClasses()
          toast({ title: "Removed", description: `${result.removed ?? ids.length} class(es) moved to the Recycle Bin.` })
        } catch (error) {
          toast({ variant: "error", title: "Error", description: error.message || "Failed to remove classes" })
        }
      },
    })
  }

  const handleMoveSelected = async () => {
    if (!selectedClassIds.length) return
    setMoving(true)
    try {
      for (const classId of selectedClassIds) {
        await updateDoc(doc(db, "classes", classId), { folderId: storedFolderId(moveTargetFolderId), updatedAt: serverTimestamp() })
      }
      toast({
        title: "Classes moved",
        description: `${selectedClassIds.length} class(es) moved to ${folderPathLabel(courseFolders, moveTargetFolderId)}.`,
      })
      setSelectedClassIds([])
      await fetchClasses()
    } catch (error) {
      toast({ variant: "error", title: "Move failed", description: error.message })
    } finally {
      setMoving(false)
    }
  }

  // ===== Import live classes from any course =====
  const openImportModal = () => {
    setShowImportModal(true)
    setImportSourceCourse("")
    setImportCourseSearch("")
    setImportTitleSearch("")
    setImportClasses([])
    setImportLoadedAll(false)
    setImportSelected([])
  }

  const loadImportCourse = async (courseId) => {
    setImportSourceCourse(courseId)
    setImportSelected([])
    setImportLoadedAll(false)
    if (!courseId) {
      setImportClasses([])
      return
    }
    setImportLoading(true)
    try {
      const snapshot = await getDocs(query(collection(db, "classes"), where("courseId", "==", courseId)))
      setImportClasses(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })).sort((a, b) => Number(a.order || 0) - Number(b.order || 0)))
    } catch (error) {
      toast({ variant: "error", title: "Could not load classes", description: error.message })
    } finally {
      setImportLoading(false)
    }
  }

  // Searching every course reads all classes once, so it only runs when asked.
  const loadAllImportClasses = async () => {
    setImportSourceCourse("")
    setImportSelected([])
    setImportLoading(true)
    try {
      const snapshot = await getDocs(collection(db, "classes"))
      setImportClasses(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })))
      setImportLoadedAll(true)
    } catch (error) {
      toast({ variant: "error", title: "Search failed", description: error.message })
    } finally {
      setImportLoading(false)
    }
  }

  const courseTitleById = useMemo(() => new Map(courses.map((course) => [course.id, course.title])), [courses])

  const importResults = useMemo(() => {
    const needle = importTitleSearch.trim().toLowerCase()
    return importClasses
      .filter((item) => item.courseId !== selectedCourse || !importLoadedAll)
      .filter((item) => !needle || String(item.title || "").toLowerCase().includes(needle) || String(item.topic || "").toLowerCase().includes(needle))
      .slice(0, 300)
  }, [importClasses, importTitleSearch, importLoadedAll, selectedCourse])

  const handleImportSubmit = async () => {
    if (!importSelected.length || !selectedCourse) return
    setImportSubmitting(true)
    try {
      let nextOrder = await getNextActiveClassOrder()
      let count = 0
      for (const classId of importSelected) {
        const source = importClasses.find((item) => item.id === classId)
        if (!source) continue
        // Strip identity, archive markers and course-specific links; keep the video, PDFs and images.
        const {
          id,
          isArchived,
          archivedAt,
          archivedFrom,
          classGroupId,
          createdAt,
          updatedAt,
          folderId,
          ...copy
        } = source
        await addDoc(collection(db, "classes"), {
          ...copy,
          subject: arrayValue(copy.subject).filter((value) => value !== "archive"),
          chapter: arrayValue(copy.chapter).filter((value) => value !== "archive"),
          courseId: selectedCourse,
          folderId: storedFolderId(currentFolderId),
          isArchived: false,
          importedFrom: { courseId: source.courseId || "", classId: source.id },
          order: nextOrder,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
        nextOrder += 1
        count += 1
      }
      toast({ title: "Classes added", description: `${count} live class(es) added to ${folderPathLabel(courseFolders, currentFolderId)}.` })
      setShowImportModal(false)
      await fetchClasses()
    } catch (error) {
      toast({ variant: "error", title: "Import failed", description: error.message })
    } finally {
      setImportSubmitting(false)
    }
  }

  if (loading) return <div className="p-8 text-center text-muted-foreground">Loading classes...</div>

  return (
    <div>
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="mb-8">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold mb-2">Manage Classes</h1>
            <p className="text-muted-foreground">Create and manage course classes. Changes sync to students without clearing their persistent cache.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={fixAllVideoURLs} disabled={!selectedCourse || submitting} className="flex items-center gap-1.5 px-3 py-2 bg-muted hover:bg-muted/80 rounded-lg text-sm disabled:opacity-50"><Wrench className="w-4 h-4" />Fix Video URLs</button>
            <button onClick={openArchiveModal} disabled={!selectedCourse} className="flex items-center gap-1.5 px-3 py-2 bg-secondary text-secondary-foreground rounded-lg text-sm disabled:opacity-50"><Archive className="w-4 h-4" />Archive</button>
            <button onClick={() => openFolderForm()} disabled={!selectedCourse || showArchivedClasses} className="flex items-center gap-1.5 px-3 py-2 bg-secondary text-secondary-foreground rounded-lg text-sm disabled:opacity-50"><FolderPlus className="w-4 h-4" />New Folder</button>
            <button onClick={openImportModal} disabled={!selectedCourse || showArchivedClasses} className="flex items-center gap-1.5 px-3 py-2 bg-secondary text-secondary-foreground rounded-lg text-sm disabled:opacity-50"><Download className="w-4 h-4" />Add from other course</button>
            <button onClick={() => handleOpenModal()} disabled={!selectedCourse} className="flex items-center gap-1.5 px-3 py-2 bg-primary text-primary-foreground rounded-lg text-sm disabled:opacity-50"><Plus className="w-4 h-4" />Add Class</button>
          </div>
        </div>
      </motion.div>

      <div className="mb-6">
        <label className="block text-xs font-medium mb-1.5">Select Course</label>
        <input value={courseSearchQuery} onChange={(event) => setCourseSearchQuery(event.target.value)} placeholder="Search allowed courses..." className="w-full px-3 py-2 text-sm bg-card border border-border rounded-lg mb-2" />
        <select value={selectedCourse} onChange={(event) => setSelectedCourse(event.target.value)} className="w-full px-3 py-2 text-sm bg-card border border-border rounded-lg">
          <option value="">Choose a course...</option>
          {courses.filter((course) => course.title?.toLowerCase().includes(courseSearchQuery.toLowerCase())).map((course) => <option key={course.id} value={course.id}>{course.title} ({course.type})</option>)}
        </select>
      </div>

      {selectedCourse && (
        <>
          <div className="mb-4 flex gap-2 border-b border-border">
            <button onClick={() => setShowArchivedClasses(false)} className={`px-4 py-2 text-sm font-medium border-b-2 ${!showArchivedClasses ? "border-primary text-primary" : "border-transparent text-muted-foreground"}`}>Active Classes</button>
            <button onClick={() => setShowArchivedClasses(true)} className={`px-4 py-2 text-sm font-medium border-b-2 ${showArchivedClasses ? "border-primary text-primary" : "border-transparent text-muted-foreground"}`}>Archived Classes</button>
          </div>

          {!showArchivedClasses && (
            <div className="mb-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <nav className="flex flex-wrap items-center gap-1 text-sm" aria-label="Folder path">
                {currentFolderId && (
                  <button onClick={() => setCurrentFolderId(currentFolder?.parentId || ROOT_FOLDER_ID)} className="mr-1 p-1.5 rounded-lg hover:bg-muted" title="Up one folder"><ArrowLeft className="w-4 h-4" /></button>
                )}
                <button onClick={() => setCurrentFolderId(ROOT_FOLDER_ID)} className={`flex items-center gap-1.5 px-2 py-1 rounded-lg hover:bg-muted ${!currentFolderId ? "font-semibold text-primary" : "text-muted-foreground"}`}><Home className="w-4 h-4" />{selectedCourseData?.title || "Course"}</button>
                {breadcrumb.map((folder) => (
                  <span key={folder.id} className="flex items-center gap-1">
                    <ChevronRight className="w-4 h-4 text-muted-foreground" />
                    <button onClick={() => setCurrentFolderId(folder.id)} className={`px-2 py-1 rounded-lg hover:bg-muted ${folder.id === currentFolderId ? "font-semibold text-primary" : "text-muted-foreground"}`}>{folder.title}</button>
                  </span>
                ))}
              </nav>
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                Student view
                <select value={usesFolders ? "folders" : "legacy"} onChange={(event) => handleLayoutChange(event.target.value)} className="px-2 py-1.5 bg-card border border-border rounded-lg text-xs text-foreground">
                  <option value="folders">Folders</option>
                  <option value="legacy">Subject / Chapter (old)</option>
                </select>
              </label>
            </div>
          )}

          {!showArchivedClasses && !usesFolders && courseFolders.length === 0 && !currentFolderId && (
            <div className="mb-4 p-3 rounded-lg border border-dashed border-border text-sm text-muted-foreground">
              Click <span className="font-medium text-foreground">New Folder</span> to start organising this course in folders (for example Physics → Chapter 1). Students switch to the folder view as soon as the first folder is created.
            </div>
          )}

          {!showArchivedClasses && (
            <div className="mb-6 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
              {visibleFolders.map((folder, folderIndex) => {
                const stats = folderStats.get(folder.id) || { folders: 0, classes: 0 }
                return (
                  <div
                    key={folder.id}
                    role="button"
                    tabIndex={0}
                    draggable
                    onDragStart={() => setDragFolderId(folder.id)}
                    onDragOver={(event) => { event.preventDefault(); if (dragFolderId && dragFolderId !== folder.id) setDropFolderId(folder.id) }}
                    onDragLeave={() => setDropFolderId((current) => (current === folder.id ? null : current))}
                    onDrop={(event) => { event.preventDefault(); if (dragFolderId) moveFolderTo(dragFolderId, folderIndex); setDragFolderId(null); setDropFolderId(null) }}
                    onDragEnd={() => { setDragFolderId(null); setDropFolderId(null) }}
                    onClick={() => setCurrentFolderId(folder.id)}
                    onKeyDown={(event) => { if (event.key === "Enter") setCurrentFolderId(folder.id) }}
                    className={`group relative bg-card border rounded-xl overflow-hidden cursor-pointer hover:border-primary/60 hover:shadow-md transition-all ${dropFolderId === folder.id ? "border-primary ring-2 ring-primary/40" : "border-border"} ${dragFolderId === folder.id ? "opacity-40" : ""}`}
                  >
                    <div className="aspect-[4/3] bg-primary/10 flex items-center justify-center overflow-hidden">
                      {folder.imageUrl ? <img src={folder.imageUrl} alt={folder.title} className="w-full h-full object-cover" loading="lazy" onError={(event) => { event.currentTarget.style.display = "none" }} /> : <Folder className="w-14 h-14 text-primary fill-primary/20" />}
                    </div>
                    <div className="p-3">
                      <p className="font-semibold text-sm truncate" title={folder.title}>{folder.title}</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">{stats.folders ? `${stats.folders} folder${stats.folders > 1 ? "s" : ""} · ` : ""}{stats.classes} class{stats.classes === 1 ? "" : "es"}</p>
                    </div>
                    <div className="absolute top-2 left-2 flex gap-1 opacity-100 sm:opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                      <button onClick={(event) => { event.stopPropagation(); moveFolderTo(folder.id, folderIndex - 1) }} disabled={folderIndex === 0} className="p-1.5 rounded-md bg-background/90 border border-border hover:bg-muted disabled:opacity-30" title="Move earlier"><ChevronLeft className="w-3.5 h-3.5" /></button>
                      <button onClick={(event) => { event.stopPropagation(); moveFolderTo(folder.id, folderIndex + 1) }} disabled={folderIndex === visibleFolders.length - 1} className="p-1.5 rounded-md bg-background/90 border border-border hover:bg-muted disabled:opacity-30" title="Move later"><ChevronRight className="w-3.5 h-3.5" /></button>
                    </div>
                    <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                      <button onClick={(event) => { event.stopPropagation(); openFolderForm(folder) }} className="p-1.5 rounded-md bg-background/90 border border-border hover:bg-muted" title="Rename / change image"><Pencil className="w-3.5 h-3.5" /></button>
                      <button onClick={(event) => { event.stopPropagation(); handleDeleteFolder(folder) }} className="p-1.5 rounded-md bg-background/90 border border-border text-red-500 hover:bg-red-500/10" title="Delete empty folder"><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
                  </div>
                )
              })}
              <button onClick={() => openFolderForm()} className="aspect-auto min-h-[150px] border-2 border-dashed border-border rounded-xl flex flex-col items-center justify-center gap-2 text-muted-foreground hover:border-primary/60 hover:text-primary transition-colors">
                <FolderPlus className="w-8 h-8" />
                <span className="text-sm font-medium">{currentFolderId ? "New folder here" : "New folder"}</span>
              </button>
            </div>
          )}

          <div className="mb-3 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <h2 className="text-lg font-semibold">
              {showArchivedClasses ? "Archived classes" : currentFolder ? `Classes in ${currentFolder.title}` : courseFolders.length ? "Classes not in any folder" : "Classes"}
              <span className="ml-2 text-xs text-muted-foreground font-normal">{folderClasses.length}</span>
            </h2>
            <div className="flex gap-2">
              {!showArchivedClasses && (
                <button onClick={() => handleOpenModal()} className="flex items-center gap-1.5 px-3 py-2 bg-primary text-primary-foreground rounded-lg text-sm"><Plus className="w-4 h-4" />Add class here</button>
              )}
              {!showArchivedClasses && (
                <button onClick={openImportModal} className="flex items-center gap-1.5 px-3 py-2 bg-muted hover:bg-muted/80 rounded-lg text-sm"><Download className="w-4 h-4" />From other course</button>
              )}
            </div>
          </div>

          <div className={`mb-4 grid gap-3 ${selectedCourseData?.type === "batch" ? "sm:grid-cols-2" : "sm:grid-cols-1"}`}>
            {selectedCourseData?.type === "batch" && (
              <FilterSelect label="Filter by Subject" value={classSubjectFilter} onChange={(value) => { setClassSubjectFilter(value); setClassChapterFilter("") }} options={availableClassSubjects} />
            )}
            <FilterSelect label="Filter by Chapter" value={classChapterFilter} onChange={setClassChapterFilter} options={availableClassChapters} />
          </div>

          {!showArchivedClasses && selectedClassIds.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-2 p-3 rounded-lg border border-primary/40 bg-primary/5 text-sm">
              <span className="font-medium">{selectedClassIds.length} selected</span>
              <span className="text-muted-foreground">Move to</span>
              <select value={moveTargetFolderId} onChange={(event) => setMoveTargetFolderId(event.target.value)} className="px-2 py-1.5 bg-card border border-border rounded-lg text-sm">
                <option value={ROOT_FOLDER_ID}>Course root (no folder)</option>
                {allFolderOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
              </select>
              <button onClick={handleMoveSelected} disabled={moving || moveTargetFolderId === currentFolderId} className="px-3 py-1.5 bg-primary text-primary-foreground rounded-lg disabled:opacity-50">{moving ? "Moving..." : "Move"}</button>
              {isFullAdmin(userProfile) && <button onClick={handleRemoveSelected} className="px-3 py-1.5 bg-red-500/10 text-red-500 rounded-lg">Remove selected</button>}
              <button onClick={() => setSelectedClassIds([])} className="px-3 py-1.5 bg-muted rounded-lg">Clear</button>
            </div>
          )}

          <div className="bg-card border border-border rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[800px]">
                <thead className="bg-muted"><tr>{!showArchivedClasses && <th className="p-3 w-10"><input type="checkbox" aria-label="Select all classes" checked={folderClasses.length > 0 && folderClasses.every((item) => selectedClassIds.includes(item.id))} onChange={(event) => setSelectedClassIds(event.target.checked ? folderClasses.map((item) => item.id) : [])} /></th>}<th className="text-left p-3 text-xs">Title</th>{selectedCourseData?.type === "batch" && <th className="text-left p-3 text-xs">Subject</th>}<th className="text-left p-3 text-xs">Chapter</th><th className="text-left p-3 text-xs">PDF</th><th className="text-left p-3 text-xs">Order</th><th className="text-right p-3 text-xs">Actions</th></tr></thead>
                <tbody className="divide-y divide-border">
                  {folderClasses.map((item) => (
                    <tr key={item.id} className="hover:bg-muted/50">
                      {!showArchivedClasses && <td className="p-3"><input type="checkbox" aria-label={`Select ${item.title}`} checked={selectedClassIds.includes(item.id)} onChange={() => toggleClassSelection(item.id)} /></td>}
                      <td className="p-3 text-sm"><span className="font-medium">{item.title}</span>{showArchivedClasses && <span className="ml-2 px-2 py-0.5 bg-orange-500/10 text-orange-500 rounded text-[11px]">Archived</span>}{item.importedFrom && <span className="ml-2 px-2 py-0.5 bg-sky-500/10 text-sky-500 rounded text-[11px]" title={`Copied from ${courseTitleById.get(item.importedFrom.courseId) || "another course"}`}>Imported</span>}</td>
                      {selectedCourseData?.type === "batch" && <td className="p-3 text-xs text-muted-foreground">{arrayValue(item.subject).join(", ") || "N/A"}</td>}
                      <td className="p-3 text-xs text-muted-foreground">{arrayValue(item.chapter).join(", ") || "N/A"}</td>
                      <td className="p-3 text-xs">{Array.isArray(item.resourceLinks) && item.resourceLinks.length ? item.resourceLinks.length : "—"}</td>
                      <td className="p-3 text-xs">{item.order ?? 0}</td>
                      <td className="p-3"><div className="flex justify-end gap-2"><button onClick={() => handleOpenModal(item)} className="px-3 py-1.5 text-xs bg-primary/10 text-primary rounded-lg">Edit</button>{canRemoveClasses && <button onClick={() => handleDelete(item.id)} className="px-3 py-1.5 text-xs bg-red-500/10 text-red-500 rounded-lg">Delete</button>}</div></td>
                    </tr>
                  ))}
                  {folderClasses.length === 0 && <tr><td colSpan={7} className="p-8 text-center text-muted-foreground">{showArchivedClasses ? "No archived classes." : currentFolder ? "This folder has no classes yet. Use \"Add class here\" or \"From other course\"." : "No classes here."}</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {showModal && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-xl w-full max-w-4xl max-h-[92vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-5"><h2 className="text-xl font-bold">{editingClass ? "Edit Class" : "Add Class"}</h2><button onClick={closeEditor} className="p-2 hover:bg-muted rounded-lg"><X className="w-5 h-5" /></button></div>
            <form onSubmit={handleSubmit} className="space-y-5">
              <div className="grid md:grid-cols-2 gap-4">
                <TextField label="Class title" required value={formData.title} onChange={(value) => setFormData((data) => ({ ...data, title: value }))} />
                <TextField label="Order" type="number" value={formData.order} onChange={(value) => setFormData((data) => ({ ...data, order: value }))} />
              </div>

              <div>
                <span className="block text-sm font-medium mb-1.5">Topic</span>
                <RichTextField
                  value={formData.topic}
                  onChange={(value) => setFormData((data) => ({ ...data, topic: value }))}
                  placeholder="Write the topic. Pasted links (e.g. Google Drive) become clickable for students."
                  minHeight={110}
                />
              </div>

              <label className="block">
                <span className="block text-sm font-medium mb-1.5">Folder</span>
                <select value={formData.folderId} onChange={(event) => setFormData((data) => ({ ...data, folderId: event.target.value }))} className="w-full px-3 py-2 bg-background border border-border rounded-lg">
                  <option value={ROOT_FOLDER_ID}>Course root (no folder)</option>
                  {allFolderOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                </select>
              </label>

              <div>
                <label className="block text-sm font-medium mb-2">Video source</label>
                <div className="flex flex-wrap gap-2 mb-3">{["youtube", "drive", "rumble", "hls"].map((type) => <button key={type} type="button" onClick={() => setVideoType(type)} className={`px-3 py-1.5 rounded-lg text-sm capitalize ${videoType === type ? "bg-primary text-primary-foreground" : "bg-muted"}`}>{type}</button>)}</div>
                <TextField label={`${videoType} URL`} required value={formData[`${videoType}Link`] || ""} onChange={(value) => setFormData((data) => ({ ...data, [`${videoType}Link`]: value }))} placeholder="https://..." />
              </div>

              <ImageField label="Class image" type={formData.imageType} link={formData.imageLink} onType={(value) => setFormData((data) => ({ ...data, imageType: value }))} onLink={(value) => setFormData((data) => ({ ...data, imageLink: value }))} onFile={setImageFile} />

              <div>
                <div className="flex items-center justify-between mb-2"><label className="text-sm font-medium">Resource links</label><button type="button" onClick={() => setFormData((data) => ({ ...data, resourceLinks: [...data.resourceLinks, { label: "", url: "" }] }))} className="text-sm text-primary">+ Add resource</button></div>
                <div className="mb-3 rounded-lg border border-border bg-muted/30 p-3 space-y-2">
                  <p className="text-xs text-muted-foreground">Saved labels: click one to add a resource with that label, then paste the link.</p>
                  <div className="flex flex-wrap gap-2">
                    {resourceLabels.map((label) => (
                      <span key={label} className="inline-flex items-center rounded-full border border-border bg-background text-sm">
                        <button type="button" onClick={() => setFormData((data) => ({ ...data, resourceLinks: [...data.resourceLinks, { label, url: "" }] }))} className="pl-3 pr-2 py-1 hover:text-primary">+ {label}</button>
                        <button type="button" title="Remove this label" onClick={() => saveResourceLabels(resourceLabels.filter((item) => item !== label))} className="pr-2 text-muted-foreground hover:text-red-500"><X className="w-3 h-3" /></button>
                      </span>
                    ))}
                    {resourceLabels.length === 0 && <span className="text-xs text-muted-foreground">No saved labels yet.</span>}
                  </div>
                  <div className="flex gap-2">
                    <input value={newResourceLabel} onChange={(event) => setNewResourceLabel(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addResourceLabel() } }} placeholder="New label (e.g. Lecture Sheet)" className="flex-1 px-3 py-1.5 bg-background border border-border rounded-lg text-sm" />
                    <button type="button" onClick={addResourceLabel} disabled={!newResourceLabel.trim()} className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-sm disabled:opacity-50">Save label</button>
                  </div>
                </div>
                <div className="space-y-2">{formData.resourceLinks.map((resource, index) => <div key={index} className="grid grid-cols-[1fr_2fr_auto] gap-2"><input value={resource.label || ""} onChange={(event) => setFormData((data) => ({ ...data, resourceLinks: data.resourceLinks.map((item, i) => i === index ? { ...item, label: event.target.value } : item) }))} placeholder="Label" className="px-3 py-2 bg-background border border-border rounded-lg text-sm" /><input value={resource.url || ""} onChange={(event) => setFormData((data) => ({ ...data, resourceLinks: data.resourceLinks.map((item, i) => i === index ? { ...item, url: event.target.value } : item) }))} placeholder="https://..." className="px-3 py-2 bg-background border border-border rounded-lg text-sm" /><button type="button" onClick={() => setFormData((data) => ({ ...data, resourceLinks: data.resourceLinks.filter((_, i) => i !== index) }))} className="p-2 text-red-500"><X className="w-4 h-4" /></button></div>)}</div>
              </div>

              <div className="flex gap-3 pt-3 border-t border-border"><button type="button" onClick={closeEditor} className="flex-1 py-2 bg-muted rounded-lg">Cancel</button><button type="submit" disabled={submitting} className="flex-1 py-2 bg-primary text-primary-foreground rounded-lg disabled:opacity-50">{submitting ? "Saving..." : editingClass ? "Update Class" : "Create Class"}</button></div>
            </form>
          </div>
        </div>
      )}

      {showArchiveModal && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-xl w-full max-w-4xl max-h-[92vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-5"><h2 className="text-xl font-bold">Archive from another course</h2><button onClick={() => setShowArchiveModal(false)} className="p-2 hover:bg-muted rounded-lg"><X className="w-5 h-5" /></button></div>
            <input value={archiveCourseSearchQuery} onChange={(event) => setArchiveCourseSearchQuery(event.target.value)} placeholder="Search source course..." className="w-full px-3 py-2 bg-background border border-border rounded-lg mb-2" />
            <select value={archiveSourceCourse} onChange={(event) => { setArchiveSourceCourse(event.target.value); setSelectedArchiveClasses([]); setSelectedArchiveExams([]) }} className="w-full px-3 py-2 bg-background border border-border rounded-lg mb-4"><option value="">Choose source course...</option>{courses.filter((course) => course.id !== selectedCourse && course.type === selectedCourseData?.type && course.title?.toLowerCase().includes(archiveCourseSearchQuery.toLowerCase())).map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}</select>

            {archiveSourceCourse && (
              <>
                <div className="grid md:grid-cols-2 gap-3 mb-4">
                  <FilterSelect label="Archive subject" value={archiveSubject} onChange={setArchiveSubject} options={[...new Set(archiveClasses.flatMap((item) => arrayValue(item.subject)).filter(Boolean))].sort()} />
                  <FilterSelect label="Archive chapter" value={archiveChapter} onChange={setArchiveChapter} options={[...new Set(archiveClasses.flatMap((item) => arrayValue(item.chapter)).filter(Boolean))].sort()} />
                </div>
                <h3 className="font-semibold mb-2">Classes</h3>
                <div className="max-h-56 overflow-y-auto space-y-2 mb-5">{archiveFilteredClasses.map((item) => <label key={item.id} className="flex items-center gap-3 p-3 border border-border rounded-lg"><input type="checkbox" checked={selectedArchiveClasses.includes(item.id)} onChange={() => setSelectedArchiveClasses((current) => current.includes(item.id) ? current.filter((id) => id !== item.id) : [...current, item.id])} /><span className="text-sm">{item.title}</span></label>)}{archiveFilteredClasses.length === 0 && <p className="text-sm text-muted-foreground">No classes found.</p>}</div>

                {canArchiveExams && <><h3 className="font-semibold mb-2">Exams</h3><div className="max-h-44 overflow-y-auto space-y-2 mb-5">{archiveExams.map((exam) => <label key={exam.id} className="flex items-center gap-3 p-3 border border-border rounded-lg"><input type="checkbox" checked={selectedArchiveExams.includes(exam.id)} onChange={() => setSelectedArchiveExams((current) => current.includes(exam.id) ? current.filter((id) => id !== exam.id) : [...current, exam.id])} /><span className="text-sm">{exam.title}</span></label>)}{archiveExams.length === 0 && <p className="text-sm text-muted-foreground">No exams found.</p>}</div></>}
              </>
            )}

            <div className="flex gap-3 pt-3 border-t border-border"><button onClick={() => setShowArchiveModal(false)} className="flex-1 py-2 bg-muted rounded-lg">Cancel</button><button onClick={handleArchiveSubmit} disabled={archiveSubmitting || (!selectedArchiveClasses.length && !selectedArchiveExams.length)} className="flex-1 py-2 bg-primary text-primary-foreground rounded-lg disabled:opacity-50">{archiveSubmitting ? "Archiving..." : "Archive selected"}</button></div>
          </div>
        </div>
      )}

      {folderForm.open && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleFolderSubmit} className="bg-card border border-border rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold flex items-center gap-2"><FolderPlus className="w-5 h-5 text-primary" />{folderForm.folder ? "Edit folder" : "New folder"}</h2>
              <button type="button" onClick={closeFolderForm} className="p-2 hover:bg-muted rounded-lg"><X className="w-5 h-5" /></button>
            </div>
            {!folderForm.folder && (
              <p className="text-xs text-muted-foreground">Inside: <span className="font-medium text-foreground">{currentFolder ? folderPathLabel(courseFolders, currentFolderId) : selectedCourseData?.title}</span></p>
            )}
            {!folderForm.folder && (
              <label className="block">
                <span className="block text-sm font-medium mb-1.5">Preset</span>
                <select
                  value={folderForm.presetId}
                  onChange={(event) => setFolderForm((form) => ({ ...form, presetId: event.target.value }))}
                  className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  <option value="">No preset — single folder</option>
                  {(folderPresets || []).map((preset) => (
                    <option key={preset.id} value={preset.id}>{preset.name} ({countTreeFolders(preset.tree)} folders)</option>
                  ))}
                </select>
                {folderPresets === null && <span className="block text-xs text-muted-foreground mt-1">Loading presets…</span>}
                {folderPresets?.length === 0 && <span className="block text-xs text-muted-foreground mt-1">No presets yet. Create them in Admin → Folder Presets.</span>}
              </label>
            )}
            {selectedFolderPreset ? (
              <div className="border border-border rounded-lg p-3 bg-muted/30 max-h-56 overflow-y-auto">
                <p className="text-xs font-medium mb-2">These folders will be created here:</p>
                {presetPreviewLines(selectedFolderPreset.tree).map((line, index) => (
                  <div key={index} className="text-sm flex items-center gap-1.5" style={{ paddingLeft: line.depth * 16 }}>
                    <Folder className="w-3.5 h-3.5 text-primary flex-shrink-0" />
                    <span className="truncate">{line.title}</span>
                  </div>
                ))}
              </div>
            ) : (<>
            <label className="block">
              <span className="block text-sm font-medium mb-1.5">Folder name</span>
              <input autoFocus value={folderForm.title} onChange={(event) => setFolderForm((form) => ({ ...form, title: event.target.value }))} placeholder="e.g. Physics or Chapter 1" className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary" />
            </label>
            {folderForm.folder && (
              <TextField label="Order (smaller shows first)" type="number" value={folderForm.order} onChange={(value) => setFolderForm((form) => ({ ...form, order: value }))} />
            )}
            <ImageField label="Folder image (optional)" type={folderForm.imageType} link={folderForm.imageLink} onType={(value) => setFolderForm((form) => ({ ...form, imageType: value }))} onLink={(value) => setFolderForm((form) => ({ ...form, imageLink: value }))} onFile={(file) => setFolderForm((form) => ({ ...form, imageFile: file }))} />
            </>)}
            <div className="flex gap-3 pt-2">
              <button type="button" onClick={closeFolderForm} className="flex-1 py-2 bg-muted rounded-lg">Cancel</button>
              <button type="submit" disabled={folderSaving || (!selectedFolderPreset && !folderForm.title.trim())} className="flex-1 py-2 bg-primary text-primary-foreground rounded-lg disabled:opacity-50">{folderSaving ? "Saving..." : folderForm.folder ? "Save" : selectedFolderPreset ? "Create folders" : "Create & open"}</button>
            </div>
          </form>
        </div>
      )}

      {showImportModal && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-xl w-full max-w-4xl max-h-[92vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-2"><h2 className="text-xl font-bold">Add live classes from another course</h2><button onClick={() => setShowImportModal(false)} className="p-2 hover:bg-muted rounded-lg"><X className="w-5 h-5" /></button></div>
            <p className="text-sm text-muted-foreground mb-5">Selected classes are copied into <span className="font-medium text-foreground">{folderPathLabel(courseFolders, currentFolderId)}</span> as normal live classes (not archive). Video, PDF and images come along; the original stays where it is.</p>

            <div className="grid md:grid-cols-2 gap-3 mb-3">
              <div>
                <span className="block text-xs font-medium mb-1.5">1. Pick a course…</span>
                <input value={importCourseSearch} onChange={(event) => setImportCourseSearch(event.target.value)} placeholder="Search course..." className="w-full px-3 py-2 bg-background border border-border rounded-lg mb-2 text-sm" />
                <select value={importSourceCourse} onChange={(event) => loadImportCourse(event.target.value)} className="w-full px-3 py-2 bg-background border border-border rounded-lg text-sm">
                  <option value="">Choose source course...</option>
                  {courses.filter((course) => course.id !== selectedCourse && course.title?.toLowerCase().includes(importCourseSearch.toLowerCase())).map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}
                </select>
              </div>
              <div>
                <span className="block text-xs font-medium mb-1.5">2. …or search class title</span>
                <div className="relative mb-2">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input value={importTitleSearch} onChange={(event) => setImportTitleSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !importSourceCourse && !importLoadedAll) loadAllImportClasses() }} placeholder="Type a class title..." className="w-full pl-9 pr-3 py-2 bg-background border border-border rounded-lg text-sm" />
                </div>
                {!importSourceCourse && !importLoadedAll && (
                  <button type="button" onClick={loadAllImportClasses} disabled={importLoading} className="w-full px-3 py-2 bg-muted hover:bg-muted/80 rounded-lg text-sm disabled:opacity-50">{importLoading ? "Loading..." : "Search in all courses"}</button>
                )}
              </div>
            </div>

            {(importSourceCourse || importLoadedAll) && (
              <>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="font-semibold text-sm">{importLoading ? "Loading classes..." : `${importResults.length} class(es)${importResults.length === 300 ? " (first 300 — type more to narrow)" : ""}`}</h3>
                  {importResults.length > 0 && (
                    <button type="button" onClick={() => setImportSelected((current) => importResults.every((item) => current.includes(item.id)) ? current.filter((id) => !importResults.some((item) => item.id === id)) : [...new Set([...current, ...importResults.map((item) => item.id)])])} className="text-xs text-primary">Select / clear all shown</button>
                  )}
                </div>
                <div className="max-h-80 overflow-y-auto space-y-2 mb-5">
                  {importResults.map((item) => (
                    <label key={item.id} className={`flex items-start gap-3 p-3 border rounded-lg cursor-pointer ${importSelected.includes(item.id) ? "border-primary bg-primary/5" : "border-border"}`}>
                      <input type="checkbox" className="mt-1" checked={importSelected.includes(item.id)} onChange={() => setImportSelected((current) => current.includes(item.id) ? current.filter((id) => id !== item.id) : [...current, item.id])} />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium">{item.title}</span>
                        <span className="block text-xs text-muted-foreground truncate">
                          {importLoadedAll && <>{courseTitleById.get(item.courseId) || "Unknown course"} · </>}
                          {arrayValue(item.chapter).filter((value) => value !== "archive").join(", ") || "No chapter"}
                          {isArchivedClass(item) && " · archived"}
                          {Array.isArray(item.resourceLinks) && item.resourceLinks.length > 0 && ` · ${item.resourceLinks.length} PDF`}
                        </span>
                      </span>
                    </label>
                  ))}
                  {!importLoading && importResults.length === 0 && <p className="text-sm text-muted-foreground">No classes match.</p>}
                </div>
              </>
            )}

            <div className="flex gap-3 pt-3 border-t border-border">
              <button onClick={() => setShowImportModal(false)} className="flex-1 py-2 bg-muted rounded-lg">Cancel</button>
              <button onClick={handleImportSubmit} disabled={importSubmitting || !importSelected.length} className="flex-1 py-2 bg-primary text-primary-foreground rounded-lg disabled:opacity-50">{importSubmitting ? "Adding..." : `Add ${importSelected.length || ""} as live class${importSelected.length === 1 ? "" : "es"}`}</button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog isOpen={confirmDialog.isOpen} title={confirmDialog.title} message={confirmDialog.message} variant={confirmDialog.variant} confirmText={confirmDialog.confirmText} onConfirm={async () => { const callback = confirmDialog.onConfirm; setConfirmDialog({ isOpen: false, title: "", message: "", onConfirm: () => {} }); await callback?.() }} onCancel={() => setConfirmDialog({ isOpen: false, title: "", message: "", onConfirm: () => {} })} />
    </div>
  )
}

function TextField({ label, value, onChange, required = false, type = "text", placeholder = "" }) {
  return <label className="block"><span className="block text-sm font-medium mb-1.5">{label}</span><input type={type} required={required} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className="w-full px-3 py-2 bg-background border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary" /></label>
}

function FilterSelect({ label, value, onChange, options }) {
  return <label className="block"><span className="block text-xs font-medium mb-1.5">{label}</span><select value={value} onChange={(event) => onChange(event.target.value)} className="w-full px-3 py-2 bg-card border border-border rounded-lg text-sm"><option value="">All</option>{options.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>
}

function MultiSelect({ label, options, selected, onToggle }) {
  return <div><p className="text-sm font-medium mb-2">{label}</p><div className="max-h-40 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2 p-2 bg-muted/20 rounded-lg">{options.map((option) => <label key={option} className="flex items-center gap-2 p-2 bg-card border border-border rounded-lg text-sm"><input type="checkbox" checked={selected.includes(option)} onChange={() => onToggle(option)} />{option}</label>)}{options.length === 0 && <span className="text-xs text-muted-foreground p-2">No options found.</span>}</div></div>
}

function ImageField({ label, type, link, onType, onLink, onFile }) {
  return <div><p className="text-sm font-medium mb-2">{label}</p><div className="flex gap-2 mb-2"><button type="button" onClick={() => onType("upload")} className={`px-3 py-1.5 text-sm rounded-lg ${type === "upload" ? "bg-primary text-primary-foreground" : "bg-muted"}`}>Upload</button><button type="button" onClick={() => onType("link")} className={`px-3 py-1.5 text-sm rounded-lg ${type === "link" ? "bg-primary text-primary-foreground" : "bg-muted"}`}>Link</button></div>{type === "upload" ? <input type="file" accept="image/*" onChange={(event) => onFile(event.target.files?.[0] || null)} className="w-full text-sm" /> : <input value={link} onChange={(event) => onLink(event.target.value)} placeholder="https://..." className="w-full px-3 py-2 bg-background border border-border rounded-lg" />}</div>
}
