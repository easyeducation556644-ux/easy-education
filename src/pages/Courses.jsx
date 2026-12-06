"use client"

import { useEffect, useMemo, useState } from "react"
import { Link, useLocation, useSearchParams } from "react-router-dom"
import { motion } from "framer-motion"
import { ArrowLeft, BookOpen, ChevronLeft, ChevronRight, LayoutGrid, Search } from "lucide-react"
import CourseCard from "../components/CourseCard"
import { collection, getDocs, query, where } from "firebase/firestore"
import { db } from "../lib/firebase"
import { useAuth } from "../contexts/AuthContext"
import { getCourseCategories } from "../lib/courseCategories"
import { readViewSnapshot, writeViewSnapshot } from "../lib/viewSnapshotCache"
import { getChildCategories, sortCategoriesByOrder } from "../lib/categoryOrder"

const COURSES_PER_PAGE = 20
const CATALOG_VIEW_KEY = "courses:global-catalog:v1"

const createdAtMillis = (course) => {
  const value = course?.createdAt
  if (typeof value?.toMillis === "function") return value.toMillis()
  if (typeof value?.seconds === "number") return value.seconds * 1000
  const parsed = new Date(value || 0).getTime()
  return Number.isFinite(parsed) ? parsed : 0
}

function matchesSearch(course, rawSearch) {
  const search = rawSearch.trim().toLowerCase()
  if (!search) return true
  const keywords = Array.isArray(course.searchKeywords)
    ? course.searchKeywords.join(" ").toLowerCase()
    : String(course.searchKeywords || "").toLowerCase()
  return (
    String(course.title || "").toLowerCase().includes(search) ||
    String(course.description || "").toLowerCase().includes(search) ||
    getCourseCategories(course).some((category) => category.toLowerCase().includes(search)) ||
    keywords.includes(search)
  )
}

