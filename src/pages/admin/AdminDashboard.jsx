"use client"

import { Routes, Route, Link, Navigate, useLocation, useSearchParams } from "react-router-dom"
import { useEffect, useState } from "react"
import {
  Users,
  BookOpen,
  Video,
  BarChart3,
  LayoutDashboard,
  Megaphone,
  Tag,
  CreditCard,
  Settings,
  Grid,
  GraduationCap,
  Menu,
  X,
  FileQuestion,
  Send,
  Bell,
  FolderTree,
  MessageSquare,
  ShieldCheck,
  ShieldAlert,
  DatabaseBackup,
  Gift,
  Layers3,
  Monitor,
  PlayCircle,
  PanelBottom,
  ChevronDown,
  LayoutGrid,
} from "lucide-react"
import { motion, AnimatePresence } from "framer-motion"
import { collection, query, where, onSnapshot } from "firebase/firestore"
import { db } from "../../lib/firebase"
import AdminOverview from "./AdminOverview"
import ReadUsage from "./ReadUsage"
import ManageUsers from "./ManageUsers"
import ManageTrials from "./ManageTrials"
import ManageUdvash from "./ManageUdvash"
import ManageCourses from "./ManageCourses"
import ManageClasses from "./ManageClasses"
import FolderPresets from "./FolderPresets"
import TutorialVideos from "./TutorialVideos"
import FooterSettings from "./FooterSettings"
import ManageClassGroups from "./ManageClassGroups"
import ManageAnnouncements from "./ManageAnnouncements"
import ManageCoupons from "./ManageCoupons"
import ManagePayments from "./ManagePayments"
import WebsiteSettings from "./WebsiteSettings"
import Rankings from "./Rankings"
import ManageCategories from "./ManageCategories"
import ManageTeachers from "./ManageTeachers"
import ManageExams from "./ManageExams"
import ManageExamQuestions from "./ManageExamQuestions"
import ViewExamSubmissions from "./ViewExamSubmissions"
import ViewExamResults from "./ViewExamResults"
import ManageTelegramSubmissions from "./ManageTelegramSubmissions"
import Notifications from "./Notifications"
import ClassComments from "./ClassComments"
import ManageAdministration from "./ManageAdministration"
import ManageSecurityEvents from "./ManageSecurityEvents"
import RestoreContent from "./RestoreContent"
import { useAuth } from "../../contexts/AuthContext"
import {
  ADMIN_PAGE_CATALOG,
  ADMIN_PERMISSION_KEYS,
  getDefaultAdminPath,
  hasAdminPermission,
  isFullAdmin,
} from "../../lib/adminPermissions"

const ICON_BY_PERMISSION = {
  [ADMIN_PERMISSION_KEYS.OVERVIEW]: LayoutDashboard,
  [ADMIN_PERMISSION_KEYS.READ_USAGE]: BarChart3,
  [ADMIN_PERMISSION_KEYS.ADMINISTRATION]: ShieldCheck,
  [ADMIN_PERMISSION_KEYS.SECURITY_EVENTS]: ShieldAlert,
  [ADMIN_PERMISSION_KEYS.NOTIFICATIONS]: Bell,
  [ADMIN_PERMISSION_KEYS.USERS]: Users,
  [ADMIN_PERMISSION_KEYS.CATEGORIES]: Grid,
  [ADMIN_PERMISSION_KEYS.COURSES]: BookOpen,
  [ADMIN_PERMISSION_KEYS.CLASSES]: Video,
  [ADMIN_PERMISSION_KEYS.CLASS_COMMENTS]: MessageSquare,
  [ADMIN_PERMISSION_KEYS.EXAMS]: FileQuestion,
  [ADMIN_PERMISSION_KEYS.EXAM_RESULTS]: BarChart3,
  [ADMIN_PERMISSION_KEYS.EXAM_SUBMISSIONS]: FileQuestion,
  [ADMIN_PERMISSION_KEYS.TEACHERS]: GraduationCap,
  [ADMIN_PERMISSION_KEYS.ANNOUNCEMENTS]: Megaphone,
  [ADMIN_PERMISSION_KEYS.COUPONS]: Tag,
  [ADMIN_PERMISSION_KEYS.PAYMENTS]: CreditCard,
  [ADMIN_PERMISSION_KEYS.TELEGRAM]: Send,
  [ADMIN_PERMISSION_KEYS.SETTINGS]: Settings,
  [ADMIN_PERMISSION_KEYS.RANKINGS]: BarChart3,
}

