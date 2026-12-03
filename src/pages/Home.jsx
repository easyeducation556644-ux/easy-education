"use client"

import { useState, useEffect, useMemo, useCallback } from "react"
import { Link, useNavigate } from "react-router-dom"
import { motion } from "framer-motion"
import { Search, TrendingUp, ArrowRight, BookOpen, Award, Infinity, LayoutGrid, Gift, GraduationCap, ChevronLeft, ChevronRight } from "lucide-react"
import CourseCard from "../components/CourseCard"
import { collection, query, orderBy, getDocs, where } from "firebase/firestore"
import { db } from "../lib/firebase"
import { getCategoryFamilyTitles, isTopLevelCategory, sortCategoriesByOrder } from "../lib/categoryOrder"
import { getCourseCategories } from "../lib/courseCategories"
import { useAuth } from "../contexts/AuthContext"
import useEmblaCarousel from "embla-carousel-react"
import Autoplay from "embla-carousel-autoplay"

export default function Home() {
  const navigate = useNavigate()
  const { isAdmin, currentUser } = useAuth()
  const [searchQuery, setSearchQuery] = useState("")
  const [trendingCourses, setTrendingCourses] = useState([])
  const [categories, setCategories] = useState([])
  const [loading, setLoading] = useState(true)
  const [purchasedBundleCourses, setPurchasedBundleCourses] = useState(new Set())
  
  useEffect(() => {
    fetchData()
  }, [isAdmin, currentUser])

  const fetchData = async () => {
    try {
      if (!db) {
        console.warn(" Firebase not available, skipping data fetch")
        setLoading(false)
        return
      }

      let purchasedBundleSet = new Set()
      
      if (currentUser) {
        const userCoursesQuery = query(collection(db, "userCourses"), where("userId", "==", currentUser.uid))
        const userCoursesSnapshot = await getDocs(userCoursesQuery)
        
        for (const doc of userCoursesSnapshot.docs) {
          const userCourse = doc.data()
          // If this userCourse entry is for a bundle course itself, hide it
          if (userCourse.isBundle) {
            purchasedBundleSet.add(userCourse.courseId)
          }
          // Also hide bundles if user has courses from that bundle
          if (userCourse.bundleId) {
            purchasedBundleSet.add(userCourse.bundleId)
          }
        }
        setPurchasedBundleCourses(purchasedBundleSet)
      }

      const coursesQuery = query(collection(db, "courses"), orderBy("createdAt", "desc"))
      const coursesSnapshot = await getDocs(coursesQuery)
      let coursesData = coursesSnapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }))
      
      if (!isAdmin) {
        coursesData = coursesData.filter(course => course.publishStatus !== "draft")
      }
      
      if (currentUser && purchasedBundleSet.size > 0) {
        coursesData = coursesData.filter(course => 
          course.courseFormat !== 'bundle' || !purchasedBundleSet.has(course.id)
        )
      }
      
      setTrendingCourses(coursesData)

      const categoriesSnapshot = await getDocs(collection(db, "categories"))
      const categoriesData = sortCategoriesByOrder(
        categoriesSnapshot.docs.map((categoryDoc) => ({
          id: categoryDoc.id,
          ...categoryDoc.data(),
        })),
      )
      setCategories(categoriesData)
    } catch (error) {
      console.error(" Error fetching data:", error)
      // Continue with empty data
    } finally {
      setLoading(false)
    }
  }

  const topCategories = useMemo(() => categories.filter(isTopLevelCategory), [categories])

  const categoryRows = useMemo(
    () =>
      categories
        .filter(isTopLevelCategory)
        .map((category) => ({
          category,
          courses: trendingCourses.filter((course) => {
            const family = getCategoryFamilyTitles(categories, category)
            return getCourseCategories(course).some((title) => family.includes(title))
          }),
        }))
        .filter((row) => row.courses.length > 0),
    [categories, trendingCourses],
  )

  const handleSearch = (e) => {
    e.preventDefault()
    if (searchQuery.trim()) {
      navigate(`/courses?q=${encodeURIComponent(searchQuery.trim())}`)
      setSearchQuery("")
    }
  }

  const handleCategoryClick = (category) => {
    navigate(`/courses?category=${encodeURIComponent(category.title)}`)
  }

  return (
    <div className="min-h-screen">
      <section className="relative bg-background py-20 md:py-32 lg:py-40 px-4 overflow-hidden">
        {/* Subtle grid background */}
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#8080800a_1px,transparent_1px),linear-gradient(to_bottom,#8080800a_1px,transparent_1px)] bg-[size:24px_24px]"></div>

        {/* Minimal gradient overlay */}
        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-background/50 to-background pointer-events-none"></div>

        <div className="container mx-auto relative z-10">
          <div className="max-w-4xl mx-auto text-center">
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4 }}
              className="mb-8"
            >
              <span className="inline-flex items-center gap-2 px-3 py-1 bg-muted/50 border border-border rounded-full text-xs font-medium text-muted-foreground">
                <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></div>
                Trusted by 10,000+ Students
              </span>
            </motion.div>

            <motion.h1
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1, duration: 0.4 }}
              className="text-4xl sm:text-5xl md:text-6xl lg:text-7xl font-bold mb-6 leading-tight tracking-tight"
            >
              Unlock Your Potential with{" "}
              <span className="relative inline-block">
                <span className="bg-gradient-to-r from-foreground via-foreground to-foreground/80 bg-clip-text text-transparent">
                  Easy Education
                </span>
              </span>
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2, duration: 0.4 }}
              className="text-base md:text-lg text-muted-foreground mb-12 max-w-2xl mx-auto leading-relaxed"
            >
              Access quality education from anywhere, anytime. Start your learning journey today with courses designed to help you achieve your goals and excel in your studies.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3, duration: 0.4 }}
              className="flex flex-col sm:flex-row items-center justify-center gap-3 mb-12"
            >
              <Link
                to="/courses"
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-foreground text-background rounded-lg hover:bg-foreground/90 transition-all font-medium text-sm group"
              >
                Start Learning
                <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </Link>
              <form onSubmit={handleSearch} className="relative w-full sm:w-auto">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search courses..."
                  className="w-full sm:w-64 pl-10 pr-4 py-2.5 bg-muted/50 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-ring text-sm placeholder:text-muted-foreground/60"
                />
              </form>
            </motion.div>

            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.4, duration: 0.4 }}
              className="flex flex-wrap items-center justify-center gap-4 text-xs text-muted-foreground"
            >
              <div className="flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5" />
                <span>1000+ Courses</span>
              </div>
              <div className="w-1 h-1 rounded-full bg-border"></div>
              <div className="flex items-center gap-1.5">
                <Award className="w-3.5 h-3.5" />
                <span>Expert Instructors</span>
              </div>
              <div className="w-1 h-1 rounded-full bg-border"></div>
              <div className="flex items-center gap-1.5">
                <Infinity className="w-3.5 h-3.5" />
                <span>Lifetime Access</span>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* All Categories */}
      {topCategories.length > 0 && (
        <section className="py-12 md:py-14 px-4 bg-muted/30">
          <div className="container mx-auto max-w-7xl">
            <div className="flex items-center gap-3 mb-8">
              <span className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
                <LayoutGrid className="w-5 h-5" />
              </span>
              <h2 className="text-3xl md:text-4xl font-serif font-bold">All Categories</h2>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
              {topCategories.map((category, index) => (
                <motion.div
                  key={category.id}
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ delay: index * 0.04 }}
                >
                  <button onClick={() => handleCategoryClick(category)} className="w-full text-left">
                    <div className="bg-card border border-border rounded-lg overflow-hidden hover:border-primary hover:shadow-lg transition-all group cursor-pointer">
                      <div className="aspect-video bg-gradient-to-br from-primary/20 to-secondary/20 relative overflow-hidden">
                        {category.imageURL ? (
                          <img
                            src={category.imageURL}
                            alt={category.title}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-primary/10 to-secondary/10 p-4">
                            <h3 className="text-center font-bold text-lg md:text-xl bg-gradient-to-r from-primary to-secondary bg-clip-text text-transparent">
                              {category.title}
                            </h3>
                          </div>
                        )}
                      </div>
                      <div className="p-3">
                        <h3 className="text-sm md:text-base font-semibold text-center group-hover:text-primary transition-colors">
                          {category.title}
                        </h3>
                      </div>
                    </div>
                  </button>
                </motion.div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* One row per category, in the admin category order; empty categories are skipped. */}
      {loading ? (
        <section className="py-12 md:py-14 px-4">
          <div className="container mx-auto max-w-7xl grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="bg-card border border-border rounded-xl p-4 animate-pulse">
                <div className="aspect-video bg-muted rounded-lg mb-4"></div>
                <div className="h-6 bg-muted rounded mb-2"></div>
                <div className="h-4 bg-muted rounded w-2/3"></div>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <>
          {categoryRows.map((row, index) => (
            <CourseRow
              key={row.category.id}
              title={row.category.title}
              icon={row.category.title.toLowerCase().includes("free") ? Gift : GraduationCap}
              courses={row.courses}
              seeAllTo={`/courses?category=${encodeURIComponent(row.category.title)}`}
              shaded={index % 2 === 1}
            />
          ))}

          {trendingCourses.length > 0 ? (
            <CourseRow
              title="Trending Courses"
              icon={TrendingUp}
              courses={trendingCourses}
              seeAllTo="/courses"
              shaded={categoryRows.length % 2 === 1}
            />
          ) : (
            <div className="text-center py-12 text-muted-foreground">
              <p>No courses available yet. Check back soon!</p>
            </div>
          )}
        </>
      )}
    </div>
  )
}

