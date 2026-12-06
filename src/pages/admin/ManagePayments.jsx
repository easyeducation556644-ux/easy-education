"use client"
import { toast } from "../../hooks/use-toast"

import { useState, useEffect, useMemo } from "react"
import { motion } from "framer-motion"
import { CreditCard, Check, X, Clock, Download, Trash2, Search, Calendar, ChevronLeft, ChevronRight, FileText } from "lucide-react"
import { collection, getDocs, updateDoc, doc, setDoc, serverTimestamp, query, orderBy, deleteDoc, where, addDoc } from "firebase/firestore"
import { db } from "../../lib/firebase"
import { sendPaymentConfirmationEmail } from "../../lib/email"
import ConfirmDialog from "../../components/ConfirmDialog"
import { useAuth } from "../../contexts/AuthContext"
import { allocateOrderId } from "../../lib/orderId"
import { openInvoice } from "../../lib/invoice"

const PAYMENTS_PER_PAGE = 10

export default function ManagePayments() {
  const { userProfile } = useAuth()
  const [payments, setPayments] = useState([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState("all")
  const [searchQuery, setSearchQuery] = useState("")
  const [confirmDialog, setConfirmDialog] = useState({ isOpen: false, title: "", message: "", onConfirm: () => {} })
  const [exportStartDate, setExportStartDate] = useState("")
  const [exportEndDate, setExportEndDate] = useState("")
  const [currentPage, setCurrentPage] = useState(1)
  const [view, setView] = useState("sales") // sales (every order) | requests (manual approve / reject)

  useEffect(() => {
    fetchPayments()
  }, [])

  const fetchPayments = async () => {
    try {
      const q = query(collection(db, "payments"), orderBy("submittedAt", "desc"))
      const snapshot = await getDocs(q)
      const data = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }))
      setPayments(data)
    } catch (error) {
      console.error("Error fetching payments:", error)
    } finally {
      setLoading(false)
    }
  }

  const handleApprove = async (payment) => {
    setConfirmDialog({
      isOpen: true,
      title: "Approve Payment",
      message: "Approve this payment and grant course access?",
      variant: "default",
      onConfirm: async () => {
        try {
          const orderFields = payment.orderId ? {} : await allocateOrderId().catch(() => ({}))
          await updateDoc(doc(db, "payments", payment.id), {
            ...orderFields,
            status: "approved",
            approvedAt: serverTimestamp(),
            approvedBy: userProfile?.name || userProfile?.email || "Admin",
            approvedById: userProfile?.uid || null,
          })

          for (const course of payment.courses) {
            await setDoc(doc(db, "userCourses", `${payment.userId}_${course.id}`), {
              userId: payment.userId,
              courseId: course.id,
              enrolledAt: serverTimestamp(),
              progress: 0,
            })
          }

          try {
            await sendPaymentConfirmationEmail(payment.userEmail, payment.userName, {
              courses: payment.courses,
              subtotal: payment.subtotal,
              discount: payment.discount || 0,
              finalAmount: payment.finalAmount,
              transactionId: payment.transactionId
            })
          } catch (error) {
            console.error('Email notification failed:', error)
          }

          try {
            const existingApprovalQuery = query(
              collection(db, "notifications"),
              where("transactionId", "==", payment.transactionId),
              where("type", "==", "payment_approved")
            )
            const approvalSnapshot = await getDocs(existingApprovalQuery)
            
            if (approvalSnapshot.empty) {
              await addDoc(collection(db, "notifications"), {
                type: "payment_approved",
                title: "Payment Approved ✅",
                message: `Your payment of ৳${payment.finalAmount} for ${payment.courses?.length} course(s) has been approved! You now have access to your courses.`,
                userId: payment.userId,
                userName: payment.userName,
                userEmail: payment.userEmail,
                mobileNumber: payment.mobileNumber || '',
                amount: payment.finalAmount,
                transactionId: payment.transactionId,
                approvedBy: userProfile?.name || userProfile?.email || "Admin",
                approvedById: userProfile?.uid || null,
                isFree: false,
                isRead: false,
                createdAt: serverTimestamp(),
                link: "/courses"
              })
            }
          } catch (error) {
            console.error('Failed to create learner approval notification:', error)
          }

          toast({
            title: "Success",
            description: "Payment approved and course access granted!",
          })
          fetchPayments()
        } catch (error) {
          console.error("Error approving payment:", error)
          toast({
            variant: "error",
            title: "Error",
            description: "Failed to approve payment. Check console for details.",
          })
        }
      }
    })
  }

  const handleReject = async (paymentId) => {
    setConfirmDialog({
      isOpen: true,
      title: "Reject Payment",
      message: "Are you sure you want to reject this payment? This action cannot be undone.",
      variant: "destructive",
      onConfirm: async () => {
        try {
          const paymentDoc = payments.find(p => p.id === paymentId)
          
          await updateDoc(doc(db, "payments", paymentId), {
            status: "rejected",
            rejectedAt: serverTimestamp(),
            rejectionReason: "Payment verification failed",
            rejectedBy: userProfile?.name || userProfile?.email || "Admin",
            rejectedById: userProfile?.uid || null,
          })

          try {
            const existingRejectionQuery = query(
              collection(db, "notifications"),
              where("transactionId", "==", paymentDoc.transactionId),
              where("type", "==", "payment_rejected")
            )
            const rejectionSnapshot = await getDocs(existingRejectionQuery)
            
            if (rejectionSnapshot.empty) {
              await addDoc(collection(db, "notifications"), {
                type: "payment_rejected",
                title: "Payment Rejected ❌",
                message: `Your payment of ৳${paymentDoc.finalAmount} has been rejected. Please contact support for more information.`,
                userId: paymentDoc.userId,
                userName: paymentDoc.userName,
                userEmail: paymentDoc.userEmail,
                mobileNumber: paymentDoc.mobileNumber || '',
                amount: paymentDoc.finalAmount,
                transactionId: paymentDoc.transactionId,
                rejectedBy: userProfile?.name || userProfile?.email || "Admin",
                rejectedById: userProfile?.uid || null,
                isFree: false,
                isRead: false,
                createdAt: serverTimestamp(),
                link: "/payment-history"
              })
            }
          } catch (error) {
            console.error('Failed to create learner rejection notification:', error)
          }

          toast({
            title: "Success",
            description: "Payment rejected successfully!",
          })
          fetchPayments()
        } catch (error) {
          console.error("Error rejecting payment:", error)
          toast({
            variant: "error",
            title: "Error",
            description: "Failed to reject payment",
          })
        }
      }
    })
  }

  const handleDelete = async (paymentId) => {
    setConfirmDialog({
      isOpen: true,
      title: "Delete Payment",
      message: "Are you sure you want to permanently delete this rejected payment? This action cannot be undone.",
      variant: "destructive",
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, "payments", paymentId))

          toast({
            title: "Success",
            description: "Payment deleted successfully!",
          })
          fetchPayments()
        } catch (error) {
          console.error("Error deleting payment:", error)
          toast({
            variant: "error",
            title: "Error",
            description: "Failed to delete payment",
          })
        }
      }
    })
  }

  const exportToCSV = () => {
    let approvedPayments = payments.filter(p => p.status === "approved")

    if (exportStartDate) {
      const startDate = new Date(exportStartDate)
      startDate.setHours(0, 0, 0, 0)
      approvedPayments = approvedPayments.filter(p => {
        const approvedAt = p.approvedAt?.toDate?.()
        return approvedAt && approvedAt >= startDate
      })
    }

    if (exportEndDate) {
      const endDate = new Date(exportEndDate)
      endDate.setHours(23, 59, 59, 999)
      approvedPayments = approvedPayments.filter(p => {
        const approvedAt = p.approvedAt?.toDate?.()
        return approvedAt && approvedAt <= endDate
      })
    }

    if (approvedPayments.length === 0) {
      toast({
        variant: "error",
        title: "No Data",
        description: "No completed payments to export for the selected date range",
      })
      return
    }

    const headers = ["Name", "Email", "Phone Number", "Transaction ID", "Amount", "Courses", "Approved At"]
    const rows = approvedPayments.map(payment => [
      payment.userName,
      payment.userEmail,
      payment.mobileNumber || '',
      payment.transactionId,
      payment.finalAmount,
      payment.courses?.map(c => c.title).join("; ") || "",
      payment.approvedAt?.toDate?.()?.toLocaleString() || ""
    ])

    const csvContent = [
      headers.join(","),
      ...rows.map(row => row.map(cell => `"${cell}"`).join(","))
    ].join("\n")

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" })
    const link = document.createElement("a")
    const url = URL.createObjectURL(blob)
    
    link.setAttribute("href", url)
    link.setAttribute("download", `completed_payments_${new Date().toISOString().split('T')[0]}.csv`)
    link.style.visibility = "hidden"
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)

    toast({
      title: "Success",
      description: `Exported ${approvedPayments.length} completed payments`,
    })
  }

  const filteredPayments = payments.filter((payment) => {
    const matchesFilter = filter === "all" || payment.status === filter
    
    if (!searchQuery.trim()) return matchesFilter
    
    const query = searchQuery.toLowerCase()
    const matchesSearch = 
      (payment.userName || "").toLowerCase().includes(query) ||
      (payment.userEmail || "").toLowerCase().includes(query) ||
      (payment.mobileNumber || "").toLowerCase().includes(query) ||
      (payment.transactionId || "").toLowerCase().includes(query) ||
      payment.courses?.some(course => 
        (course.title || "").toLowerCase().includes(query)
      )
    
    return matchesFilter && matchesSearch
  })
  const totalPages = Math.max(1, Math.ceil(filteredPayments.length / PAYMENTS_PER_PAGE))
  const paginatedPayments = filteredPayments.slice(
    (currentPage - 1) * PAYMENTS_PER_PAGE,
    currentPage * PAYMENTS_PER_PAGE,
  )

  useEffect(() => {
    setCurrentPage(1)
  }, [filter, searchQuery])

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages)
    }
  }, [currentPage, totalPages])

  const getStatusBadge = (status) => {
    const styles = {
      pending: "bg-yellow-500/10 text-yellow-600 border-yellow-500/20",
      approved: "bg-green-500/10 text-green-600 border-green-500/20",
      rejected: "bg-red-500/10 text-red-600 border-red-500/20",
    }
    const icons = {
      pending: Clock,
      approved: Check,
      rejected: X,
    }
    const Icon = icons[status] || Clock

    return (
      <span
        className={`px-3 py-1 rounded-full text-sm font-medium border ${styles[status] || styles.pending} flex items-center gap-1 w-fit`}
      >
        <Icon className="w-4 h-4" />
        {status.charAt(0).toUpperCase() + status.slice(1)}
      </span>
    )
  }

  const sales = useMemo(() => buildSales(payments), [payments])
  const [salesPage, setSalesPage] = useState(1)
  const [salesSearch, setSalesSearch] = useState("")
  const filteredSales = useMemo(() => {
    const term = salesSearch.trim().toLowerCase()
    return sales.filter((sale) => {
      if (exportStartDate && sale.date < new Date(`${exportStartDate}T00:00:00`)) return false
      if (exportEndDate && sale.date > new Date(`${exportEndDate}T23:59:59`)) return false
      if (!term) return true
      return [sale.orderId, sale.name, sale.email, sale.courseName, sale.accessLabel, sale.accessEmail]
        .some((field) => String(field || "").toLowerCase().includes(term))
    })
  }, [sales, salesSearch, exportStartDate, exportEndDate])
  const salesTotalPages = Math.max(1, Math.ceil(filteredSales.length / SALES_PER_PAGE))
  const pagedSales = filteredSales.slice((salesPage - 1) * SALES_PER_PAGE, salesPage * SALES_PER_PAGE)
  const salesRevenue = filteredSales.reduce((sum, sale) => sum + sale.amount, 0)
  useEffect(() => { setSalesPage(1) }, [salesSearch, exportStartDate, exportEndDate])

  const exportSalesCSV = () => {
    if (filteredSales.length === 0) {
      toast({ variant: "error", title: "No Data", description: "No sales to export for this filter" })
      return
    }
    const headers = ["SL", "Order ID", "Name", "Email", "Course Name", "Amount", "Coupon", "Access Type", "Access Time and Date"]
    const rows = filteredSales.map((sale) => [sale.serial, sale.orderId || "", sale.name, sale.email, sale.courses.join("; "), sale.amount, sale.couponCode ? `${sale.couponCode}${sale.couponPercent ? ` (${sale.couponPercent}% off)` : ""}` : "N/A", `${sale.accessLabel}${sale.accessEmail ? ` (${sale.accessEmail})` : ""}`, sale.dateText])
    const csv = [headers.join(","), ...rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))].join("\n")
    const link = document.createElement("a")
    link.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8;" }))
    link.download = `sales_${new Date().toISOString().split("T")[0]}.csv`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="animate-spin w-12 h-12 border-4 border-primary border-t-transparent rounded-full"></div>
      </div>
    )
  }

  const pendingCount = payments.filter((p) => p.status === "pending").length

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl sm:text-3xl font-bold flex items-center gap-2">
          <CreditCard className="w-6 h-6 sm:w-8 sm:h-8 text-primary" />
          Payments
        </h1>
        <div className="flex gap-2">
          <button onClick={() => setView("sales")} className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${view === "sales" ? "bg-primary text-primary-foreground" : "bg-muted hover:bg-muted/80"}`}>Sales</button>
          <button onClick={() => setView("requests")} className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${view === "requests" ? "bg-primary text-primary-foreground" : "bg-muted hover:bg-muted/80"}`}>
            Pending / Rejected{pendingCount > 0 && <span className="ml-2 rounded-full bg-yellow-500 px-2 py-0.5 text-xs text-black">{pendingCount}</span>}
          </button>
        </div>
      </div>

      {view === "sales" ? (
        <SalesView
          sales={pagedSales}
          total={filteredSales.length}
          revenue={salesRevenue}
          search={salesSearch}
          onSearch={setSalesSearch}
          start={exportStartDate}
          end={exportEndDate}
          onStart={setExportStartDate}
          onEnd={setExportEndDate}
          page={salesPage}
          totalPages={salesTotalPages}
          onPage={setSalesPage}
          onExport={exportSalesCSV}
        />
      ) : (
      <>
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          <div className="flex flex-wrap gap-2">
            {["all", "pending", "approved", "rejected"].map((status) => (
              <button
                key={status}
                onClick={() => setFilter(status)}
                className={`px-3 sm:px-4 py-2 rounded-lg transition-colors capitalize text-xs sm:text-sm font-medium ${
                  filter === status ? "bg-primary text-primary-foreground" : "bg-muted hover:bg-muted/80"
                }`}
              >
                {status} ({payments.filter((p) => status === "all" || p.status === status).length})
              </button>
            ))}
          </div>
          <button
            onClick={exportToCSV}
            className="px-3 sm:px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg transition-colors text-xs sm:text-sm font-medium flex items-center justify-center gap-2"
          >
            <Download className="w-4 h-4" />
            Export Completed
          </button>
        </div>
      </div>

      <div className="mb-4 sm:mb-6 p-3 sm:p-4 bg-card border border-border rounded-xl">
        <div className="flex items-center gap-2 mb-3">
          <Calendar className="w-4 h-4 text-muted-foreground" />
          <span className="text-sm font-medium">Export Date Range</span>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 sm:gap-4 items-start sm:items-center">
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <label className="text-xs sm:text-sm text-muted-foreground whitespace-nowrap">From:</label>
            <input
              type="date"
              value={exportStartDate}
              onChange={(e) => setExportStartDate(e.target.value)}
              className="w-full sm:w-auto px-3 py-2 bg-background border border-border rounded-lg text-xs sm:text-sm focus:ring-2 focus:ring-primary focus:border-transparent"
            />
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <label className="text-xs sm:text-sm text-muted-foreground whitespace-nowrap">To:</label>
            <input
              type="date"
              value={exportEndDate}
              onChange={(e) => setExportEndDate(e.target.value)}
              className="w-full sm:w-auto px-3 py-2 bg-background border border-border rounded-lg text-xs sm:text-sm focus:ring-2 focus:ring-primary focus:border-transparent"
            />
          </div>
          {(exportStartDate || exportEndDate) && (
            <button
              onClick={() => { setExportStartDate(""); setExportEndDate(""); }}
              className="px-3 py-2 text-xs sm:text-sm text-muted-foreground hover:text-foreground border border-border rounded-lg transition-colors"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      <div className="mb-4 sm:mb-6">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="কোর্সের নাম, ইউজারের নাম, ফোন নম্বর, ট্রানজেকশন আইডি দিয়ে সার্চ করুন..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2 sm:py-3 bg-card border border-border rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent text-sm sm:text-base"
          />
        </div>
        {searchQuery && (
          <p className="mt-2 text-xs sm:text-sm text-muted-foreground">
            {filteredPayments.length} টি রেজাল্ট পাওয়া গেছে
          </p>
        )}
      </div>

      <div className="space-y-4">
        {paginatedPayments.map((payment) => (
          <motion.div
            key={payment.id}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-card border border-border rounded-xl p-4 sm:p-6"
          >
            <div className="flex flex-col gap-4">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div className="flex-1 min-w-0">
                  <h3 className="font-semibold text-base sm:text-lg mb-1 truncate">{payment.userName}</h3>
                  <p className="text-xs sm:text-sm text-muted-foreground truncate">{payment.userEmail}</p>
                </div>
                {getStatusBadge(payment.status)}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                <div>
                  <p className="text-xs sm:text-sm text-muted-foreground mb-1">Phone Number</p>
                  <p className="font-medium text-sm sm:text-base break-all">{payment.mobileNumber || 'N/A'}</p>
                </div>
                <div>
                  <p className="text-xs sm:text-sm text-muted-foreground mb-1">Transaction ID</p>
                  <p className="font-medium font-mono text-xs sm:text-sm break-all">{payment.transactionId}</p>
                </div>
                <div>
                  <p className="text-xs sm:text-sm text-muted-foreground mb-1">Submitted At</p>
                  <p className="font-medium text-xs sm:text-sm">
                    {payment.submittedAt?.toDate?.()?.toLocaleString() || "Recently"}
                  </p>
                </div>
                <div>
                  <p className="text-xs sm:text-sm text-muted-foreground mb-1">Amount</p>
                  <p className="font-bold text-primary text-base sm:text-lg">৳{payment.finalAmount}</p>
                  {payment.couponCode && (
                    <p className="text-xs text-green-600">
                      Coupon: {payment.couponCode} (-{payment.discountPercent}%)
                    </p>
                  )}
                </div>
              </div>

              <div>
                <p className="text-xs sm:text-sm text-muted-foreground mb-2">
                  Courses ({payment.courses?.length || 0})
                </p>
                <div className="space-y-1 max-h-32 overflow-y-auto">
                  {payment.courses?.map((course, index) => (
                    <div key={index} className="text-xs sm:text-sm flex justify-between gap-2">
                      <span className="truncate">{course.title}</span>
                      <span className="text-muted-foreground flex-shrink-0">৳{course.price}</span>
                    </div>
                  ))}
                </div>
              </div>

              {payment.status === "approved" && payment.approvedBy && (
                <div className="p-3 bg-green-500/10 border border-green-500/20 rounded-lg">
                  <p className="text-xs sm:text-sm text-green-600">
                    <strong>Approved by:</strong> {payment.approvedBy}
                  </p>
                  {payment.approvedAt && (
                    <p className="text-xs text-green-600/70 mt-1">
                      {payment.approvedAt?.toDate?.()?.toLocaleString()}
                    </p>
                  )}
                </div>
              )}

              {payment.status === "rejected" && payment.rejectedBy && (
                <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-lg">
                  <p className="text-xs sm:text-sm text-red-600">
                    <strong>Rejected by:</strong> {payment.rejectedBy}
                  </p>
                  {payment.rejectedAt && (
                    <p className="text-xs text-red-600/70 mt-1">
                      {payment.rejectedAt?.toDate?.()?.toLocaleString()}
                    </p>
                  )}
                </div>
              )}

              {payment.rejectionReason && (
                <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-lg">
                  <p className="text-xs sm:text-sm text-red-600">
                    <strong>Rejection Reason:</strong> {payment.rejectionReason}
                  </p>
                </div>
              )}

              {payment.status === "pending" && (
                <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-border">
                  <button
                    onClick={() => handleApprove(payment)}
                    className="flex-1 px-3 sm:px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg transition-colors flex items-center justify-center gap-2 text-xs sm:text-sm font-medium"
                  >
                    <Check className="w-4 h-4" />
                    Approve
                  </button>
                  <button
                    onClick={() => handleReject(payment.id)}
                    className="flex-1 px-3 sm:px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg transition-colors flex items-center justify-center gap-2 text-xs sm:text-sm font-medium"
                  >
                    <X className="w-4 h-4" />
                    Reject
                  </button>
                </div>
              )}

              {payment.status === "rejected" && (
                <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-border">
                  <button
                    onClick={() => handleDelete(payment.id)}
                    className="flex-1 px-3 sm:px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg transition-colors flex items-center justify-center gap-2 text-xs sm:text-sm font-medium"
                  >
                    <Trash2 className="w-4 h-4" />
                    Delete
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        ))}
      </div>

      {filteredPayments.length > 0 && (
        <div className="mt-6 flex flex-col items-center justify-between gap-3 rounded-xl border border-border bg-card p-3 sm:flex-row">
          <p className="text-xs text-muted-foreground sm:text-sm">
            Showing {(currentPage - 1) * PAYMENTS_PER_PAGE + 1}–
            {Math.min(currentPage * PAYMENTS_PER_PAGE, filteredPayments.length)} of {filteredPayments.length}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
              disabled={currentPage === 1}
              className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs font-medium transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
            >
              <ChevronLeft className="h-4 w-4" />
              Previous
            </button>
            <span className="min-w-20 text-center text-xs font-medium sm:text-sm">
              Page {currentPage} of {totalPages}
            </span>
            <button
              type="button"
              onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
              disabled={currentPage === totalPages}
              className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs font-medium transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {filteredPayments.length === 0 && (
        <div className="text-center py-12">
          <CreditCard className="w-12 h-12 sm:w-16 sm:h-16 text-muted-foreground mx-auto mb-4" />
          <p className="text-sm sm:text-base text-muted-foreground">No {filter !== "all" && filter} payments found</p>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmDialog.isOpen}
        onClose={() => setConfirmDialog({ ...confirmDialog, isOpen: false })}
        onConfirm={confirmDialog.onConfirm}
        title={confirmDialog.title}
        message={confirmDialog.message}
        variant={confirmDialog.variant}
      />
      </>
      )}
    </div>
  )
}

const SALES_PER_PAGE = 20

function buildSales(payments) {
  const approved = payments
    .filter((payment) => payment.status === "approved")
    .map((payment) => {
      const date = payment.approvedAt?.toDate?.() || payment.submittedAt?.toDate?.() || new Date(0)
      const courses = (payment.courses || []).map((course) => course.title).filter(Boolean)
      const amount = Number(payment.finalAmount) || 0
      const grantedBy = payment.grantedBy
      const isManual = Boolean(grantedBy) || payment.couponCode === "MANUAL_ADMIN_GRANT" || /manual/i.test(payment.paymentMethod || "")
      let accessLabel = amount === 0 ? "Free enrollment" : "Self purchase"
      let accessEmail = ""
      if (isManual) {
        accessLabel = grantedBy?.name || payment.approvedBy || "Admin"
        accessEmail = grantedBy?.email || ""
      }
      const rawCode = String(payment.couponCode || "").trim()
      const couponCode = rawCode && rawCode !== "MANUAL_ADMIN_GRANT" ? rawCode : ""
      const subtotalValue = Number(payment.subtotal) || 0
      const discountValue = Number(payment.discount) || 0
      const couponPercent = couponCode
        ? Number(payment.discountPercent) || (subtotalValue > 0 && discountValue > 0 ? Math.round((discountValue / subtotalValue) * 100) : 0)
        : 0
      return {
        id: payment.id,
        couponCode,
        couponPercent,
        orderId: payment.orderId || "",
        name: payment.userName || "",
        email: payment.userEmail || "",
        courses,
        courseName: courses.join(", "),
        amount: isManual ? 0 : amount,
        subtotal: isManual ? 0 : payment.subtotal,
        discount: payment.discount || 0,
        accessLabel,
        accessEmail,
        isAdminGrant: isManual,
        date,
        dateText: date.getTime() ? date.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }) : "—",
      }
    })
    .sort((a, b) => a.date - b.date)
  approved.forEach((sale, index) => { sale.serial = index + 1 })
  return approved.reverse()
}

function SalesView({ sales, total, revenue, search, onSearch, start, end, onStart, onEnd, page, totalPages, onPage, onExport }) {
  return (
    <div>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:max-w-md">
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Orders</p>
          <p className="text-2xl font-bold">{total}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Revenue</p>
          <p className="text-2xl font-bold text-primary">৳{revenue.toLocaleString("en-US")}</p>
        </div>
      </div>

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input value={search} onChange={(event) => onSearch(event.target.value)} placeholder="Order ID, name, email, course..." className="w-full rounded-lg border border-border bg-card py-2.5 pl-10 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-primary" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Calendar className="h-4 w-4 text-muted-foreground" />
          <input type="date" value={start} onChange={(event) => onStart(event.target.value)} className="rounded-lg border border-border bg-background px-3 py-2 text-sm" />
          <span className="text-muted-foreground">–</span>
          <input type="date" value={end} onChange={(event) => onEnd(event.target.value)} className="rounded-lg border border-border bg-background px-3 py-2 text-sm" />
          {(start || end) && <button onClick={() => { onStart(""); onEnd("") }} className="rounded-lg border border-border px-3 py-2 text-sm text-muted-foreground hover:text-foreground">Clear</button>}
          <button onClick={onExport} className="flex items-center gap-2 rounded-lg bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700">
            <Download className="h-4 w-4" /> CSV
          </button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full min-w-[1000px] text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th className="px-3 py-3">SL</th>
              <th className="px-3 py-3">Order ID</th>
              <th className="px-3 py-3">Name</th>
              <th className="px-3 py-3">Email</th>
              <th className="px-3 py-3">Course Name</th>
              <th className="px-3 py-3 text-right">Amount</th>
              <th className="px-3 py-3">Coupon</th>
              <th className="px-3 py-3">Access Type</th>
              <th className="px-3 py-3">Access Time &amp; Date</th>
              <th className="px-3 py-3 text-center">Invoice</th>
            </tr>
          </thead>
          <tbody>
            {sales.map((sale) => (
              <tr key={sale.id} className="border-b border-border last:border-b-0 hover:bg-muted/30">
                <td className="px-3 py-3 text-muted-foreground">{sale.serial}</td>
                <td className="px-3 py-3 font-mono text-xs whitespace-nowrap">{sale.orderId || "—"}</td>
                <td className="px-3 py-3 font-medium">{sale.name}</td>
                <td className="px-3 py-3 text-muted-foreground break-all">{sale.email}</td>
                <td className="px-3 py-3 max-w-[260px]">{sale.courses.length ? sale.courses.map((title) => <p key={title}>{title}</p>) : "—"}</td>
                <td className={`px-3 py-3 text-right font-semibold whitespace-nowrap ${sale.amount === 0 ? "text-muted-foreground" : "text-primary"}`}>৳{sale.amount}</td>
                <td className="px-3 py-3 whitespace-nowrap">
                  {sale.couponCode ? (
                    <>
                      <p className="font-mono text-xs font-semibold">{sale.couponCode}</p>
                      {sale.couponPercent > 0 && <p className="text-xs text-green-500">{sale.couponPercent}% off</p>}
                    </>
                  ) : <span className="text-muted-foreground">N/A</span>}
                </td>
                <td className="px-3 py-3">
                  {sale.isAdminGrant ? (
                    <>
                      <p className="font-semibold">{sale.accessLabel}</p>
                      {sale.accessEmail && <p className="text-xs text-muted-foreground">({sale.accessEmail})</p>}
                    </>
                  ) : (
                    <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${sale.amount === 0 ? "bg-indigo-500/10 text-indigo-400" : "bg-green-500/10 text-green-500"}`}>{sale.accessLabel}</span>
                  )}
                </td>
                <td className="px-3 py-3 whitespace-nowrap text-xs">{sale.dateText}</td>
                <td className="px-3 py-3 text-center">
                  <button onClick={() => openInvoice(sale) || toast({ variant: "error", title: "Pop-up blocked", description: "Allow pop-ups to download the invoice." })} className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs hover:bg-muted" title="Download invoice PDF">
                    <FileText className="h-3.5 w-3.5" /> PDF
                  </button>
                </td>
              </tr>
            ))}
            {sales.length === 0 && (
              <tr><td colSpan={10} className="px-3 py-12 text-center text-muted-foreground">No sales found</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {total > SALES_PER_PAGE && (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-3">
          <p className="text-xs text-muted-foreground sm:text-sm">Showing {(page - 1) * SALES_PER_PAGE + 1}–{Math.min(page * SALES_PER_PAGE, total)} of {total}</p>
          <div className="flex items-center gap-2">
            <button onClick={() => onPage(Math.max(1, page - 1))} disabled={page === 1} className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs disabled:opacity-50"><ChevronLeft className="h-4 w-4" />Previous</button>
            <span className="text-xs font-medium">Page {page} of {totalPages}</span>
            <button onClick={() => onPage(Math.min(totalPages, page + 1))} disabled={page === totalPages} className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs disabled:opacity-50">Next<ChevronRight className="h-4 w-4" /></button>
          </div>
        </div>
      )}
    </div>
  )
}