function AdminRoute({ children, permission, fullOnly = false }) {
  const { userProfile } = useAuth()
  const allowed = fullOnly ? isFullAdmin(userProfile) : hasAdminPermission(userProfile, permission)
  return allowed ? children : <Navigate to={getDefaultAdminPath(userProfile)} replace />
}

function NotificationBadge({ count, pulse = false }) {
  if (!count) return null
  return (
    <span className={`ml-auto bg-red-500 text-white text-[10px] font-bold rounded-full min-w-[18px] h-[18px] flex items-center justify-center px-1 ${pulse ? "animate-pulse" : ""}`}>
      {count > 99 ? "99+" : count}
    </span>
  )
}

export default function AdminDashboard() {
  const location = useLocation()
  const { userProfile } = useAuth()
  const fullAdmin = isFullAdmin(userProfile)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)
  const [problemUnread, setProblemUnread] = useState(0)
  const [notifOpen, setNotifOpen] = useState(false)
  const [searchParams] = useSearchParams()

  const canReadNotifications = hasAdminPermission(userProfile, ADMIN_PERMISSION_KEYS.NOTIFICATIONS)
  const canManageClasses = hasAdminPermission(userProfile, ADMIN_PERMISSION_KEYS.CLASSES)
  const canManageCourses = hasAdminPermission(userProfile, ADMIN_PERMISSION_KEYS.COURSES)
  const canManageSettings = hasAdminPermission(userProfile, ADMIN_PERMISSION_KEYS.SETTINGS)

  useEffect(() => {
    if (!canReadNotifications) {
      setUnreadCount(0)
      setProblemUnread(0)
      return
    }
    const notificationsQuery = query(collection(db, "notifications"), where("isRead", "==", false))
    return onSnapshot(notificationsQuery, (snapshot) => {
      setUnreadCount(snapshot.size)
      setProblemUnread(snapshot.docs.filter((item) => item.data().type === "problem_report").length)
    })
  }, [canReadNotifications])

  const navItems = [
    ...ADMIN_PAGE_CATALOG.map((page) => ({
      ...page,
      name: page.label,
      icon: ICON_BY_PERMISSION[page.id] || LayoutDashboard,
    })),
    ...(canManageClasses ? [{
      id: "__class-groups",
      label: "Class Cards",
      name: "Class Cards",
      path: "/admin/class-groups",
      description: "Create Foundation/Special class cards and place classes inside them.",
      icon: Layers3,
    }] : []),
    ...(canManageClasses ? [{
      id: "__folder-presets",
      label: "Folder Presets",
      name: "Folder Presets",
      path: "/admin/folder-presets",
      description: "Saved folder trees (e.g. Physics → Chapter 1) to add to a course in one click.",
      icon: FolderTree,
    }] : []),
    ...(canManageCourses ? [{
      id: "__tutorial-videos",
      label: "Tutorial Videos",
      name: "Tutorial Videos",
      path: "/admin/tutorial-videos",
      description: "How-to videos shown first in every course's Demo Videos.",
      icon: PlayCircle,
    }] : []),
    ...(canManageSettings ? [{
      id: "__footer",
      label: "Footer",
      name: "Footer",
      path: "/admin/footer",
      description: "Edit the site footer: name, tagline, contact & follow links, copyright.",
      icon: PanelBottom,
    }] : []),
    ...(fullAdmin ? [{
      id: "__udvash",
      label: "Udvash",
      name: "Udvash",
      path: "/admin/udvash",
      description: "Manage Udvash source accounts, structure sync and premium access.",
      icon: BookOpen,
      fullAdminOnly: true,
    }] : []),
    ...(fullAdmin ? [{id: "__jahaji", label: "Jahaji", name: "Jahaji", path: "/jahaji", icon: Monitor, fullAdminOnly: true}] : []),
    ...(fullAdmin ? [{ id: "__trials", label: "Trials", name: "Trials", path: "/admin/trials", description: "Create and manage claim-first trials.", icon: Gift, fullAdminOnly: true }] : []),
    ...(fullAdmin ? [{ id: "__restore-content", label: "Database Restore", name: "Database Restore", path: "/admin/restore", description: "Restore verified missing content without changing Firestore rules.", icon: DatabaseBackup, fullAdminOnly: true }] : []),
  ]

  const visibleNavItems = navItems.filter((item) => {
    if (item.id === "__trials") return fullAdmin
    if (item.id === "__class-groups" || item.id === "__folder-presets") return canManageClasses
    if (item.id === "__tutorial-videos") return canManageCourses
    if (item.id === "__footer") return canManageSettings
    return item.fullAdminOnly ? fullAdmin : hasAdminPermission(userProfile, item.id)
  })
  const currentPage =
    visibleNavItems
      .filter((item) => item.path === "/admin" ? location.pathname === "/admin" : location.pathname.startsWith(item.path))
      .sort((a, b) => b.path.length - a.path.length)[0]?.name || "Admin Panel"

  // Sidebar layout: main items in a fixed order; everything else lives in the "More Tools" group.
  // CQ Submissions, Teachers and Rankings are hidden from the menu (their pages still exist).
  const K = ADMIN_PERMISSION_KEYS
  const MAIN_ORDER = [
    K.OVERVIEW, K.ADMINISTRATION, K.NOTIFICATIONS, K.USERS, K.CATEGORIES, K.COURSES,
    "__folder-presets", K.CLASSES, K.CLASS_COMMENTS, K.EXAMS, K.COUPONS, K.PAYMENTS, K.TELEGRAM,
    K.SETTINGS, "__tutorial-videos", "__footer", "__restore-content",
  ]
  const MORE_ORDER = [K.READ_USAGE, K.SECURITY_EVENTS, K.ANNOUNCEMENTS, "__class-groups", "__udvash", "__jahaji", "__trials", K.EXAM_RESULTS]
  const NAME_OVERRIDES = { [K.USERS]: "All Users", [K.COURSES]: "All Courses", [K.TELEGRAM]: "Telegram Submissions" }
  const pick = (order) =>
    order
      .map((id) => visibleNavItems.find((item) => item.id === id))
      .filter(Boolean)
      .map((item) => (NAME_OVERRIDES[item.id] ? { ...item, name: NAME_OVERRIDES[item.id] } : item))
  const mainNavItems = pick(MAIN_ORDER)
  const moreNavItems = pick(MORE_ORDER)
  const moreActive = moreNavItems.some((item) => location.pathname.startsWith(item.path))
  const [moreOpen, setMoreOpen] = useState(false)
  const showMore = moreOpen || moreActive

  const renderNav = (mobile = false) => (
    <>
      {mainNavItems.slice(0, 1).map((item) => renderNavItem(item, mobile))}
      {moreNavItems.length > 0 && (
        <div className={mobile ? "pt-2" : "pt-1"}>
          <button
            type="button"
            onClick={() => setMoreOpen((value) => !value)}
            className={mobile
              ? "w-full flex items-center gap-3 px-4 py-3 rounded-lg hover:bg-muted font-medium"
              : "w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md hover:bg-muted text-xs font-medium"}
          >
            <LayoutGrid className={mobile ? "w-5 h-5" : "w-4 h-4"} />
            <span>More Tools</span>
            <ChevronDown className={`ml-auto w-4 h-4 transition-transform ${showMore ? "rotate-180" : ""}`} />
          </button>
          {showMore && (
            <div className={`${mobile ? "ml-4 space-y-2 mt-2" : "ml-3 space-y-0.5 mt-0.5"} border-l border-border pl-2`}>
              {moreNavItems.map((item) => renderNavItem(item, mobile))}
            </div>
          )}
        </div>
      )}
      {mainNavItems.slice(1).map((item) => renderNavItem(item, mobile))}
    </>
  )

  const renderNotificationsGroup = (item, mobile) => {
    const onPage = location.pathname.startsWith("/admin/notifications")
    const open = notifOpen || onPage
    const current = searchParams.get("group") || "access"
    const Icon = item.icon
    const accessUnread = Math.max(0, unreadCount - problemUnread)
    const children = [
      { id: "access", label: "Course Sales & Access", count: accessUnread },
      { id: "problems", label: "Problem Box", count: problemUnread },
    ]
    return (
      <div key={item.path}>
        <button
          type="button"
          onClick={() => setNotifOpen((value) => !value)}
          className={mobile
            ? "w-full flex items-center gap-3 px-4 py-3 rounded-lg hover:bg-muted font-medium"
            : `w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md hover:bg-muted text-xs ${onPage ? "font-medium" : "font-normal"}`}
        >
          <Icon className={mobile ? "w-5 h-5 flex-shrink-0" : "w-4 h-4 flex-shrink-0"} />
          <span>{item.name}</span>
          <NotificationBadge count={unreadCount} />
          <ChevronDown className={`${unreadCount ? "" : "ml-auto"} w-4 h-4 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
        {open && (
          <div className={`${mobile ? "ml-4 space-y-2 mt-2" : "ml-3 space-y-0.5 mt-0.5"} border-l border-border pl-2`}>
            {children.map((child) => {
              const active = onPage && current === child.id
              return (
                <Link
                  key={child.id}
                  to={`/admin/notifications?group=${child.id}`}
                  onClick={mobile ? () => setMobileMenuOpen(false) : undefined}
                  className={mobile
                    ? `flex items-center gap-3 px-4 py-3 rounded-lg ${active ? "bg-gradient-to-r from-primary to-accent text-primary-foreground shadow-md" : "hover:bg-muted"}`
                    : `flex items-center gap-2.5 px-2.5 py-2 rounded-md text-xs ${active ? "bg-primary text-primary-foreground shadow-sm font-medium" : "hover:bg-muted font-normal"}`}
                >
                  <span>{child.label}</span>
                  <NotificationBadge count={child.count} />
                </Link>
              )
            })}
          </div>
        )}
      </div>
    )
  }

  const renderNavItem = (item, mobile = false) => {
    if (item.id === ADMIN_PERMISSION_KEYS.NOTIFICATIONS) return renderNotificationsGroup(item, mobile)
    const isActive = item.path === "/admin"
      ? location.pathname === "/admin"
      : location.pathname.startsWith(item.path)
    const Icon = item.icon
    return (
      <Link
        key={item.path}
        to={item.path}
        onClick={mobile ? () => setMobileMenuOpen(false) : undefined}
        className={mobile
          ? `flex items-center gap-3 px-4 py-3 rounded-lg transition-all duration-200 ${isActive ? "bg-gradient-to-r from-primary to-accent text-primary-foreground shadow-md" : "hover:bg-muted text-foreground hover:text-primary"}`
          : `flex items-center gap-2.5 px-2.5 py-2 rounded-md transition-all duration-200 text-xs ${isActive ? "bg-primary text-primary-foreground shadow-sm font-medium" : "hover:bg-muted text-foreground hover:text-primary font-normal"}`}
      >
        <Icon className={mobile ? "w-5 h-5 flex-shrink-0" : "w-4 h-4 flex-shrink-0"} />
        <span className={mobile ? "font-medium" : ""}>{item.name}</span>
        {item.id === ADMIN_PERMISSION_KEYS.NOTIFICATIONS && <NotificationBadge count={unreadCount} />}
      </Link>
    )
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <div className="hidden lg:block border-b border-border bg-card sticky top-0 z-40 shadow-sm">
        <div className="px-4 py-3">
          <h1 className="text-lg font-bold text-foreground">Admin Panel</h1>
          <p className="text-xs text-muted-foreground font-medium">{currentPage}</p>
        </div>
      </div>

      <div className="lg:hidden flex items-center justify-between p-4 bg-card border-b border-border sticky top-0 z-50 shadow-sm">
        <div>
          <h1 className="text-base font-bold text-foreground">Admin Panel</h1>
          <p className="text-xs text-muted-foreground font-medium">{currentPage}</p>
        </div>
        <button onClick={() => setMobileMenuOpen((value) => !value)} className="p-2 hover:bg-muted rounded-lg transition-colors flex-shrink-0">
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      <div className="flex flex-1 overflow-hidden">
        <div className="hidden lg:flex flex-col w-56 bg-card border-r border-border overflow-y-auto">
          <div className="p-3">
            <nav className="space-y-0.5">{renderNav()}</nav>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto pb-20 lg:pb-0">
          <div className="p-3 sm:p-4 lg:p-4">
            <Routes>
              <Route index element={hasAdminPermission(userProfile, ADMIN_PERMISSION_KEYS.OVERVIEW) ? <AdminOverview /> : <Navigate to={getDefaultAdminPath(userProfile)} replace />} />
              <Route path="read-usage" element={<AdminRoute permission={ADMIN_PERMISSION_KEYS.READ_USAGE}><ReadUsage /></AdminRoute>} />
              <Route path="restore" element={<AdminRoute fullOnly><RestoreContent /></AdminRoute>} />
              <Route path="administration" element={<AdminRoute fullOnly><ManageAdministration /></AdminRoute>} />
              <Route path="security-events" element={<AdminRoute permission={ADMIN_PERMISSION_KEYS.SECURITY_EVENTS}><ManageSecurityEvents /></AdminRoute>} />
              <Route path="notifications" element={<AdminRoute permission={ADMIN_PERMISSION_KEYS.NOTIFICATIONS}><Notifications /></AdminRoute>} />
              <Route path="users" element={<AdminRoute permission={ADMIN_PERMISSION_KEYS.USERS}><ManageUsers /></AdminRoute>} />
              <Route path="udvash" element={<AdminRoute fullOnly><ManageUdvash /></AdminRoute>} />
              <Route path="trials" element={<AdminRoute fullOnly><ManageTrials /></AdminRoute>} />
              <Route path="categories" element={<AdminRoute permission={ADMIN_PERMISSION_KEYS.CATEGORIES}><ManageCategories /></AdminRoute>} />
              <Route path="courses" element={<AdminRoute permission={ADMIN_PERMISSION_KEYS.COURSES}><ManageCourses /></AdminRoute>} />
              <Route path="classes" element={<AdminRoute permission={ADMIN_PERMISSION_KEYS.CLASSES}><ManageClasses /></AdminRoute>} />
              <Route path="footer" element={<AdminRoute permission={ADMIN_PERMISSION_KEYS.SETTINGS}><FooterSettings /></AdminRoute>} />
              <Route path="tutorial-videos" element={<AdminRoute permission={ADMIN_PERMISSION_KEYS.COURSES}><TutorialVideos /></AdminRoute>} />
              <Route path="folder-presets" element={<AdminRoute permission={ADMIN_PERMISSION_KEYS.CLASSES}><FolderPresets /></AdminRoute>} />
              <Route path="class-groups" element={<AdminRoute permission={ADMIN_PERMISSION_KEYS.CLASSES}><ManageClassGroups /></AdminRoute>} />
              <Route path="class-comments" element={<AdminRoute permission={ADMIN_PERMISSION_KEYS.CLASS_COMMENTS}><ClassComments /></AdminRoute>} />
              <Route path="exams" element={<AdminRoute permission={ADMIN_PERMISSION_KEYS.EXAMS}><ManageExams /></AdminRoute>} />
              <Route path="exams/:examId/questions" element={<AdminRoute permission={ADMIN_PERMISSION_KEYS.EXAMS}><ManageExamQuestions /></AdminRoute>} />
              <Route path="exam-results" element={<AdminRoute permission={ADMIN_PERMISSION_KEYS.EXAM_RESULTS}><ViewExamResults /></AdminRoute>} />
              <Route path="exam-submissions" element={<AdminRoute permission={ADMIN_PERMISSION_KEYS.EXAM_SUBMISSIONS}><ViewExamSubmissions /></AdminRoute>} />
              <Route path="teachers" element={<AdminRoute permission={ADMIN_PERMISSION_KEYS.TEACHERS}><ManageTeachers /></AdminRoute>} />
              <Route path="announcements" element={<AdminRoute permission={ADMIN_PERMISSION_KEYS.ANNOUNCEMENTS}><ManageAnnouncements /></AdminRoute>} />
              <Route path="coupons" element={<AdminRoute permission={ADMIN_PERMISSION_KEYS.COUPONS}><ManageCoupons /></AdminRoute>} />
              <Route path="payments" element={<AdminRoute permission={ADMIN_PERMISSION_KEYS.PAYMENTS}><ManagePayments /></AdminRoute>} />
              <Route path="telegram" element={<AdminRoute permission={ADMIN_PERMISSION_KEYS.TELEGRAM}><ManageTelegramSubmissions /></AdminRoute>} />
              <Route path="settings" element={<AdminRoute permission={ADMIN_PERMISSION_KEYS.SETTINGS}><WebsiteSettings /></AdminRoute>} />
              <Route path="rankings" element={<AdminRoute permission={ADMIN_PERMISSION_KEYS.RANKINGS}><Rankings /></AdminRoute>} />
              <Route path="*" element={<Navigate to={getDefaultAdminPath(userProfile)} replace />} />
            </Routes>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {mobileMenuOpen && (
          <>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMobileMenuOpen(false)} className="fixed inset-0 bg-black/40 z-40 lg:hidden" />
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 30, stiffness: 300 }}
              className="fixed bottom-0 left-0 right-0 bg-card border-t border-border z-50 rounded-t-2xl max-h-[80vh] overflow-y-auto lg:hidden"
            >
              <div className="flex justify-center pt-2 pb-4"><div className="w-12 h-1 bg-muted rounded-full" /></div>
              <div className="px-4 pb-6">
                <h2 className="text-lg font-bold mb-4">Admin Menu</h2>
                <nav className="space-y-2">{renderNav(true)}</nav>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  )
}
