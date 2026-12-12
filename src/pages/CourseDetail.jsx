"use client"

import { useState, useEffect } from "react"
import { useParams, useNavigate } from "react-router-dom"
import { motion } from "framer-motion"
import { Play, BookOpen, Clock, Users, Tag, Check, AlertCircle, Video, MessageCircle } from "lucide-react"
import { doc, getDoc, collection, query, where, getDocs } from "firebase/firestore"
import { TUTORIAL_VIDEOS_DOC } from "../lib/tutorialVideos"
import { db } from "../lib/firebase"
import { useAuth } from "../contexts/AuthContext"
import { useCart } from "../contexts/CartContext"
import { isFirebaseId } from "../lib/slug"
import { courseContentPath } from "../lib/classFolders"

const ENROLLMENT_COUNT_TTL_MS = 5 * 60 * 1000
// v2: counts now come from the server (v1 values were often 0 for students).
const ENROLLMENT_COUNT_PREFIX = "ee_course_enrollment_count_v2:"

function readCachedEnrollmentCount(courseId) {
  if (typeof localStorage === "undefined" || !courseId) return null
  try {
    const cached = JSON.parse(localStorage.getItem(`${ENROLLMENT_COUNT_PREFIX}${courseId}`) || "null")
    if (!cached || !Number.isFinite(Number(cached.count)) || !Number.isFinite(Number(cached.cachedAt))) return null
    if (Date.now() - Number(cached.cachedAt) > ENROLLMENT_COUNT_TTL_MS) return null
    return Number(cached.count)
  } catch (_) {
    return null
  }
}

function writeCachedEnrollmentCount(courseId, count) {
  if (typeof localStorage === "undefined" || !courseId) return
  try {
    localStorage.setItem(`${ENROLLMENT_COUNT_PREFIX}${courseId}`, JSON.stringify({
      count: Math.max(0, Number(count) || 0),
      cachedAt: Date.now(),
    }))
  } catch (_) {
    // Count is cosmetic; storage failure should never block the page.
  }
}