// Category / search state lives in the URL (?category=&q=&page=) so the browser Back
// button returns to the same category page; ScrollRestoration restores the position.
export default function Courses() {
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const { isAdmin, currentUser } = useAuth()
  const category = searchParams.get("category") || ""
  const searchQuery = searchParams.get("q") || ""
  const requestedPage = Math.max(1, Number.parseInt(searchParams.get("page") || "1", 10) || 1)

  const [catalog, setCatalog] = useState(() => readViewSnapshot(CATALOG_VIEW_KEY)?.courses || null)
  const [bundleIds, setBundleIds] = useState(() => new Set())
  const [cacheRevision, setCacheRevision] = useState(0)
  const [categoryDocs, setCategoryDocs] = useState(() => readViewSnapshot("courses:categories:v1")?.categories || [])

  useEffect(() => {
    let cancelled = false
    getDocs(collection(db, "categories"))
      .then((snapshot) => {
        if (cancelled) return
        const all = sortCategoriesByOrder(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })))
        setCategoryDocs(all)
        writeViewSnapshot("courses:categories:v1", { categories: all })
      })
      .catch((error) => console.error("Error loading categories:", error))
    return () => { cancelled = true }
  }, [])

  const currentCategory = useMemo(
    () => categoryDocs.find((item) => item.title === category) || null,
    [categoryDocs, category],
  )
  const subCategories = useMemo(
    () => (currentCategory ? getChildCategories(categoryDocs, currentCategory.id) : []),
    [categoryDocs, currentCategory],
  )
  const parentCategory = useMemo(
    () => (currentCategory?.parentId ? categoryDocs.find((item) => item.id === currentCategory.parentId) || null : null),
    [categoryDocs, currentCategory],
  )

  // Links from older code pass the filter through router state; move it into the URL.
  useEffect(() => {
    const state = location.state
    if (!state?.categoryFilter && !state?.searchQuery) return
    const next = new URLSearchParams(searchParams)
    if (state.categoryFilter) next.set("category", state.categoryFilter)
    if (state.searchQuery) next.set("q", state.searchQuery)
    next.delete("page")
    setSearchParams(next, { replace: true, state: null })
  }, [location.state])

  useEffect(() => {
    const handler = (event) => {
      if (event.detail?.collection === "courses") setCacheRevision((value) => value + 1)
    }
    window.addEventListener("easy-education-cache-updated", handler)
    return () => window.removeEventListener("easy-education-cache-updated", handler)
  }, [])

  useEffect(() => {
    let cancelled = false
    getDocs(collection(db, "courses"))
      .then((snapshot) => {
        if (cancelled) return
        const all = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))
        setCatalog(all)
        writeViewSnapshot(CATALOG_VIEW_KEY, { courses: all })
      })
      .catch((error) => {
        console.error("Error loading courses:", error)
        if (!cancelled) setCatalog((current) => current || [])
      })
    return () => { cancelled = true }
  }, [cacheRevision])

  useEffect(() => {
    if (!currentUser) {
      setBundleIds(new Set())
      return
    }
    let cancelled = false
    getDocs(query(collection(db, "userCourses"), where("userId", "==", currentUser.uid)))
      .then((snapshot) => {
        if (cancelled) return
        const ids = new Set()
        snapshot.docs.forEach((item) => {
          const data = item.data()
          if (data.isBundle) ids.add(data.courseId)
          if (data.bundleId) ids.add(data.bundleId)
        })
        setBundleIds(ids)
      })
      .catch((error) => console.error("Error loading course entitlements:", error))
    return () => { cancelled = true }
  }, [currentUser?.uid])

  const filtered = useMemo(() => {
    if (!catalog) return []
    return catalog
      .filter((course) => isAdmin || course.publishStatus !== "draft")
      .filter((course) => course.courseFormat !== "bundle" || !bundleIds.has(course.id))
      .filter((course) => {
        if (!category) return true
        const titles = getCourseCategories(course)
        if (!titles.includes(category)) {
          // While searching inside a parent, also search its sub-categories' courses.
          return Boolean(searchQuery.trim()) && subCategories.some((child) => titles.includes(child.title))
        }
        // A parent with sub-categories lists only the courses not already filed under one of them.
        if (subCategories.length > 0 && !searchQuery.trim()) {
          return !subCategories.some((child) => titles.includes(child.title))
        }
        return true
      })
      .filter((course) => matchesSearch(course, searchQuery))
      .sort((a, b) => createdAtMillis(b) - createdAtMillis(a))
  }, [catalog, isAdmin, bundleIds, category, searchQuery, subCategories])

  // Students only see sub-categories that already hold at least one course; admins see all of them.
  const visibleSubCategories = useMemo(() => {
    if (isAdmin) return subCategories
    return subCategories.filter((child) => (catalog || []).some((course) => course.publishStatus !== "draft" && getCourseCategories(course).includes(child.title)))
  }, [subCategories, catalog, isAdmin])
  // "HSC 26 Academic" is shown as just "Academic" inside the HSC 26 page.
  const shortTitle = (child) => (currentCategory && child.title.startsWith(`${currentCategory.title} `) ? child.title.slice(currentCategory.title.length + 1) : child.title)
  const showSubCategories = visibleSubCategories.length > 0 && !searchQuery.trim()
  const openCategory = (title) => {
    const next = new URLSearchParams()
    next.set("category", title)
    setSearchParams(next)
    window.scrollTo({ top: 0 })
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / COURSES_PER_PAGE))
  const page = Math.min(requestedPage, totalPages)
  const pageCourses = filtered.slice((page - 1) * COURSES_PER_PAGE, page * COURSES_PER_PAGE)
  const loading = catalog === null

  const updateParams = (changes, { replace = false } = {}) => {
    const next = new URLSearchParams(searchParams)
    Object.entries(changes).forEach(([key, value]) => {
      if (value === "" || value === null || value === undefined || (key === "page" && value === 1)) next.delete(key)
      else next.set(key, String(value))
    })
    setSearchParams(next, { replace })
  }

  const changeSearch = (value) => updateParams({ q: value, page: 1 }, { replace: true })

  const goToPage = (nextPage) => {
    if (nextPage < 1 || nextPage > totalPages || nextPage === page) return
    updateParams({ page: nextPage })
    window.scrollTo({ top: 0, behavior: "smooth" })
  }

  return (
    <div className="min-h-screen py-8 md:py-12 px-4 md:px-6">
      <div className="container mx-auto max-w-7xl">
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="mb-6 md:mb-8">
          {parentCategory && (
            <Link
              to={`/courses?category=${encodeURIComponent(parentCategory.title)}`}
              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-primary mb-3"
            >
              <ArrowLeft className="w-4 h-4" /> {parentCategory.title}
            </Link>
          )}
          <h1 className="text-3xl md:text-4xl font-bold mb-2 flex items-center gap-3">
            <LayoutGrid className="w-7 h-7 text-primary flex-shrink-0" />
            {category || "All Courses"}
          </h1>
          <p className="text-base md:text-lg text-muted-foreground">তোমার প্রয়োজনীয় কোর্সটি পেতে সার্চ করো।</p>
        </motion.div>

        {!showSubCategories && (
        <div className="bg-card border border-border rounded-lg p-4 md:p-5 mb-6 shadow-sm">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              type="text"
              value={searchQuery}
              onChange={(event) => changeSearch(event.target.value)}
              placeholder={category ? `Search in ${category}...` : "Search all courses..."}
              className="w-full pl-10 pr-4 py-2.5 bg-input border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent text-sm"
            />
          </div>
        </div>
        )}

        {showSubCategories && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4 mb-10">
            {visibleSubCategories.map((child, index) => (
              <motion.button
                key={child.id}
                type="button"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: index * 0.04 }}
                onClick={() => openCategory(child.title)}
                className="w-full text-left bg-card border border-slate-300 dark:border-border rounded-lg overflow-hidden shadow-[0_6px_18px_-6px_rgba(15,23,42,0.32)] dark:shadow-none hover:border-primary hover:-translate-y-1 hover:shadow-lg transition-all duration-300 group"
              >
                <div className="aspect-video bg-gradient-to-br from-primary/20 to-secondary/20 relative overflow-hidden">
                  {child.imageURL ? (
                    <img src={child.imageURL} alt={shortTitle(child)} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-primary/10 to-secondary/10 p-4">
                      <span className="text-center font-bold text-lg md:text-xl bg-gradient-to-r from-primary to-secondary bg-clip-text text-transparent">
                        {shortTitle(child)}
                      </span>
                    </div>
                  )}
                </div>
                <div className="p-3 border-t border-slate-200 dark:border-border">
                  <h3 className="text-sm md:text-base font-semibold text-center group-hover:text-primary transition-colors">{shortTitle(child)}</h3>
                </div>
              </motion.button>
            ))}
          </div>
        )}

        {showSubCategories && !loading && filtered.length > 0 && (
          <h2 className="text-xl font-bold mb-3">অন্যান্য কোর্স</h2>
        )}

        {!loading && filtered.length > 0 && (
          <div className="mb-5 text-sm text-muted-foreground">
            {filtered.length} course{filtered.length === 1 ? "" : "s"} · Page {page} of {totalPages}
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-5">
            {[...Array(8)].map((_, index) => (
              <div key={index} className="bg-card border border-border rounded-lg p-4 animate-pulse">
                <div className="aspect-video bg-muted rounded-lg mb-4" />
                <div className="h-5 bg-muted rounded mb-2" />
                <div className="h-4 bg-muted rounded w-2/3" />
              </div>
            ))}
          </div>
        ) : pageCourses.length > 0 ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-5">
              {pageCourses.map((course) => (
                <CourseCard key={course.id} course={course} showMinimal={true} />
              ))}
            </div>

            {totalPages > 1 && (
              <div className="mt-8 flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => goToPage(page - 1)}
                  disabled={page <= 1}
                  className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" />
                  Previous
                </button>
                <span className="min-w-24 text-center text-sm font-semibold">Page {page} / {totalPages}</span>
                <button
                  type="button"
                  onClick={() => goToPage(page + 1)}
                  disabled={page >= totalPages}
                  className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Next
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </>
        ) : showSubCategories ? null : (
          <div className="text-center py-12">
            <BookOpen className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
            <h3 className="text-lg font-semibold mb-2">No courses found</h3>
            <p className="text-muted-foreground">{searchQuery ? "Try another search." : "No courses in this category yet."}</p>
          </div>
        )}
      </div>
    </div>
  )
}
