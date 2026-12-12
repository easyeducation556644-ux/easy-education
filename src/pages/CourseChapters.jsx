"use client"

import { useState, useEffect } from "react"
import { useParams, useNavigate, useLocation } from "react-router-dom"
import { motion, AnimatePresence } from "framer-motion"
import { BookOpen, ArrowLeft, Lock, Archive, Send, CheckCircle2, FileQuestion, X, ArrowRight, Layers3 } from "lucide-react"
import { doc, getDoc, collection, query, where, getDocs, addDoc, onSnapshot, serverTimestamp } from "firebase/firestore"
import { db } from "../lib/firebase"
import { useAuth } from "../contexts/AuthContext"
import { useExam } from "../contexts/ExamContext"
import { toast as showGlobalToast } from "../hooks/use-toast"
import { isFirebaseId } from "../lib/utils/slugUtils"
import { courseUsesFolders } from "../lib/classFolders"

const sortChapterNamesByOrder = (chapterNames, chapterItems) => {
  const orderByTitle = new Map()

  chapterItems.forEach((chapter) => {
    const chapterOrder = Number(chapter.order)
    const normalizedOrder = Number.isFinite(chapterOrder) ? chapterOrder : 0
    const currentOrder = orderByTitle.get(chapter.title)

    if (currentOrder === undefined || normalizedOrder > currentOrder) {
      orderByTitle.set(chapter.title, normalizedOrder)
    }
  })

  return [...chapterNames].sort((first, second) => {
    const orderDifference =
      (orderByTitle.get(second) || 0) - (orderByTitle.get(first) || 0)

    return orderDifference || first.localeCompare(second)
  })
}