export default function CourseDetail() {
  const { courseId } = useParams()
  const navigate = useNavigate()
  const { currentUser, canOpenAnyCourse, hasEveryCourse } = useAuth()
  const { setCartItem } = useCart()
  const [course, setCourse] = useState(null)
  const [loading, setLoading] = useState(true)
  const [hasAccess, setHasAccess] = useState(false)
  const [hasPendingPayment, setHasPendingPayment] = useState(false)
  const [teachers, setTeachers] = useState([])
  const [selectedDemoVideo, setSelectedDemoVideo] = useState(null)
  const [enrolledCount, setEnrolledCount] = useState(0)
  const [tutorialVideos, setTutorialVideos] = useState([])
  const [selectedPurchaseOption, setSelectedPurchaseOption] = useState("")
  const [enrollingFree, setEnrollingFree] = useState(false)

  useEffect(() => {
    let active = true
    getDoc(doc(db, ...TUTORIAL_VIDEOS_DOC))
      .then((snapshot) => {
        const videos = snapshot.exists() ? snapshot.data()?.videos : []
        if (active) setTutorialVideos(Array.isArray(videos) ? videos.filter((video) => video?.url && video.showInCourse !== false) : [])
      })
      .catch(() => {})
    return () => { active = false }
  }, [])

  // Site-wide tutorials (Admin → Tutorial Videos) come first, then this course's own demo videos.
  const demoVideos = [...tutorialVideos, ...(course?.demoVideos || []).filter((video) => video?.url)]

  const purchaseOptions = (course?.purchaseOptions || []).filter(
    (option) => option?.id && option?.label && Number.isFinite(Number(option.price)),
  )
  const activePurchaseOption =
    purchaseOptions.find((option) => option.id === selectedPurchaseOption) || purchaseOptions[0] || null
  const displayedPrice = activePurchaseOption ? Number(activePurchaseOption.price) : Number(course?.price || 0)

  const loadEnrollmentCount = async (resolvedCourseId) => {
    const cachedCount = readCachedEnrollmentCount(resolvedCourseId)
    if (cachedCount !== null) {
      setEnrolledCount(cachedCount)
      return
    }

    try {
      // Server-side count: students may not read other students' enrollments.
      const response = await fetch(`/api/course-enrollment-count?courseId=${encodeURIComponent(resolvedCourseId)}`)
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const result = await response.json()
      const count = Number(result?.count || 0)
      setEnrolledCount(count)
      writeCachedEnrollmentCount(resolvedCourseId, count)
    } catch (error) {
      console.warn("Unable to load enrollment count:", error)
    }
  }

  const loadTeachers = async (courseData) => {
    if (!courseData.instructors?.length) {
      setTeachers([])
      return
    }
    try {
      const teachersSnapshot = await getDocs(
        query(
          collection(db, "teachers"),
          where("name", "in", courseData.instructors.slice(0, 10)),
        ),
      )
      setTeachers(teachersSnapshot.docs.map((teacherDoc) => ({
        id: teacherDoc.id,
        ...teacherDoc.data(),
      })))
    } catch (error) {
      console.warn("Unable to load course instructors:", error)
    }
  }

  const refreshAccess = async (resolvedCourseId) => {
    if (!currentUser?.uid || !resolvedCourseId) {
      setHasAccess(false)
      setHasPendingPayment(false)
      return
    }

    if (canOpenAnyCourse(resolvedCourseId)) {
      setHasAccess(true)
      setHasPendingPayment(false)
      return
    }

    try {
      const pendingPromise = getDocs(
        query(
          collection(db, "payments"),
          where("userId", "==", currentUser.uid),
          where("status", "==", "pending"),
        ),
      )

      const enrollmentDoc = await getDoc(
        doc(db, "userCourses", `${currentUser.uid}_${resolvedCourseId}`),
      )

      if (enrollmentDoc.exists()) {
        setHasAccess(true)
      } else {
        const paymentsSnapshot = await getDocs(
          query(
            collection(db, "payments"),
            where("userId", "==", currentUser.uid),
            where("status", "==", "approved"),
          ),
        )
        setHasAccess(paymentsSnapshot.docs.some((paymentDoc) => {
          const payment = paymentDoc.data()
          return payment.courses?.some((item) => item.id === resolvedCourseId)
        }))
      }

      const pendingSnapshot = await pendingPromise
      setHasPendingPayment(pendingSnapshot.docs.some((paymentDoc) => {
        const payment = paymentDoc.data()
        return payment.courses?.some((item) => item.id === resolvedCourseId)
      }))
    } catch (error) {
      console.warn("Unable to refresh course access:", error)
    }
  }

  useEffect(() => {
    fetchCourseData()
  }, [courseId])

  useEffect(() => {
    if (!course?.id) return
    refreshAccess(course.id)
  }, [course?.id, currentUser?.uid, hasEveryCourse])

  useEffect(() => {
    if (!course?.id || !currentUser?.uid) return
    const enrollmentId = `${currentUser.uid}_${course.id}`
    const onCacheUpdated = (event) => {
      const detail = event?.detail || {}
      if (
        (detail.collection === "userCourses" && (!detail.docId || detail.docId === enrollmentId)) ||
        detail.collection === "payments"
      ) {
        refreshAccess(course.id)
      }
    }
    window.addEventListener("easy-education-cache-updated", onCacheUpdated)
    return () => window.removeEventListener("easy-education-cache-updated", onCacheUpdated)
  }, [course?.id, currentUser?.uid])

  const fetchCourseData = async () => {
    if (!course) setLoading(true)
    try {
      let courseData = null

      if (isFirebaseId(courseId)) {
        const courseDoc = await getDoc(doc(db, "courses", courseId))
        if (courseDoc.exists()) {
          courseData = { id: courseDoc.id, ...courseDoc.data() }
        }
      } else {
        const snapshot = await getDocs(
          query(collection(db, "courses"), where("slug", "==", courseId)),
        )
        if (!snapshot.empty) {
          const courseDoc = snapshot.docs[0]
          courseData = { id: courseDoc.id, ...courseDoc.data() }
        }
      }

      if (!courseData) {
        setCourse(null)
        return
      }

      setCourse(courseData)
      setSelectedPurchaseOption(courseData.purchaseOptions?.[0]?.id || "")
      setLoading(false)

      // Secondary information must never block the primary course view.
      loadEnrollmentCount(courseData.id)
      loadTeachers(courseData)
    } catch (error) {
      console.error("Error fetching course data:", error)
      setCourse(null)
    } finally {
      setLoading(false)
    }
  }

  const handleBuyNow = () => {
    if (course) {
      setCartItem({
        ...course,
        price: displayedPrice,
        purchaseOption: activePurchaseOption
          ? {
              id: activePurchaseOption.id,
              label: activePurchaseOption.label,
              price: displayedPrice,
            }
          : null,
      })
      navigate("/checkout")
    }
  }

  const handleWhatsAppOrder = () => {
    if (!course) return

    const courseLink = window.location.href
    const packageText = activePurchaseOption ? ` (${activePurchaseOption.label})` : ""
    const message = `আমি ${course.title}${packageText} কোর্সটি কিনতে চাই, মূল্য: ৳${displayedPrice}। কোর্সের লিংক: ${courseLink}`
    const whatsappUrl = `https://wa.me/8801881114519?text=${encodeURIComponent(message)}`
    window.open(whatsappUrl, "_blank", "noopener,noreferrer")
  }

  const handleWatchNow = () => {
    navigate(courseContentPath(course))
  }

  const handleEnrollFree = async () => {
    if (!currentUser) {
      navigate("/login")
      return
    }

    if (enrollingFree) return
    setEnrollingFree(true)

    try {
      const transactionId = `FREE_${Date.now()}_${currentUser.uid}`
      const response = await fetch("/api/process-enrollment", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          transaction_id: transactionId,
          skipPaymentVerification: true,
          userId: currentUser.uid,
          userName: currentUser.displayName || "User",
          userEmail: currentUser.email || "",
          mobileNumber: "",
          courses: [
            {
              id: course.id,
              title: course.title,
              price: 0,
              courseFormat: course.courseFormat || "single",
              bundledCourses: course.bundledCourses || [],
            },
          ],
          subtotal: 0,
          discount: 0,
          couponCode: "",
          finalAmount: 0,
          paymentMethod: "Free Enrollment",
        }),
      })

      const result = await response.json()
      if (!response.ok || !result.success) {
        throw new Error(result.error || "Failed to enroll")
      }

      setHasAccess(true)
      if (!result.alreadyProcessed) {
        setEnrolledCount((count) => {
          const next = count + 1
          writeCachedEnrollmentCount(course.id, next)
          return next
        })
      }
    } catch (error) {
      console.error("Error enrolling in free course:", error)
      alert("Failed to enroll. Please try again.")
    } finally {
      setEnrollingFree(false)
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen px-4 py-12" aria-busy="true" aria-label="Loading course">
        <div className="container mx-auto max-w-6xl">
          <div className="mb-6 aspect-video animate-pulse rounded-xl bg-muted lg:hidden" />
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
            <div className="space-y-6 lg:col-span-2">
              <div className="rounded-xl border border-border bg-card p-6">
                <div className="mb-4 h-10 w-3/4 animate-pulse rounded bg-muted" />
                <div className="space-y-3">
                  <div className="h-4 w-full animate-pulse rounded bg-muted" />
                  <div className="h-4 w-11/12 animate-pulse rounded bg-muted" />
                  <div className="h-4 w-4/5 animate-pulse rounded bg-muted" />
                </div>
                <div className="mt-8 grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="h-16 animate-pulse rounded-lg bg-muted" />
                  <div className="h-16 animate-pulse rounded-lg bg-muted" />
                </div>
              </div>
              <div className="h-56 animate-pulse rounded-xl border border-border bg-muted" />
            </div>
            <div>
              <div className="mb-6 hidden aspect-video animate-pulse rounded-xl bg-muted lg:block" />
              <div className="space-y-4 rounded-xl border border-border bg-card p-6">
                <div className="h-10 w-1/2 animate-pulse rounded bg-muted" />
                <div className="h-12 w-full animate-pulse rounded bg-muted" />
                <div className="h-12 w-full animate-pulse rounded bg-muted" />
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (!course) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <h2 className="text-2xl font-bold mb-2">Course not found</h2>
          <p className="text-muted-foreground">The course you're looking for doesn't exist.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen py-12 px-4">
      <div className="container mx-auto max-w-6xl">
        {/* Mobile Course Image - Show at top on mobile only */}
        <div className="lg:hidden mb-6">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="aspect-video bg-gradient-to-br from-primary/20 to-secondary/20 rounded-xl overflow-hidden"
          >
            {course.thumbnailURL ? (
              <img
                src={course.thumbnailURL || "/placeholder.svg"}
                alt={course.title}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <Play className="w-24 h-24 text-primary/50" />
              </div>
            )}
          </motion.div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Main Content */}
          <div className="lg:col-span-2 space-y-6">
            {/* Course Info */}
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
              <div className="bg-card border border-border rounded-xl p-6">
                <h1 className="text-3xl md:text-4xl font-bold mb-4">{course.title}</h1>
                <div 
                  className="text-base text-muted-foreground mb-6 prose prose-sm max-w-none dark:prose-invert"
                  dangerouslySetInnerHTML={{ __html: course.description || '' }}
                />

                {/* Teachers Section */}
                {teachers.length > 0 && (
                  <div className="border-t border-border pt-6">
                    <h3 className="text-xl font-semibold mb-4">Course Instructors</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {teachers.map((teacher) => (
                        <div
                          key={teacher.id}
                          className="flex items-center gap-3 p-3 bg-muted/30 border border-border rounded-lg hover:bg-muted/50 transition-colors"
                        >
                          <div className="flex-shrink-0">
                            {teacher.imageURL ? (
                              <img
                                src={teacher.imageURL}
                                alt={teacher.name}
                                className="w-12 h-12 rounded-full object-cover border-2 border-primary/20"
                              />
                            ) : (
                              <div className="w-12 h-12 rounded-full bg-gradient-to-br from-primary to-secondary flex items-center justify-center">
                                <Users className="w-5 h-5 text-white" />
                              </div>
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <h4 className="font-semibold text-sm mb-0.5">{teacher.name}</h4>
                            {teacher.bio && (
                              <p className="text-xs text-muted-foreground line-clamp-1">{teacher.bio}</p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </motion.div>

            {/* Demo Videos Section */}
            {demoVideos.length > 0 && (
              <motion.div 
                initial={{ opacity: 0, y: 20 }} 
                animate={{ opacity: 1, y: 0 }} 
                transition={{ delay: 0.2 }}
                className="bg-card border border-border rounded-xl p-6"
              >
                <h3 className="text-xl font-semibold mb-4 flex items-center gap-2">
                  <Video className="w-5 h-5" />
                  Demo Videos
                </h3>
                
                {selectedDemoVideo ? (
                  (() => {
                    const getYouTubeID = (url) => {
                      const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/;
                      const match = url.match(regExp);
                      return (match && match[2].length === 11) ? match[2] : null;
                    };
                    const videoId = getYouTubeID(selectedDemoVideo.url);
                    
                    return (
                      <div className="space-y-4">
                        <div className="aspect-video rounded-lg overflow-hidden bg-black">
                          {videoId ? (
                            <iframe
                              className="w-full h-full"
                              src={`https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1`}
                              title={selectedDemoVideo.title}
                              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                              allowFullScreen
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-muted-foreground">
                              Invalid YouTube URL
                            </div>
                          )}
                        </div>
                        <div className="flex items-center justify-between">
                          <h4 className="text-lg font-medium">{selectedDemoVideo.title}</h4>
                          <button
                            onClick={() => setSelectedDemoVideo(null)}
                            className="px-4 py-2 text-sm bg-muted hover:bg-muted/80 rounded-lg transition-colors"
                          >
                            View All
                          </button>
                        </div>
                      </div>
                    );
                  })()
                ) : (
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    {demoVideos.map((video, index) => {
                      const getYouTubeID = (url) => {
                        const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/;
                        const match = url.match(regExp);
                        return (match && match[2].length === 11) ? match[2] : null;
                      };
                      
                      const videoId = getYouTubeID(video.url);
                      
                      return (
                        <motion.div
                          key={index}
                          initial={{ opacity: 0, scale: 0.95 }}
                          animate={{ opacity: 1, scale: 1 }}
                          transition={{ delay: index * 0.1 }}
                          onClick={() => setSelectedDemoVideo(video)}
                          className="group cursor-pointer bg-muted/30 border border-border rounded-lg overflow-hidden hover:shadow-lg hover:border-primary/50 transition-all"
                        >
                          <div className="aspect-video bg-gradient-to-br from-primary/20 to-secondary/20 relative">
                            {videoId ? (
                              <img
                                src={`https://img.youtube.com/vi/${videoId}/mqdefault.jpg`}
                                alt={video.title}
                                className="w-full h-full object-cover"
                                onError={(e) => {
                                  e.target.onerror = null;
                                  e.target.src = `https://img.youtube.com/vi/${videoId}/default.jpg`;
                                }}
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <Video className="w-12 h-12 text-primary/50" />
                              </div>
                            )}
                            <div className="absolute inset-0 flex items-center justify-center bg-black/30 group-hover:bg-black/50 transition-colors">
                              <div className="w-16 h-16 rounded-full bg-primary/90 flex items-center justify-center group-hover:scale-110 transition-transform">
                                <Play className="w-8 h-8 text-white ml-1" />
                              </div>
                            </div>
                          </div>
                          <div className="p-4">
                            <h4 className="font-medium text-sm line-clamp-2 group-hover:text-primary transition-colors">
                              {video.title}
                            </h4>
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>
                )}
              </motion.div>
            )}
          </div>

          {/* Sidebar - Image and Purchase Card: stays in view on desktop while the details scroll */}
          <div className="lg:col-span-1 lg:sticky lg:top-24 lg:self-start lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto lg:overscroll-contain [scrollbar-width:thin]">
            {/* Course Image - Desktop only (mobile shows at top) */}
            <motion.div
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              className="hidden lg:block aspect-video bg-gradient-to-br from-primary/20 to-secondary/20 rounded-xl overflow-hidden mb-6"
            >
              {course.thumbnailURL ? (
                <img
                  src={course.thumbnailURL || "/placeholder.svg"}
                  alt={course.title}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <Play className="w-24 h-24 text-primary/50" />
                </div>
              )}
            </motion.div>

            {/* Purchase Card */}
            <motion.div
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.1 }}
              className="bg-card border border-border rounded-xl p-6"
            >
              {hasAccess ? (
                <div className="space-y-4">
                  <div className="bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 rounded-lg p-4">
                    <div className="flex items-center gap-2 mb-2">
                      <Check className="w-5 h-5 text-green-600 dark:text-green-400" />
                      <span className="font-semibold text-green-600 dark:text-green-400">You own this course</span>
                    </div>
                    <p className="text-sm text-green-700 dark:text-green-300">
                      Your payment has been approved. Start learning now!
                    </p>
                  </div>
                  <div className="flex items-center justify-center gap-2 rounded-lg bg-muted/50 py-3">
                    <Users className="h-5 w-5 text-primary" />
                    <span className="text-sm font-medium">
                      {enrolledCount} {enrolledCount === 1 ? "student" : "students"} enrolled
                    </span>
                  </div>
                  <button
                    onClick={handleWatchNow}
                    className="w-full py-3 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg transition-colors font-medium flex items-center justify-center gap-2"
                  >
                    <Play className="w-5 h-5" />
                    Continue Course
                  </button>
                </div>
              ) : hasPendingPayment ? (
                <div className="space-y-4">
                  <div className="bg-yellow-50 dark:bg-yellow-950/30 border border-yellow-200 dark:border-yellow-800 rounded-lg p-4">
                    <div className="flex items-center gap-2 mb-2">
                      <AlertCircle className="w-5 h-5 text-yellow-600 dark:text-yellow-400" />
                      <span className="font-semibold text-yellow-600 dark:text-yellow-400">Payment Pending</span>
                    </div>
                    <p className="text-sm text-yellow-700 dark:text-yellow-300">
                      Your payment is awaiting admin approval. You'll get access once it's approved.
                    </p>
                  </div>
                  <button
                    onClick={() => navigate("/payment-history")}
                    className="w-full py-3 bg-muted hover:bg-muted/80 text-foreground rounded-lg transition-colors font-medium"
                  >
                    View Payment Status
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="text-center pb-4 border-b border-border">
                    <div className="text-4xl font-bold mb-2">
                      {displayedPrice ? (
                        <>
                          ৳{displayedPrice}
                        </>
                      ) : (
                        "Free"
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground">One-time payment • Lifetime access</p>
                  </div>

                  <div className="flex items-center justify-center gap-2 py-3 bg-muted/50 rounded-lg">
                    <Users className="w-5 h-5 text-primary" />
                    <span className="text-sm font-medium">
                      {enrolledCount} {enrolledCount === 1 ? 'student' : 'students'} enrolled
                    </span>
                  </div>

                  {purchaseOptions.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-sm font-semibold">আপনার প্যাকেজ নির্বাচন করুন</p>
                      {purchaseOptions.map((option) => {
                        const isSelected = activePurchaseOption?.id === option.id
                        return (
                          <button
                            key={option.id}
                            type="button"
                            onClick={() => setSelectedPurchaseOption(option.id)}
                            className={`w-full rounded-lg border p-3 text-left transition-colors ${
                              isSelected
                                ? "border-primary bg-primary/10"
                                : "border-border bg-background hover:border-primary/50"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-sm font-medium">{option.label}</span>
                              <span className="text-base font-bold text-primary">৳{Number(option.price)}</span>
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  )}

                  <div className="space-y-3">
                    {displayedPrice === 0 ? (
                      <button
                        onClick={handleEnrollFree}
                        disabled={enrollingFree}
                        className="w-full py-3 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg transition-colors font-medium flex items-center justify-center gap-2 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <Check className="w-5 h-5" />
                        {enrollingFree ? "Enrolling..." : "Enroll Free"}
                      </button>
                    ) : (
                      <>
                        <button
                          onClick={handleBuyNow}
                          className="w-full py-3 bg-primary hover:bg-primary/90 text-primary-foreground rounded-lg transition-colors font-medium"
                        >
                          Buy Now
                        </button>
                        <button
                          type="button"
                          onClick={handleWhatsAppOrder}
                          className="w-full py-3 bg-[#25D366] hover:bg-[#20bd5a] text-white rounded-lg transition-colors font-medium flex items-center justify-center gap-2"
                        >
                          <MessageCircle className="w-5 h-5" />
                          WhatsApp-এ অর্ডার করুন
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}
            </motion.div>
          </div>
        </div>
      </div>
    </div>
  )
}