// A horizontal, auto-moving course row with previous/next arrows and a "See All" link.
function CourseRow({ title, icon: Icon, courses, seeAllTo, shaded }) {
  const [emblaRef, emblaApi] = useEmblaCarousel(
    { loop: courses.length > 1, align: "start", slidesToScroll: 1, containScroll: "trimSnaps" },
    [Autoplay({ delay: 3500, stopOnInteraction: false, stopOnMouseEnter: true })],
  )
  const scrollPrev = useCallback(() => emblaApi?.scrollPrev(), [emblaApi])
  const scrollNext = useCallback(() => emblaApi?.scrollNext(), [emblaApi])

  return (
    <section className={`py-10 md:py-12 px-4 ${shaded ? "bg-muted/30" : ""}`}>
      <div className="container mx-auto max-w-7xl">
        <div className="flex items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-3 min-w-0">
            <Icon className="w-6 h-6 text-primary flex-shrink-0" />
            <h2 className="text-2xl md:text-3xl font-serif font-bold truncate">{title}</h2>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={scrollPrev}
              aria-label={`Previous ${title}`}
              className="w-9 h-9 rounded-full border border-border bg-card flex items-center justify-center hover:border-primary hover:text-primary transition-colors"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={scrollNext}
              aria-label={`Next ${title}`}
              className="w-9 h-9 rounded-full border border-border bg-card flex items-center justify-center hover:border-primary hover:text-primary transition-colors"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
            <Link
              to={seeAllTo}
              className="hidden sm:inline-flex items-center gap-1 ml-1 px-3 py-2 text-sm font-medium text-primary hover:underline whitespace-nowrap"
            >
              See All
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>

        <div className="overflow-hidden" ref={emblaRef}>
          <div className="flex gap-3 sm:gap-4 md:gap-5 px-1">
            {courses.map((course) => (
              <div
                key={course.id}
                className="flex-[0_0_calc(80%_-_12px)] min-w-0 sm:flex-[0_0_calc(45%_-_16px)] md:flex-[0_0_calc(30%_-_20px)] lg:flex-[0_0_calc(22%_-_20px)]"
              >
                <CourseCard course={course} showMinimal={true} />
              </div>
            ))}
          </div>
        </div>

        <div className="sm:hidden mt-4 text-center">
          <Link to={seeAllTo} className="inline-flex items-center gap-1 text-sm font-medium text-primary">
            See All
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    </section>
  )
}