export default function CourseChapters() {
  const { courseId, subject } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { currentUser, isAdmin, canOpenAnyCourse, hasEveryCourse } = useAuth()
  const { getExamsByCourse } = useExam()
  const [course, setCourse] = useState(null)
  const [actualCourseId, setActualCourseId] = useState(null)
  const [chapters, setChapters] = useState([])
  const [chapterData, setChapterData] = useState([])
  const [archiveImages, setArchiveImages] = useState({})
  const [subjects, setSubjects] = useState([])
  const [subjectData, setSubjectData] = useState([])
  const [classGroups, setClassGroups] = useState([])
  const [exams, setExams] = useState([])
  const [hasArchive, setHasArchive] = useState(false)
  const [loading, setLoading] = useState(true)
  const [courseNotFound, setCourseNotFound] = useState(false)
  const [hasAccess, setHasAccess] = useState(false)
  const [telegramId, setTelegramId] = useState("")
  const [telegramMobile, setTelegramMobile] = useState("")
  const [telegramSubmitted, setTelegramSubmitted] = useState(false)
  const [telegramJoined, setTelegramJoined] = useState(false)
  const [submittingTelegram, setSubmittingTelegram] = useState(false)
  const [showTelegramModal, setShowTelegramModal] = useState(false)
  const [telegramStep, setTelegramStep] = useState(1)

  const isArchiveRoot = subject && decodeURIComponent(subject) === "archive"
  const isArchiveSubject = location.pathname.includes("/archive/")
  const isArchive = isArchiveRoot || isArchiveSubject

  useEffect(() => {
    fetchCourseData()
  }, [courseId, subject, hasEveryCourse])

  useEffect(() => {
    if (currentUser && actualCourseId) {
      return checkTelegramSubmission()
    }
  }, [currentUser, actualCourseId])

  const checkTelegramSubmission = () => {
    if (!currentUser || !actualCourseId) return
    
    const submissionQuery = query(
      collection(db, "telegramSubmissions"),
      where("userId", "==", currentUser.uid),
      where("courseId", "==", actualCourseId)
    )

    return onSnapshot(
      submissionQuery,
      (submissionSnapshot) => {
        setTelegramSubmitted(!submissionSnapshot.empty)
        setTelegramJoined(
          submissionSnapshot.docs.some((submissionDoc) => submissionDoc.data().status === "joined"),
        )
      },
      (error) => console.error("Error checking telegram submission:", error),
    )
  }

  const handleTelegramSubmit = async (e) => {
    e.preventDefault()
    if (!currentUser || !telegramId.trim() || !telegramMobile.trim() || telegramSubmitted) return

    setSubmittingTelegram(true)

    try {
      await addDoc(collection(db, "telegramSubmissions"), {
        userId: currentUser.uid,
        userName: currentUser.displayName || currentUser.email,
        userEmail: currentUser.email,
        telegramId: telegramId.trim(),
        telegramMobile: telegramMobile.trim(),
        courseId: actualCourseId,
        courseName: course?.title || "",
        status: "requested",
        submittedAt: serverTimestamp()
      })

      setTelegramSubmitted(true)
      setTelegramId("")
      setTelegramMobile("")
      showGlobalToast({
        title: "সফল!",
        description: "টেলিগ্রাম তথ্য সফলভাবে জমা হয়েছে!",
      })
    } catch (error) {
      console.error("Error submitting telegram info:", error)
      showGlobalToast({
        variant: "destructive",
        title: "ত্রুটি",
        description: "জমা দিতে ব্যর্থ। আবার চেষ্টা করুন।",
      })
    } finally {
      setSubmittingTelegram(false)
    }
  }

  const handleNextStep = () => {
    if (telegramStep === 1 && telegramId.trim()) {
      setTelegramStep(2)
    }
  }

  const handlePrevStep = () => {
    if (telegramStep === 2) {
      setTelegramStep(1)
    }
  }

  const fetchCourseData = async () => {
    try {
      let courseData = null
      let resolvedCourseId = courseId
      
      if (isFirebaseId(courseId)) {
        const courseDoc = await getDoc(doc(db, "courses", courseId))
        if (courseDoc.exists()) {
          courseData = { id: courseDoc.id, ...courseDoc.data() }
        }
      } else {
        const q = query(collection(db, "courses"), where("slug", "==", courseId))
        const snapshot = await getDocs(q)
        if (!snapshot.empty) {
          const courseDoc = snapshot.docs[0]
          courseData = { id: courseDoc.id, ...courseDoc.data() }
          resolvedCourseId = courseDoc.id
        }
      }
      
      if (courseData) {
        if (courseUsesFolders(courseData) && !subject) {
          // Folder courses keep the archive page (subject = "archive"); everything else opens folders.
          navigate(`/course/${courseId}/folders`, { replace: true })
          return
        }
        setCourse(courseData)
        setActualCourseId(resolvedCourseId)

        if (isAdmin || canOpenAnyCourse(resolvedCourseId)) {
          setHasAccess(true)
        } else if (currentUser) {
          const enrollmentDoc = await getDoc(
            doc(db, "userCourses", `${currentUser.uid}_${resolvedCourseId}`),
          )

          if (enrollmentDoc.exists()) {
            setHasAccess(true)
          } else {
            const paymentsQuery = query(
              collection(db, "payments"),
              where("userId", "==", currentUser.uid),
              where("status", "==", "approved"),
            )
            const paymentsSnapshot = await getDocs(paymentsQuery)
            const hasApprovedCourse = paymentsSnapshot.docs.some((paymentDoc) => {
              const payment = paymentDoc.data()
              return payment.courses?.some((c) => c.id === resolvedCourseId)
            })
            setHasAccess(hasApprovedCourse)
          }
        }

        const [classesSnapshot, groupsSnapshot] = await Promise.all([
          getDocs(query(collection(db, "classes"), where("courseId", "==", resolvedCourseId))),
          getDocs(query(collection(db, "classGroups"), where("courseId", "==", resolvedCourseId))),
        ])
        const allClassesData = classesSnapshot.docs.map((item) => ({
          id: item.id,
          ...item.data(),
        }))
        let classesData = isAdmin
          ? allClassesData
          : allClassesData.filter((item) => item.isPublished !== false)

        const isClassArchived = (cls) => {
          if (cls.isArchived === true) return true
          const subjectIsArchive = Array.isArray(cls.subject)
            ? cls.subject.includes("archive")
            : cls.subject === "archive"
          const chapterIsArchive = Array.isArray(cls.chapter)
            ? cls.chapter.includes("archive")
            : cls.chapter === "archive"
          return subjectIsArchive || chapterIsArchive
        }

        const groupCounts = new Map()
        classesData
          .filter((item) => !isClassArchived(item) && item.classGroupId)
          .forEach((item) => groupCounts.set(item.classGroupId, (groupCounts.get(item.classGroupId) || 0) + 1))
        setClassGroups(
          groupsSnapshot.docs
            .map((item) => ({ id: item.id, ...item.data() }))
            .filter((group) => (isAdmin || group.isVisible !== false) && (isAdmin || (groupCounts.get(group.id) || 0) > 0))
            .map((group) => ({ ...group, classCount: groupCounts.get(group.id) || 0 }))
            .sort((a, b) => Number(a.order || 0) - Number(b.order || 0)),
        )

        const allArchivedClasses = classesData.filter((cls) => isClassArchived(cls))
        setHasArchive(allArchivedClasses.length > 0)

        if (isArchiveRoot) {
          const archivedClasses = allArchivedClasses
          classesData = archivedClasses
          // Folder images copied along when classes were archived from another course.
          const imageByChapter = {}
          archivedClasses.forEach((cls) => {
            if (!cls.archiveFolderImage) return
            ;(Array.isArray(cls.chapter) ? cls.chapter : [cls.chapter]).forEach((name) => {
              if (name && !imageByChapter[name]) imageByChapter[name] = cls.archiveFolderImage
            })
          })
          setArchiveImages(imageByChapter)

          if ((courseData.type || "subject") === "subject") {
            const archivedChapterNames = [
              ...new Set(
                archivedClasses
                  .flatMap((cls) => (Array.isArray(cls.chapter) ? cls.chapter : [cls.chapter || "General"]))
                  .filter((chapter) => chapter && chapter !== "archive"),
              ),
            ]
            setSubjects([])

            const chaptersSnapshot = await getDocs(collection(db, "chapters"))
            const fetchedChapters = chaptersSnapshot.docs
              .map((chapterDoc) => ({
                id: chapterDoc.id,
                ...chapterDoc.data(),
              }))
              .filter((chapterItem) => {
                if (
                  chapterItem.courseIds &&
                  Array.isArray(chapterItem.courseIds)
                ) {
                  return (
                    chapterItem.courseIds.includes(resolvedCourseId) ||
                    chapterItem.courseIds.includes("archive")
                  )
                }
                return chapterItem.courseId === resolvedCourseId
              })
            setChapterData(fetchedChapters)
            setChapters(
              sortChapterNamesByOrder(
                archivedChapterNames,
                fetchedChapters,
              ),
            )
          } else {
            const subjectChapterMap = {}
            archivedClasses.forEach((cls) => {
              const subjects = Array.isArray(cls.subject) ? cls.subject : [cls.subject]
              subjects.forEach((s) => {
                if (s && s !== "archive") {
                  if (!subjectChapterMap[s]) {
                    subjectChapterMap[s] = new Set()
                  }
                  const chapters = Array.isArray(cls.chapter) ? cls.chapter : [cls.chapter || "General"]
                  chapters.forEach((ch) => {
                    if (ch && ch !== "archive") {
                      subjectChapterMap[s].add(ch)
                    }
                  })
                }
              })
            })

            const subjectsWithClasses = Object.keys(subjectChapterMap).filter((subjectName) => subjectChapterMap[subjectName].size > 0)
            setSubjects(subjectsWithClasses.sort())
            setChapters([])
            
            const subjectsSnapshot = await getDocs(collection(db, "subjects"))
            const fetchedSubjects = subjectsSnapshot.docs
              .map((item) => ({ id: item.id, ...item.data() }))
              .filter((s) => {
                if (s.courseIds && Array.isArray(s.courseIds)) {
                  return s.courseIds.includes(resolvedCourseId) || s.courseIds.includes("archive")
                }
                return s.courseId === resolvedCourseId
              })
            setSubjectData(fetchedSubjects)
          }
        } else if (isArchiveSubject && subject) {
          const decodedSubject = decodeURIComponent(subject)
          const filteredClasses = classesData.filter((cls) => {
            if (!isClassArchived(cls)) return false
            if (Array.isArray(cls.subject)) {
              return cls.subject.includes(decodedSubject)
            }
            return cls.subject === decodedSubject
          })
          classesData = filteredClasses

          const chapterClassCount = {}
          filteredClasses.forEach((cls) => {
            const chapters = Array.isArray(cls.chapter) ? cls.chapter : [cls.chapter || "General"]
            chapters.forEach((ch) => {
              if (ch && ch !== "archive") {
                chapterClassCount[ch] = (chapterClassCount[ch] || 0) + 1
              }
            })
          })

          const uniqueChapters = Object.keys(chapterClassCount).filter((ch) => chapterClassCount[ch] > 0)
          setSubjects([])
          
          const chaptersSnapshot = await getDocs(collection(db, "chapters"))
          const fetchedChapters = chaptersSnapshot.docs
            .map((item) => ({ id: item.id, ...item.data() }))
            .filter((c) => {
              if (c.courseIds && Array.isArray(c.courseIds)) {
                return c.courseIds.includes(resolvedCourseId) || c.courseIds.includes("archive")
              }
              return c.courseId === resolvedCourseId
            })
          setChapterData(fetchedChapters)
          setChapters(sortChapterNamesByOrder(uniqueChapters, fetchedChapters))
        } else if (subject) {
          const decodedSubject = decodeURIComponent(subject)
          const filteredClasses = classesData.filter((cls) => {
            if (isClassArchived(cls) || cls.classGroupId) return false
            if (Array.isArray(cls.subject)) {
              return cls.subject.includes(decodedSubject)
            }
            return cls.subject === decodedSubject
          })
          classesData = filteredClasses

          const chapterClassCount = {}
          filteredClasses.forEach((cls) => {
            const chapters = Array.isArray(cls.chapter) ? cls.chapter : [cls.chapter || "General"]
            chapters.forEach((ch) => {
              if (ch && ch !== "archive") {
                chapterClassCount[ch] = (chapterClassCount[ch] || 0) + 1
              }
            })
          })

          const uniqueChapters = Object.keys(chapterClassCount).filter((ch) => chapterClassCount[ch] > 0)
          setSubjects([])
          
          const chaptersSnapshot = await getDocs(collection(db, "chapters"))
          const fetchedChapters = chaptersSnapshot.docs
            .map((item) => ({ id: item.id, ...item.data() }))
            .filter((c) => {
              if (c.courseIds && Array.isArray(c.courseIds)) {
                return c.courseIds.includes(resolvedCourseId) || c.courseIds.includes("archive")
              }
              return c.courseId === resolvedCourseId
            })
          setChapterData(fetchedChapters)
          setChapters(sortChapterNamesByOrder(uniqueChapters, fetchedChapters))
        } else {
          const filteredClasses = classesData.filter((cls) => !isClassArchived(cls) && !cls.classGroupId)
          classesData = filteredClasses

          const chapterClassCount = {}
          filteredClasses.forEach((cls) => {
            const chapters = Array.isArray(cls.chapter) ? cls.chapter : [cls.chapter || "General"]
            chapters.forEach((ch) => {
              if (ch && ch !== "archive") {
                chapterClassCount[ch] = (chapterClassCount[ch] || 0) + 1
              }
            })
          })

          const uniqueChapters = Object.keys(chapterClassCount).filter((ch) => chapterClassCount[ch] > 0)
          setSubjects([])
          
          const chaptersSnapshot = await getDocs(collection(db, "chapters"))
          const fetchedChapters = chaptersSnapshot.docs
            .map((item) => ({ id: item.id, ...item.data() }))
            .filter((c) => {
              if (c.courseIds && Array.isArray(c.courseIds)) {
                return c.courseIds.includes(resolvedCourseId) || c.courseIds.includes("archive")
              }
              return c.courseId === resolvedCourseId
            })
          setChapterData(fetchedChapters)
          setChapters(sortChapterNamesByOrder(uniqueChapters, fetchedChapters))
        }

        const examsData = await getExamsByCourse(resolvedCourseId)
        setExams(examsData)
      } else {
        setCourseNotFound(true)
      }
    } catch (error) {
      console.error("Error fetching course data:", error)
      setCourseNotFound(true)
    } finally {
      setLoading(false)
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-primary"></div>
      </div>
    )
  }

  if (courseNotFound) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-card border border-border rounded-xl p-8 text-center">
          <div className="w-20 h-20 bg-red-500/10 rounded-full flex items-center justify-center mx-auto mb-6">
            <Lock className="w-10 h-10 text-red-500" />
          </div>
          <h2 className="text-2xl font-bold mb-3">Course Not Found</h2>
          <p className="text-muted-foreground mb-6">The course you're looking for doesn't exist or has been removed.</p>
          <button
            onClick={() => navigate("/courses")}
            className="w-full py-3 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg transition-colors font-medium"
          >
            Browse Courses
          </button>
        </div>
      </div>
    )
  }

  if (!hasAccess && !isAdmin) {
    return (
      <div data-course-access-denied="true" className="min-h-screen flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-card border border-border rounded-xl p-8 text-center">
          <div className="w-20 h-20 bg-red-500/10 rounded-full flex items-center justify-center mx-auto mb-6">
            <Lock className="w-10 h-10 text-red-500" />
          </div>
          <h2 className="text-2xl font-bold mb-3">Access Restricted</h2>
          <p className="text-muted-foreground mb-6">You need to purchase this course to watch the videos.</p>
          <button
            onClick={() => navigate(`/course/${courseId}`)}
            className="w-full py-3 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg transition-colors font-medium"
          >
            Purchase Course
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="container mx-auto max-w-6xl px-4 py-6">
        <div className="mb-8">
          <button
            onClick={() => {
              if (isArchiveSubject && subject && !isArchiveRoot) {
                navigate(`/course/${courseId}/subjects/archive/chapters`)
              } else if (subject) {
                navigate(`/course/${courseId}/subjects`)
              } else {
                navigate(`/course/${courseId}`)
              }
            }}
            className="flex items-center gap-2 text-primary hover:text-primary/80 mb-4 transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
            {isArchiveSubject && !isArchiveRoot
              ? "Back to Archive Subjects"
              : subject
                ? "Back to Subjects"
                : "Back to Course"}
          </button>
          <h1 className="text-3xl font-bold mb-2">{course?.title}</h1>
          <p className="text-muted-foreground">
            {isArchive ? (
              <span className="flex items-center gap-2">
                <Archive className="w-4 h-4 text-primary" />
                Archive
              </span>
            ) : subject ? (
              `Subject: ${decodeURIComponent(subject)} - Select a chapter`
            ) : (
              "Select a chapter or class card"
            )}
          </p>
        </div>

        {course?.telegramLink && currentUser && hasAccess && !telegramJoined && !isArchiveSubject && !subject && (
          <div className="mb-6">
            <button
              onClick={() => setShowTelegramModal(true)}
              className="w-full sm:w-auto px-6 py-3 bg-gradient-to-r from-blue-600 to-cyan-600 dark:from-blue-500 dark:to-cyan-500 text-white rounded-lg hover:shadow-lg transition-all duration-300 flex items-center justify-center gap-2 font-medium"
            >
              <Send className="w-5 h-5" />
              টেলিগ্রাম গ্রুপে যুক্ত হন
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {!isArchive && !subject && exams.length > 0 && (
            <motion.button
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0 }}
              onClick={() => navigate(`/course/${courseId}/exams`)}
              className="group relative bg-card border border-border rounded-xl p-6 hover:border-primary/50 hover:shadow-lg transition-all duration-300 text-left"
            >
              <div className="absolute inset-0 bg-gradient-to-br from-primary/5 to-secondary/5 rounded-xl opacity-0 group-hover:opacity-100 transition-opacity" />
              <div className="relative">
                <div className="w-12 h-12 bg-primary/10 rounded-lg flex items-center justify-center mb-4 group-hover:bg-primary/20 transition-colors">
                  <FileQuestion className="w-6 h-6 text-primary" />
                </div>
                <h3 className="text-xl font-bold mb-2 group-hover:text-primary transition-colors">Exams</h3>
                <p className="text-sm text-muted-foreground">
                  {exams.length} exam{exams.length !== 1 ? "s" : ""} available
                </p>
              </div>
            </motion.button>
          )}

          {!isArchive && !subject && (course?.type || "subject") === "subject" && classGroups.map((group, index) => (
            <motion.button
              key={group.id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: (index + (exams.length > 0 ? 1 : 0)) * 0.1 }}
              onClick={() => navigate(`/course/${courseId}/classes/__group__${group.id}`)}
              className="group relative bg-card border border-border rounded-xl p-6 hover:border-primary/50 hover:shadow-lg transition-all duration-300 text-left"
            >
              <div className="absolute inset-0 bg-gradient-to-br from-primary/5 to-secondary/5 rounded-xl opacity-0 group-hover:opacity-100 transition-opacity" />
              <div className="relative">
                <div className="w-12 h-12 bg-primary/10 rounded-lg flex items-center justify-center mb-4 group-hover:bg-primary/20 transition-colors">
                  <Layers3 className="w-6 h-6 text-primary" />
                </div>
                <h3 className="text-xl font-bold mb-2 group-hover:text-primary transition-colors">{group.title}</h3>
                <p className="text-sm text-muted-foreground">{group.classCount} class{group.classCount === 1 ? "" : "es"} · View chapters</p>
              </div>
            </motion.button>
          ))}

          {!isArchive && !subject && (course?.type || "subject") === "subject" && hasArchive && (
            <motion.button
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              onClick={() => navigate(`/course/${courseId}/subjects/archive/chapters`)}
              className="group relative bg-card border border-border rounded-xl p-6 hover:border-primary/50 hover:shadow-lg transition-all duration-300 text-left"
            >
              <div className="absolute inset-0 bg-gradient-to-br from-primary/5 to-secondary/5 rounded-xl opacity-0 group-hover:opacity-100 transition-opacity" />
              <div className="relative">
                <div className="w-12 h-12 bg-primary/10 rounded-lg flex items-center justify-center mb-4 group-hover:bg-primary/20 transition-colors">
                  <Archive className="w-6 h-6 text-primary" />
                </div>
                <h3 className="text-xl font-bold mb-2 group-hover:text-primary transition-colors">Archive</h3>
                <p className="text-sm text-muted-foreground">View archived chapters and classes</p>
              </div>
            </motion.button>
          )}

          {isArchive && subjects.length > 0
            ? subjects.map((archiveSubject, index) => {
                const subjectInfo = subjectData.find(s => s.title === archiveSubject)
                const hasImage = subjectInfo?.imageUrl
                
                return (
                  <motion.button
                    key={archiveSubject}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: index * 0.1 }}
                    onClick={() => {
                      navigate(`/course/${courseId}/archive/${encodeURIComponent(archiveSubject)}/chapters`)
                    }}
                    className="group relative bg-card border border-border rounded-xl overflow-hidden hover:border-primary/50 hover:shadow-lg transition-all duration-300 text-left"
                  >
                    <div className="absolute inset-0 bg-gradient-to-br from-primary/5 to-secondary/5 rounded-xl opacity-0 group-hover:opacity-100 transition-opacity" />
                    {hasImage ? (
                      <div className="relative">
                        <div className="aspect-video bg-gradient-to-br from-primary/20 to-secondary/20 relative overflow-hidden">
                          <img
                            src={subjectInfo.imageUrl}
                            alt={archiveSubject}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            loading="lazy"
                          />
                        </div>
                        <div className="p-6">
                          <h3 className="text-xl font-bold mb-2 group-hover:text-primary transition-colors">
                            {archiveSubject}
                          </h3>
                          {subjectInfo.description && (
                            <p className="text-sm text-muted-foreground line-clamp-2">{subjectInfo.description}</p>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="relative p-6">
                        <div className="w-12 h-12 bg-primary/10 rounded-lg flex items-center justify-center mb-4 group-hover:bg-primary/20 transition-colors">
                          <BookOpen className="w-6 h-6 text-primary" />
                        </div>
                        <h3 className="text-xl font-bold mb-2 group-hover:text-primary transition-colors">
                          {archiveSubject}
                        </h3>
                        <p className="text-sm text-muted-foreground">Click to view archived chapters</p>
                      </div>
                    )}
                  </motion.button>
                )
              })
            : chapters.map((chapterName, index) => {
                const chapterInfo = chapterData.find(c => c.title === chapterName)
                const chapterImage = chapterInfo?.imageUrl || archiveImages[chapterName] || ""
                const hasImage = Boolean(chapterImage)
                
                return (
                  <motion.button
                    key={chapterName}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: index * 0.1 }}
                    onClick={() => {
                      if (isArchiveRoot && (course?.type || "subject") === "subject") {
                        navigate(`/course/${courseId}/archive/${encodeURIComponent(chapterName)}/classes`)
                      } else if (isArchiveSubject && subject) {
                        navigate(
                          `/course/${courseId}/archive/${encodeURIComponent(subject)}/${encodeURIComponent(chapterName)}/classes`,
                        )
                      } else if (subject) {
                        navigate(
                          `/course/${courseId}/classes/${encodeURIComponent(subject)}/${encodeURIComponent(chapterName)}`,
                        )
                      } else {
                        navigate(`/course/${courseId}/classes/${encodeURIComponent(chapterName)}`)
                      }
                    }}
                    className="group relative bg-card border border-border rounded-xl overflow-hidden hover:border-primary/50 hover:shadow-lg transition-all duration-300 text-left"
                  >
                    <div className="absolute inset-0 bg-gradient-to-br from-primary/5 to-secondary/5 rounded-xl opacity-0 group-hover:opacity-100 transition-opacity" />
                    {hasImage ? (
                      <div className="relative">
                        <div className="aspect-video bg-gradient-to-br from-primary/20 to-secondary/20 relative overflow-hidden">
                          <img
                            src={chapterImage}
                            alt={chapterName}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            loading="lazy"
                          />
                        </div>
                        <div className="p-6">
                          <h3 className="text-xl font-bold mb-2 group-hover:text-primary transition-colors">{chapterName}</h3>
                          {chapterInfo?.description && (
                            <p className="text-sm text-muted-foreground line-clamp-2">{chapterInfo.description}</p>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="relative">
                        <div className="aspect-video bg-gradient-to-br from-primary/20 to-secondary/20 flex items-center justify-center">
                          <BookOpen className="w-12 h-12 text-primary/60" />
                        </div>
                        <div className="p-6">
                          <h3 className="text-xl font-bold mb-2 group-hover:text-primary transition-colors">{chapterName}</h3>
                          <p className="text-sm text-muted-foreground">Click to view classes</p>
                        </div>
                      </div>
                    )}
                  </motion.button>
                )
              })}
        </div>

        {!isArchive && chapters.length === 0 && classGroups.length === 0 && (
          <div className="text-center py-12 text-muted-foreground">
            <p>No chapters available {subject ? "for this subject" : ""} yet.</p>
          </div>
        )}
      </div>

      {/* Telegram Submission Modal */}
      <AnimatePresence>
        {showTelegramModal && currentUser && hasAccess && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-card border border-border rounded-2xl p-6 w-full max-w-lg shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between mb-4">
                <div>
                  <h3 className="text-xl font-bold mb-1 bg-gradient-to-r from-blue-600 to-cyan-600 dark:from-blue-400 dark:to-cyan-400 bg-clip-text text-transparent">
                    টেলিগ্রাম গ্রুপে যুক্ত হন
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    ধাপ {telegramStep} / 2
                  </p>
                </div>
                <button
                  onClick={() => {
                    setShowTelegramModal(false)
                    setTelegramStep(1)
                  }}
                  className="p-1 hover:bg-muted rounded-full transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {!telegramSubmitted ? (
                <form onSubmit={handleTelegramSubmit} className="space-y-4">
                  {telegramStep === 1 && (
                    <motion.div
                      initial={{ opacity: 0, x: -20 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: 20 }}
                      className="space-y-4"
                    >
                      <div>
                        <label className="block text-sm font-medium mb-2">
                          তোমার টেলিগ্রাম আইডির নাম লিখো *
                        </label>
                        <input
                          type="text"
                          value={telegramId}
                          onChange={(e) => setTelegramId(e.target.value)}
                          placeholder="উদাহরণ: Shakib"
                          required
                          className="w-full px-4 py-3 bg-background border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <p className="text-xs text-muted-foreground mt-1">
                          যেই আইডি থেকে রিকুয়েস্ট পাঠানো হয়েছে সেই আইডির নাম লিখো
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={handleNextStep}
                        disabled={!telegramId.trim()}
                        className="w-full py-3 bg-blue-600 hover:bg-blue-700 disabled:bg-muted disabled:cursor-not-allowed text-white rounded-lg transition-colors font-medium flex items-center justify-center gap-2"
                      >
                        পরবর্তী
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </motion.div>
                  )}

                  {telegramStep === 2 && (
                    <motion.div
                      initial={{ opacity: 0, x: 20 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -20 }}
                      className="space-y-4"
                    >
                      <div>
                        <label className="block text-sm font-medium mb-2">
                          মোবাইল নম্বর *
                        </label>
                        <input
                          type="tel"
                          value={telegramMobile}
                          onChange={(e) => setTelegramMobile(e.target.value)}
                          placeholder="01912345678"
                          required
                          className="w-full px-4 py-3 bg-background border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>

                      <div className="bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-lg p-3">
                        <p className="text-xs text-blue-700 dark:text-blue-300">
                          টেলিগ্রাম গ্রুপে জয়েন রিকুয়েস্ট দেওয়ার আগে এই ফর্মটা সাবমিট করে তারপর রিকুয়েস্ট দিবে। ফর্মটা একবারের বেশি সাবমিট করা যাবেনা তাই সঠিক ইনফর্মেশন দিয়ে সাবমিট করবে।
                        </p>
                      </div>

                      <div className="flex gap-3">
                        <button
                          type="button"
                          onClick={handlePrevStep}
                          className="flex-1 py-3 bg-muted hover:bg-muted/80 rounded-lg transition-colors font-medium"
                        >
                          পূর্ববর্তী
                        </button>
                        <button
                          type="submit"
                          disabled={submittingTelegram || !telegramMobile.trim()}
                          className="flex-1 py-3 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 disabled:cursor-not-allowed text-white rounded-lg transition-colors font-medium flex items-center justify-center gap-2"
                        >
                          {submittingTelegram ? (
                            <>
                              <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                              <span>জমা হচ্ছে...</span>
                            </>
                          ) : (
                            <>
                              <Send className="w-4 h-4" />
                              <span>জমা দিন</span>
                            </>
                          )}
                        </button>
                      </div>
                    </motion.div>
                  )}
                </form>
              ) : (
                <motion.div
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="space-y-4"
                >
                  <div className="bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 rounded-lg p-4 flex items-start gap-3">
                    <CheckCircle2 className="w-6 h-6 text-green-600 dark:text-green-400 flex-shrink-0 mt-0.5" />
                    <div>
                      <p className="font-medium text-green-700 dark:text-green-300 mb-1">
                        সফলভাবে জমা হয়েছে!
                      </p>
                      <p className="text-sm text-green-600/80 dark:text-green-400/80">
                        এখন নিচের বাটনে ক্লিক করে টেলিগ্রাম গ্রুপে জয়েন রিকুয়েস্ট পাঠাও
                      </p>
                    </div>
                  </div>

                  <a
                    href={course?.telegramLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-3 bg-gradient-to-r from-blue-600 to-cyan-600 dark:from-blue-500 dark:to-cyan-500 text-white rounded-lg hover:shadow-lg transition-all duration-300 flex items-center justify-center gap-2 font-medium"
                  >
                    <Send className="w-5 h-5" />
                    <span>টেলিগ্রাম গ্রুপে যান</span>
                  </a>
                </motion.div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  )
}