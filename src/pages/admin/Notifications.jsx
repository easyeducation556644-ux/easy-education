"use client"

import { useState, useEffect } from "react"
import { motion } from "framer-motion"
import { Bell, Check, CheckCheck, Trash2, ExternalLink, DollarSign, GraduationCap, LifeBuoy } from "lucide-react"
import { collection, getDocs, updateDoc, deleteDoc, doc, query, orderBy, limit } from "firebase/firestore"
import { db, auth } from "../../lib/firebase"
import { toast } from "../../hooks/use-toast"
import { useNavigate, useSearchParams } from "react-router-dom"
import { format } from "date-fns"
import ImageLightbox from "../../components/ImageLightbox"

export default function Notifications() {
  const navigate = useNavigate()
  const [notifications, setNotifications] = useState([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState("all") // all, unread, read
  const [openProblem, setOpenProblem] = useState(null)
  const [lightboxIndex, setLightboxIndex] = useState(null)
  const [searchParams, setSearchParams] = useSearchParams()
  const group = ["all", "access", "problems"].includes(searchParams.get("group")) ? searchParams.get("group") : "access" // access (sales / course access), problems (Problem Box)
  const setGroup = (value) => setSearchParams({ group: value }, { replace: true })

  useEffect(() => {
    fetchNotifications()
  }, [])

  const fetchNotifications = async () => {
    try {
      const notificationsQuery = query(
        collection(db, "notifications"),
        orderBy("createdAt", "desc")
      )
      const snapshot = await getDocs(notificationsQuery)
      const data = snapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }))
      setNotifications(data)
    } catch (error) {
      console.error("Error fetching notifications:", error)
      toast({
        variant: "error",
        title: "Error",
        description: "Failed to load notifications",
      })
    } finally {
      setLoading(false)
    }
  }

  // Manual grants: the admin is stored on the notification itself (new) or on the
  // matching "admin_course_grant" notification with the same transaction id (older ones).
  const grantersByTransaction = new Map(
    notifications
      .filter((item) => item.type === "admin_course_grant" && item.transactionId)
      .map((item) => [item.transactionId, { name: item.adminName, email: item.adminEmail }]),
  )

  const grantedByFor = (notification) => {
    if (notification.grantedBy?.uid || notification.grantedBy?.name || notification.grantedBy?.email) return notification.grantedBy
    if (notification.type === "admin_course_grant" || notification.adminName || notification.adminEmail) {
      if (notification.adminName || notification.adminEmail) return { name: notification.adminName, email: notification.adminEmail }
    }
    if (String(notification.transactionId || "").startsWith("MANUAL_")) {
      return grantersByTransaction.get(notification.transactionId) || { name: "Admin (manual grant)", email: "" }
    }
    return null
  }

  const setSolved = async (notificationId, solved) => {
    try {
      const token = await auth.currentUser?.getIdToken()
      const response = await fetch("/api/version?resource=problem-box", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: "set-solved", notificationId, solved }),
      })
      if (!response.ok) throw new Error("request failed")
      const patch = (n) => (n.id === notificationId ? { ...n, solved, isRead: true } : n)
      setNotifications((prev) => prev.map(patch))
      setOpenProblem((current) => (current ? patch(current) : current))
    } catch (error) {
      console.error("Error updating problem status:", error)
      toast({ variant: "error", title: "Error", description: "Could not update the status." })
    }
  }

  const markAsRead = async (notificationId) => {
    try {
      await updateDoc(doc(db, "notifications", notificationId), {
        isRead: true,
      })
      setNotifications((prev) =>
        prev.map((n) => (n.id === notificationId ? { ...n, isRead: true } : n))
      )
    } catch (error) {
      console.error("Error marking notification as read:", error)
    }
  }

  const markAllAsRead = async () => {
    try {
      const unreadNotifications = notifications.filter((n) => !n.isRead)
      for (const notification of unreadNotifications) {
        await updateDoc(doc(db, "notifications", notification.id), {
          isRead: true,
        })
      }
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })))
      toast({
        title: "Success",
        description: "All notifications marked as read",
      })
    } catch (error) {
      console.error("Error marking all as read:", error)
      toast({
        variant: "error",
        title: "Error",
        description: "Failed to mark all as read",
      })
    }
  }

  const deleteNotification = async (notificationId) => {
    try {
      const target = notifications.find((n) => n.id === notificationId)
      if (target?.type === "problem_report" && !target.reportId) {
        // Older report: copy it to the student's own list first so deleting this notification keeps it.
        await setSolved(notificationId, target.solved === true)
      }
      await deleteDoc(doc(db, "notifications", notificationId))
      setNotifications((prev) => prev.filter((n) => n.id !== notificationId))
      toast({
        title: "Success",
        description: "Notification deleted",
      })
    } catch (error) {
      console.error("Error deleting notification:", error)
      toast({
        variant: "error",
        title: "Error",
        description: "Failed to delete notification",
      })
    }
  }

  const handleNotificationClick = (notification) => {
    if (!notification.isRead) {
      markAsRead(notification.id)
    }
    if (notification.link) {
      navigate(notification.link)
    }
  }

  const isProblem = (n) => n.type === "problem_report"
  const inGroup = (n) => group === "all" || (group === "problems" ? isProblem(n) : !isProblem(n))
  const groupUnread = (test) => notifications.filter((n) => !n.isRead && test(n)).length
  const accessUnread = groupUnread((n) => !isProblem(n))
  const problemUnread = groupUnread(isProblem)

  const filteredNotifications = notifications.filter((n) => {
    if (!inGroup(n)) return false
    if (filter === "unread") return !n.isRead
    if (filter === "read") return n.isRead
    return true
  })

  const unreadCount = notifications.filter((n) => !n.isRead).length

  return (
    <div>
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="mb-8">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold mb-2">Notifications</h1>
            <p className="text-muted-foreground">
              {unreadCount > 0 ? `${unreadCount} unread notification${unreadCount !== 1 ? "s" : ""}` : "All caught up!"}
            </p>
          </div>
          {unreadCount > 0 && (
            <button
              onClick={markAllAsRead}
              className="flex items-center gap-2 px-4 py-2 bg-primary/10 hover:bg-primary/20 text-primary rounded-lg transition-colors"
            >
              <CheckCheck className="w-4 h-4" />
              Mark all as read
            </button>
          )}
        </div>
      </motion.div>

      {/* Notification groups: course sales / access, and Problem Box. The unread total above covers both. */}
      <div className="flex flex-wrap gap-2 mb-4">
        {[
          { id: "all", label: "All", count: unreadCount },
          { id: "access", label: "Course sales & access", count: accessUnread },
          { id: "problems", label: "Problem Box", count: problemUnread },
        ].map((item) => (
          <button
            key={item.id}
            onClick={() => setGroup(item.id)}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg border transition-colors ${
              group === item.id ? "border-primary bg-primary/10 text-primary" : "border-border bg-card hover:bg-muted"
            }`}
          >
            {item.label}
            {item.count > 0 && <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">{item.count}</span>}
          </button>
        ))}
      </div>

      {/* Filter Tabs */}
      <div className="flex gap-2 mb-6">
        <button
          onClick={() => setFilter("all")}
          className={`px-4 py-2 rounded-lg transition-colors ${
            filter === "all"
              ? "bg-primary text-primary-foreground"
              : "bg-card border border-border hover:bg-muted"
          }`}
        >
          All ({notifications.length})
        </button>
        <button
          onClick={() => setFilter("unread")}
          className={`px-4 py-2 rounded-lg transition-colors ${
            filter === "unread"
              ? "bg-primary text-primary-foreground"
              : "bg-card border border-border hover:bg-muted"
          }`}
        >
          Unread ({unreadCount})
        </button>
        <button
          onClick={() => setFilter("read")}
          className={`px-4 py-2 rounded-lg transition-colors ${
            filter === "read"
              ? "bg-primary text-primary-foreground"
              : "bg-card border border-border hover:bg-muted"
          }`}
        >
          Read ({notifications.length - unreadCount})
        </button>
      </div>

      {/* Notifications List */}
      {loading ? (
        <div className="space-y-4">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="bg-card border border-border rounded-lg p-4 animate-pulse">
              <div className="h-5 bg-muted rounded mb-2 w-3/4"></div>
              <div className="h-4 bg-muted rounded w-full"></div>
            </div>
          ))}
        </div>
      ) : filteredNotifications.length === 0 ? (
        <div className="text-center py-12">
          <Bell className="w-16 h-16 mx-auto mb-4 text-muted-foreground/30" />
          <h3 className="text-lg font-semibold mb-2">No notifications</h3>
          <p className="text-muted-foreground">
            {filter === "all"
              ? "You don't have any notifications yet"
              : filter === "unread"
                ? "You don't have any unread notifications"
                : "You don't have any read notifications"}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredNotifications.map((notification) => (
            <motion.div
              key={notification.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className={`bg-card border rounded-lg overflow-hidden transition-all ${
                notification.isRead
                  ? "border-border"
                  : "border-primary/30 bg-primary/5"
              }`}
            >
              <div className="p-4">
                <div className="flex items-start gap-4">
                  <div
                    className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 ${
                      notification.isFree
                        ? "bg-green-500/10 text-green-500"
                        : "bg-primary/10 text-primary"
                    }`}
                  >
                    {isProblem(notification) ? (
                      <LifeBuoy className="w-5 h-5" />
                    ) : notification.isFree ? (
                      <GraduationCap className="w-5 h-5" />
                    ) : (
                      <DollarSign className="w-5 h-5" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2 mb-1">
                      <h3 className="font-semibold text-base">{notification.title}</h3>
                      {!notification.isRead && (
                        <div className="w-2 h-2 bg-primary rounded-full flex-shrink-0 mt-2" />
                      )}
                    </div>
                    
                    {isProblem(notification) ? (
                      <button
                        type="button"
                        onClick={() => { setOpenProblem(notification); if (!notification.isRead) markAsRead(notification.id) }}
                        className="mb-3 block w-full rounded-lg text-left hover:bg-muted/40"
                      >
                        <p className="text-sm line-clamp-2 break-words">{notification.details || notification.message}</p>
                        <p className="mt-1 text-xs text-primary">
                          {Array.isArray(notification.images) && notification.images.length > 0 ? `${notification.images.length}টা ছবি · ` : ""}পুরোটা দেখতে ক্লিক করো
                        </p>
                      </button>
                    ) : (
                      <p className="text-sm text-muted-foreground mb-3">
                        {notification.message}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground mb-3">
                      <span>👤 {notification.userName}</span>
                      <span>•</span>
                      <span>📧 {notification.userEmail}</span>
                      {notification.createdAt && (
                        <>
                          <span>•</span>
                          <span>
                            {format(notification.createdAt.toDate(), "MMM d, yyyy 'at' h:mm a")}
                          </span>
                        </>
                      )}
                    </div>

                    {(() => {
                      const granter = grantedByFor(notification)
                      if (notification.rejectedBy && !granter) {
                        return <div className="p-2 rounded-lg mb-3 text-xs bg-red-500/10 text-red-600"><p className="font-semibold">❌ Payment rejected by: {notification.rejectedBy}</p></div>
                      }
                      if (granter) {
                        return (
                          <div className="p-2 rounded-lg mb-3 text-xs bg-green-500/10 text-green-600">
                            <p className="font-semibold">👨‍💼 Access given by: {granter.name || "Admin"}{granter.email ? ` (${granter.email})` : ""}</p>
                          </div>
                        )
                      }
                      if (notification.approvedBy) {
                        return <div className="p-2 rounded-lg mb-3 text-xs bg-green-500/10 text-green-600"><p className="font-semibold">✅ Payment approved by: {notification.approvedBy}</p></div>
                      }
                      return null
                    })()}

                    <div className="flex flex-wrap gap-2">
                      {notification.link && (
                        <button
                          onClick={() => handleNotificationClick(notification)}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-primary/10 hover:bg-primary/20 text-primary rounded-lg transition-colors text-sm"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          View Details
                        </button>
                      )}
                      
                      {isProblem(notification) && (
                        <button
                          onClick={() => setSolved(notification.id, !notification.solved)}
                          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors text-sm ${notification.solved ? "bg-green-500/15 text-green-500 hover:bg-green-500/25" : "bg-primary text-primary-foreground hover:bg-primary/90"}`}
                        >
                          <Check className="w-3.5 h-3.5" />
                          {notification.solved ? "Solved ✓ (Undo)" : "Solved"}
                        </button>
                      )}

                      {!notification.isRead && (
                        <button
                          onClick={() => markAsRead(notification.id)}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-muted hover:bg-muted/80 rounded-lg transition-colors text-sm"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Mark as read
                        </button>
                      )}
                      
                      <button
                        onClick={() => deleteNotification(notification.id)}
                        className="flex items-center gap-1.5 px-3 py-1.5 bg-red-500/10 hover:bg-red-500/20 text-red-500 rounded-lg transition-colors text-sm"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {openProblem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setOpenProblem(null)}>
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-border bg-card p-5" onClick={(event) => event.stopPropagation()}>
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">{openProblem.courseName || openProblem.title}</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  👤 {openProblem.userName} • 📧 {openProblem.userEmail}
                  {openProblem.createdAt?.toDate && ` • ${format(openProblem.createdAt.toDate(), "MMM d, yyyy 'at' h:mm a")}`}
                </p>
                {openProblem.reporterId && <p className="mt-0.5 text-[11px] text-muted-foreground">ID: {openProblem.reporterId}</p>}
              </div>
              <button type="button" onClick={() => setOpenProblem(null)} className="rounded-lg p-2 hover:bg-muted" aria-label="Close">✕</button>
            </div>
            <p className="whitespace-pre-wrap break-words text-sm">{openProblem.details || openProblem.message}</p>
            <button
              type="button"
              onClick={() => setSolved(openProblem.id, !openProblem.solved)}
              className={`mt-4 flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm ${openProblem.solved ? "bg-green-500/15 text-green-500" : "bg-primary text-primary-foreground"}`}
            >
              <Check className="w-4 h-4" />
              {openProblem.solved ? "Solved ✓ (Undo)" : "Mark as Solved"}
            </button>
            {Array.isArray(openProblem.images) && openProblem.images.length > 0 && (
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {openProblem.images.map((url, index) => (
                  <button key={url} type="button" onClick={() => setLightboxIndex(index)} className="aspect-video overflow-hidden rounded-lg border border-border">
                    <img src={url} alt={`Problem screenshot ${index + 1}`} className="h-full w-full object-cover" loading="lazy" />
                  </button>
                ))}
              </div>
            )}
          </div>
          <ImageLightbox images={openProblem.images || []} index={lightboxIndex} onIndexChange={setLightboxIndex} onClose={() => setLightboxIndex(null)} />
        </div>
      )}
    </div>
  )
}
