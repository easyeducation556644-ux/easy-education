"use client"
import { toast } from "../../hooks/use-toast"

import { useState, useEffect, useRef, useMemo } from "react"
import { motion } from "framer-motion"
import { Plus, Search, Edit2, Trash2, X, BookOpen, Upload, Link as LinkIcon, Tag } from "lucide-react"
import { collection, getDocs, getDoc, addDoc, updateDoc, deleteDoc, doc, runTransaction, serverTimestamp } from "firebase/firestore"
import { db } from "../../lib/firebase"
import { uploadImageToImgBB } from "../../lib/imgbb"
import { generateSlug } from "../../lib/slug"
import ConfirmDialog from "../../components/ConfirmDialog"
import JoditEditor from "jodit-react"
import { getCourseCategories } from "../../lib/courseCategories"

const initialForm = () => ({
  title: "",
  searchKeywords: "",
  description: "",
  instructors: [],
  categories: [],
  type: "subject",
  courseFormat: "single",
  bundledCourses: [],
  price: "",
  purchaseOptions: [],
  status: "running",
  publishStatus: "published",
  imageType: "upload",
  imageLink: "",
  telegramLinks: [],
  tags: [],
  demoVideos: [],
})

const normalizePurchaseOptions = (options) =>
  (Array.isArray(options) ? options : [])
    .filter(
      (option) =>
        typeof option?.label === "string" &&
        option.label.trim() &&
        option.price !== "" &&
        option.price !== null &&
        option.price !== undefined,
    )
    .map((option, index) => ({
      id: option.id || `option-${index + 1}`,
      label: option.label.trim(),
      price: Number(option.price),
    }))
    .filter((option) => Number.isFinite(option.price) && option.price >= 0)

const normalizePresetOptions = (options) => {
  const seenLabels = new Set()

  return normalizePurchaseOptions(options)
    .filter((option) => {
      const labelKey = option.label.toLocaleLowerCase()
      if (seenLabels.has(labelKey)) return false
      seenLabels.add(labelKey)
      return true
    })
    .map(({ label, price }) => ({ label, price }))
}

const normalizePurchaseOptionPresets = (presets) =>
  (Array.isArray(presets) ? presets : [])
    .map((preset, index) => ({
      id: typeof preset?.id === "string" && preset.id ? preset.id : `legacy-preset-${index}`,
      name: typeof preset?.name === "string" ? preset.name.trim() : "",
      options: normalizePresetOptions(preset?.options),
    }))
    .filter((preset) => preset.name && preset.options.length > 0)

export default function ManageCourses() {
  const editor = useRef(null)
  const [courses, setCourses] = useState([])
  const [categories, setCategories] = useState([])
  const [teachers, setTeachers] = useState([])
  const [loading, setLoading] = useState(true)
  const [visibleCourses, setVisibleCourses] = useState(30)
  const [searchQuery, setSearchQuery] = useState("")
  const [confirmDialog, setConfirmDialog] = useState({ isOpen: false, title: "", message: "", onConfirm: () => {} })
  const [modalState, setModalState] = useState({
    isOpen: false,
    form: initialForm(),
    editingCourse: null,
  })
  
  // Derived values for backward compatibility during refactor
  const showModal = modalState.isOpen
  const formData = modalState.form
  const editingCourse = modalState.editingCourse
  const setFormData = (updater) => {
    setModalState(prev => ({
      ...prev,
      form: typeof updater === 'function' ? updater(prev.form) : updater
    }))
  }

  const updatePurchaseOption = (optionId, updates) => {
    setFormData((currentForm) => ({
      ...currentForm,
      purchaseOptions: (currentForm.purchaseOptions || []).map((option) =>
        option.id === optionId ? { ...option, ...updates } : option,
      ),
    }))
  }

  const removePurchaseOption = (optionId) => {
    setFormData((currentForm) => ({
      ...currentForm,
      purchaseOptions: (currentForm.purchaseOptions || []).filter((option) => option.id !== optionId),
    }))
  }
  
  const [tagInput, setTagInput] = useState("")
  const [imageFile, setImageFile] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [demoVideoInput, setDemoVideoInput] = useState({ title: "", url: "" })
  const [telegramLinkInput, setTelegramLinkInput] = useState("")
  const [purchaseOptionPresets, setPurchaseOptionPresets] = useState([])
  const [selectedPresetId, setSelectedPresetId] = useState("")
  const [presetName, setPresetName] = useState("")
  const [savingPreset, setSavingPreset] = useState(false)

  const editorConfig = useMemo(
    () => ({
      readonly: false,
      placeholder: "Enter course description...",
      height: 300,
      toolbar: true,
      spellcheck: true,
      language: "en",
      toolbarButtonSize: "small",
      toolbarAdaptive: false,
      showCharsCounter: true,
      showWordsCounter: true,
      showXPathInStatusbar: false,
      askBeforePasteHTML: false,
      askBeforePasteFromWord: false,
      buttons: [
        "bold",
        "italic",
        "underline",
        "strikethrough",
        "|",
        "ul",
        "ol",
        "|",
        "font",
        "fontsize",
        "paragraph",
        "|",
        "align",
        "|",
        "link",
        "image",
        "|",
        "undo",
        "redo",
      ],
    }),
    []
  )

  useEffect(() => {
    fetchData()
    fetchPurchaseOptionPresets()
  }, [])

  const fetchData = async () => {
    try {
      const [coursesSnap, categoriesSnap, teachersSnap] = await Promise.all([
        getDocs(collection(db, "courses")),
        getDocs(collection(db, "categories")),
        getDocs(collection(db, "teachers")),
      ])

      setCourses(
        coursesSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() }))
          .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0))
      )
      setCategories(categoriesSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() })))
      setTeachers(teachersSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() })))
    } catch (error) {
      console.error("Error fetching data:", error)
    } finally {
      setLoading(false)
    }
  }

  const fetchPurchaseOptionPresets = async () => {
    try {
      const presetsSnap = await getDoc(doc(db, "settings", "purchaseOptionPresets"))
      const presets = presetsSnap.exists() ? presetsSnap.data().presets : []
      setPurchaseOptionPresets(normalizePurchaseOptionPresets(presets))
    } catch (error) {
      console.error("Error fetching purchase option presets:", error)
      setPurchaseOptionPresets([])
      toast({
        variant: "warning",
        title: "Presets Unavailable",
        description: "Courses loaded, but saved presets could not be loaded.",
      })
    }
  }

  const handleSavePurchasePreset = async () => {
    const name = presetName.trim()
    const options = normalizePresetOptions(formData.purchaseOptions)

    if (!name) {
      toast({ variant: "error", title: "Preset Name Required", description: "Enter a name for this preset." })
      return
    }
    if (options.length === 0) {
      toast({ variant: "error", title: "Options Required", description: "Add at least one valid option and price." })
      return
    }

    setSavingPreset(true)
    try {
      const presetRef = doc(db, "settings", "purchaseOptionPresets")
      const result = await runTransaction(db, async (transaction) => {
        const presetSnap = await transaction.get(presetRef)
        const currentPresets = normalizePurchaseOptionPresets(
          presetSnap.exists() ? presetSnap.data().presets : [],
        )
        const existingPreset = currentPresets.find(
          (preset) => preset.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
        )
        const preset = {
          id: existingPreset?.id || `preset-${Date.now()}`,
          name,
          options,
        }
        const nextPresets = existingPreset
          ? currentPresets.map((item) => (item.id === existingPreset.id ? preset : item))
          : [...currentPresets, preset]

        transaction.set(
          presetRef,
          {
            type: "purchase_options",
            presets: nextPresets,
            updatedAt: serverTimestamp(),
          },
          { merge: true },
        )

        return { existingPreset, nextPresets, preset }
      })

      setPurchaseOptionPresets(result.nextPresets)
      const preset = result.preset
      setSelectedPresetId(preset.id)
      setPresetName("")
      toast({
        title: result.existingPreset ? "Preset Updated" : "Preset Saved",
        description: `${name} is ready to reuse.`,
      })
    } catch (error) {
      console.error("Error saving purchase option preset:", error)
      toast({ variant: "error", title: "Save Failed", description: "Could not save the preset." })
    } finally {
      setSavingPreset(false)
    }
  }

  const handleApplyPurchasePreset = () => {
    const preset = purchaseOptionPresets.find((item) => item.id === selectedPresetId)
    if (!preset) return

    const existingLabels = new Set(
      (formData.purchaseOptions || [])
        .map((option) => (typeof option?.label === "string" ? option.label.trim().toLocaleLowerCase() : ""))
        .filter(Boolean),
    )
    const optionsToAdd = normalizePresetOptions(preset.options).filter((option) => {
      const labelKey = option.label.toLocaleLowerCase()
      if (existingLabels.has(labelKey)) return false
      existingLabels.add(labelKey)
      return true
    })

    if (optionsToAdd.length === 0) {
      toast({
        variant: "warning",
        title: "Already Added",
        description: "All options from this preset are already in the course.",
      })
      return
    }

    setFormData((currentForm) => ({
      ...currentForm,
      purchaseOptions: [
        ...(currentForm.purchaseOptions || []),
        ...optionsToAdd.map((option, index) => ({
          id: `option-${Date.now()}-${index}`,
          label: option.label,
          price: option.price,
        })),
      ],
    }))
    toast({
      title: "Preset Added",
      description: `${optionsToAdd.length} option${optionsToAdd.length === 1 ? "" : "s"} added without replacing existing options.`,
    })
  }

  const handleDeletePurchasePreset = () => {
    const preset = purchaseOptionPresets.find((item) => item.id === selectedPresetId)
    if (!preset) return

    setConfirmDialog({
      isOpen: true,
      title: "Delete Preset",
      message: `Delete "${preset.name}"? Existing course options will not be affected.`,
      variant: "danger",
      onConfirm: async () => {
        setSavingPreset(true)
        try {
          const presetRef = doc(db, "settings", "purchaseOptionPresets")
          const nextPresets = await runTransaction(db, async (transaction) => {
            const presetSnap = await transaction.get(presetRef)
            const currentPresets = normalizePurchaseOptionPresets(
              presetSnap.exists() ? presetSnap.data().presets : [],
            )
            const updatedPresets = currentPresets.filter((item) => item.id !== preset.id)

            transaction.set(
              presetRef,
              {
                type: "purchase_options",
                presets: updatedPresets,
                updatedAt: serverTimestamp(),
              },
              { merge: true },
            )
            return updatedPresets
          })

          setPurchaseOptionPresets(nextPresets)
          setSelectedPresetId("")
          toast({ title: "Preset Deleted", description: `${preset.name} was removed.` })
        } catch (error) {
          console.error("Error deleting purchase option preset:", error)
          toast({ variant: "error", title: "Delete Failed", description: "Could not delete the preset." })
        } finally {
          setSavingPreset(false)
        }
      },
    })
  }

  const handleOpenModal = (course = null) => {
    const nextForm = course ? {
      title: course.title || "",
      searchKeywords: course.searchKeywords || "",
      description: course.description || "",
      instructors: course.instructors || (course.instructorName ? [course.instructorName] : []),
      categories: getCourseCategories(course),
      type: course.type || "subject",
      courseFormat: course.courseFormat || "single",
      bundledCourses: course.bundledCourses || [],
      price: course.price || "",
      purchaseOptions: (course.purchaseOptions || []).map((option, index) => ({
        id: option.id || `option-${index + 1}`,
        label: option.label || "",
        price: option.price ?? "",
      })),
      status: course.status || "running",
      publishStatus: course.publishStatus || "published",
      imageType: course.thumbnailURL ? "link" : "upload",
      imageLink: course.thumbnailURL || "",
      telegramLinks: course.telegramLinks || (course.telegramLink ? [course.telegramLink] : []),
      tags: course.tags || [],
      demoVideos: course.demoVideos ?? [],
    } : initialForm()
    
    // Atomic state update ensures form data is ready before modal renders
    setModalState({
      isOpen: true,
      form: nextForm,
      editingCourse: course ?? null,
    })
    
    setImageFile(null)
    setTagInput("")
    setDemoVideoInput({ title: "", url: "" })
    setTelegramLinkInput("")
    setSelectedPresetId("")
    setPresetName("")
  }

  const handleCloseModal = () => {
    setModalState({
      isOpen: false,
      form: initialForm(),
      editingCourse: null,
    })
    setImageFile(null)
    setDemoVideoInput({ title: "", url: "" })
    setTelegramLinkInput("")
    setSelectedPresetId("")
    setPresetName("")
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!formData.title.trim()) {
      toast({
        variant: "error",
        title: "Title Required",
        description: "Course title is required",
      })
      return
    }

    setSubmitting(true)
    try {
      let thumbnailURL = formData.imageLink

      if (formData.imageType === "upload" && imageFile) {
        thumbnailURL = await uploadImageToImgBB(imageFile)
      }

      const courseData = {
        title: formData.title,
        searchKeywords: formData.searchKeywords || "",
        description: formData.description,
        instructors: formData.instructors,
        instructorName: formData.instructors.join(", "),
        categories: formData.categories,
        category: formData.categories[0] || "",
        type: formData.type,
        courseFormat: formData.courseFormat || "single",
        bundledCourses: formData.courseFormat === "bundle" ? formData.bundledCourses : [],
        price: Number(formData.price) || 0,
        purchaseOptions: normalizePurchaseOptions(formData.purchaseOptions),
        status: formData.status,
        publishStatus: formData.publishStatus,
        thumbnailURL: thumbnailURL || "",
        telegramLink: formData.telegramLinks?.[0] || "",
        telegramLinks: formData.telegramLinks || [],
        tags: formData.tags || [],
        demoVideos: formData.demoVideos || [],
        slug: generateSlug(formData.title),
        updatedAt: serverTimestamp(),
      }

      if (editingCourse) {
        if (!editingCourse.slug) {
          courseData.slug = generateSlug(formData.title)
        } else {
          courseData.slug = editingCourse.slug
        }
        await updateDoc(doc(db, "courses", editingCourse.id), courseData)
      } else {
        courseData.createdAt = serverTimestamp()
        await addDoc(collection(db, "courses"), courseData)
      }

      await fetchData()
      handleCloseModal()
      toast({
        title: "Success",
        description: editingCourse ? "Course updated successfully" : "Course created successfully",
      })
    } catch (error) {
      console.error("Error saving course:", error)
      toast({
        variant: "error",
        title: "Error",
        description: "Error saving course: " + error.message,
      })
    } finally {
      setSubmitting(false)
    }
  }

  const handleDelete = async (courseId) => {
    setConfirmDialog({
      isOpen: true,
      title: "Delete Course",
      message: "Are you sure you want to delete this course? This action cannot be undone.",
      variant: "destructive",
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, "courses", courseId))
          await fetchData()
          toast({
            title: "Success",
            description: "Course deleted successfully",
          })
        } catch (error) {
          console.error("Error deleting course:", error)
          toast({
            variant: "error",
            title: "Error",
            description: "Error deleting course: " + error.message,
          })
        }
      }
    })
  }

  const COURSE_PAGE_SIZE = 30
  const allMatchingCourses = courses.filter(
    (course) =>
      course.title?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      course.description?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      course.instructorName?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      getCourseCategories(course).some((category) =>
        category.toLowerCase().includes(searchQuery.toLowerCase()),
      ) ||
      course.searchKeywords?.toLowerCase().includes(searchQuery.toLowerCase())
  )

  // Latest 30 by default; "Load more" adds 30. Search always looks through every course.
  const filteredCourses = allMatchingCourses.slice(0, visibleCourses)

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold">Manage Courses</h1>
          <p className="text-xs sm:text-sm text-muted-foreground">Create and manage educational courses</p>
        </div>
        <button
          onClick={() => handleOpenModal()}
          className="w-full sm:w-auto px-3 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors flex items-center justify-center gap-2 text-sm"
        >
          <Plus className="w-4 h-4" />
          Add Course
        </button>
      </div>

      <div className="bg-card border border-border rounded-lg p-3 sm:p-4">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => { setSearchQuery(e.target.value); setVisibleCourses(COURSE_PAGE_SIZE) }}
            placeholder="Search courses..."
            className="w-full pl-10 pr-4 py-2 bg-input border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary text-sm"
          />
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <div className="animate-spin rounded-full h-10 w-10 border-4 border-primary border-t-transparent"></div>
        </div>
      ) : filteredCourses.length > 0 ? (
        <>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
          {filteredCourses.map((course) => (
            <div
              key={course.id}
              className="bg-card border border-border rounded-lg overflow-hidden hover:shadow-lg transition-shadow"
            >
              <div className="aspect-video bg-gradient-to-br from-primary/10 to-accent/10 relative overflow-hidden">
                {course.thumbnailURL ? (
                  <img src={course.thumbnailURL} alt={course.title} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <BookOpen className="w-12 h-12 text-primary/30" />
                  </div>
                )}
              </div>
              <div className="p-3 sm:p-4">
                <h3 className="font-semibold text-sm mb-1 line-clamp-1">{course.title}</h3>
                <p className="text-xs text-muted-foreground mb-2 line-clamp-2">{course.description}</p>
                <div className="flex items-center justify-between mb-2 pb-2 border-b border-border">
                  <span className="text-xs text-muted-foreground">{course.instructorName || "No instructor"}</span>
                  <span className="px-2 py-0.5 bg-primary/10 text-primary text-xs rounded-full">
                    {getCourseCategories(course).join(", ") || "Uncategorized"}
                  </span>
                </div>
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs text-muted-foreground capitalize">{course.type || "subject"}</span>
                  <span className="text-sm font-semibold">৳{course.price || 0}</span>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => handleOpenModal(course)}
                    className="flex-1 px-2 py-1.5 bg-primary/10 text-primary rounded hover:bg-primary/20 transition-colors flex items-center justify-center gap-1.5 text-xs"
                  >
                    <Edit2 className="w-3 h-3" />
                    Edit
                  </button>
                  <button
                    onClick={() => handleDelete(course.id)}
                    className="flex-1 px-2 py-1.5 bg-red-500/10 text-red-600 rounded hover:bg-red-500/20 transition-colors flex items-center justify-center gap-1.5 text-xs"
                  >
                    <Trash2 className="w-3 h-3" />
                    Delete
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
        {allMatchingCourses.length > visibleCourses && (
          <div className="flex flex-col items-center gap-1 pt-2">
            <button
              type="button"
              onClick={() => setVisibleCourses((count) => count + COURSE_PAGE_SIZE)}
              className="px-4 py-2 rounded-lg border border-border bg-card text-sm font-medium hover:bg-muted"
            >
              Load more
            </button>
            <span className="text-xs text-muted-foreground">Showing {visibleCourses} of {allMatchingCourses.length}</span>
          </div>
        )}
        </>
      ) : (
        <div className="text-center py-12 bg-card border border-border rounded-lg">
          <BookOpen className="w-12 h-12 text-muted-foreground/30 mx-auto mb-3" />
          <h3 className="text-base font-semibold mb-1">No courses found</h3>
          <p className="text-sm text-muted-foreground">
            {searchQuery ? "Try a different search term" : "Get started by adding your first course"}
          </p>
        </div>
      )}

      {showModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-card border border-border rounded-lg max-w-[98vw] w-full max-h-[90vh] overflow-y-auto"
          >
            <div className="sticky top-0 bg-card border-b border-border p-4 flex items-center justify-between">
              <h2 className="text-lg font-bold">{editingCourse ? "Edit Course" : "Add New Course"}</h2>
              <button
                onClick={handleCloseModal}
                className="p-1.5 hover:bg-muted rounded-lg transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-4">
              {/* Two Column Layout on Desktop */}
              <div className="grid grid-cols-1 md:grid-cols-[1fr_1px_1fr] gap-6">
                {/* Left Column */}
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium mb-1.5">Course Title *</label>
                    <input
                      type="text"
                      value={formData.title}
                      onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                      className="w-full px-3 py-2 bg-input border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary text-sm"
                      placeholder="Enter course title"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-1.5">Search Keywords</label>
                    <input
                      type="text"
                      value={formData.searchKeywords}
                      onChange={(e) => setFormData({ ...formData, searchKeywords: e.target.value })}
                      className="w-full px-3 py-2 bg-input border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary text-sm"
                      placeholder="Enter keywords for search (comma separated)"
                    />
                    <p className="text-xs text-muted-foreground mt-1">
                      These keywords help students find this course.
                    </p>
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-1.5">Description</label>
                    <div className="border border-border rounded-lg overflow-hidden">
                      <JoditEditor
                        ref={editor}
                        value={formData.description}
                        config={editorConfig}
                        onBlur={(newContent) =>
                          setFormData((currentForm) => ({ ...currentForm, description: newContent }))
                        }
                        onChange={(newContent) => {}}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-1.5">Tags (Max 6)</label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={tagInput}
                        onChange={(e) => setTagInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            if (tagInput.trim() && formData.tags.length < 6 && !formData.tags.includes(tagInput.trim())) {
                              setFormData({ ...formData, tags: [...formData.tags, tagInput.trim()] })
                              setTagInput("")
                            }
                          }
                        }}
                        className="flex-1 px-3 py-2 bg-input border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary text-sm"
                        placeholder="Type a tag and press Enter"
                        disabled={formData.tags.length >= 6}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (tagInput.trim() && formData.tags.length < 6 && !formData.tags.includes(tagInput.trim())) {
                            setFormData({ ...formData, tags: [...formData.tags, tagInput.trim()] })
                            setTagInput("")
                          }
                        }}
                        disabled={!tagInput.trim() || formData.tags.length >= 6}
                        className="px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed text-sm"
                      >
                        Add
                      </button>
                    </div>
                    {formData.tags.length > 0 && (
                      <div className="flex flex-wrap gap-2 mt-2">
                        {formData.tags.map((tag, index) => (
                          <span
                            key={index}
                            className="inline-flex items-center gap-1.5 px-3 py-1 bg-primary/10 text-primary text-xs rounded-full"
                          >
                            <Tag className="w-3 h-3" />
                            {tag}
                            <button
                              type="button"
                              onClick={() => {
                                setFormData({ ...formData, tags: formData.tags.filter((_, i) => i !== index) })
                              }}
                              className="hover:text-red-500 transition-colors"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                    <p className="text-xs text-muted-foreground mt-1">
                      {formData.tags.length}/6 tags added
                    </p>
                  </div>

                  <div>
                    <label className="block text-sm font-medium mb-1.5">Telegram Group Links</label>
                    <div className="flex gap-2">
                      <input
                        type="url"
                        value={telegramLinkInput}
                        onChange={(e) => setTelegramLinkInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            if (telegramLinkInput.trim() && !formData.telegramLinks.includes(telegramLinkInput.trim())) {
                              setFormData({ ...formData, telegramLinks: [...formData.telegramLinks, telegramLinkInput.trim()] })
                              setTelegramLinkInput("")
                            }
                          }
                        }}
                        className="flex-1 px-3 py-2 bg-input border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary text-sm"
                        placeholder="https://t.me/your_group"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (telegramLinkInput.trim() && !formData.telegramLinks.includes(telegramLinkInput.trim())) {
                            setFormData({ ...formData, telegramLinks: [...formData.telegramLinks, telegramLinkInput.trim()] })
                            setTelegramLinkInput("")
                          }
                        }}
                        disabled={!telegramLinkInput.trim()}
                        className="px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed text-sm"
                      >
                        Add
                      </button>
                    </div>
                    {formData.telegramLinks.length > 0 && (
                      <div className="mt-2 space-y-2">
                        {formData.telegramLinks.map((link, index) => (
                          <div
                            key={index}
                            className="flex items-center justify-between p-2 bg-muted/30 border border-border rounded-lg"
                          >
                            <a 
                              href={link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-sm text-primary hover:underline truncate flex-1"
                            >
                              {link}
                            </a>
                            <button
                              type="button"
                              onClick={() => {
                                setFormData({ 
                                  ...formData, 
                                  telegramLinks: formData.telegramLinks.filter((_, i) => i !== index) 
                                })
                              }}
                              className="ml-2 p-1.5 text-red-600 hover:bg-red-100 dark:hover:bg-red-900/30 rounded transition-colors"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    <p className="text-xs text-muted-foreground mt-1">
                      {formData.telegramLinks.length} Telegram link{formData.telegramLinks.length !== 1 ? 's' : ''} added. Students will see all links after form submission.
                    </p>
                  </div>

                  {/* Demo Videos Section */}
                  {formData.demoVideos !== undefined && (
                    <div>
                      <label className="block text-sm font-medium mb-1.5">Demo Videos (YouTube Links)</label>
                      <div className="space-y-2">
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={demoVideoInput.title}
                            onChange={(e) => setDemoVideoInput({ ...demoVideoInput, title: e.target.value })}
                            className="flex-1 px-3 py-2 bg-input border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary text-sm"
                            placeholder="Video title"
                          />
                        </div>
                        <div className="flex gap-2">
                          <input
                            type="url"
                            value={demoVideoInput.url}
                            onChange={(e) => setDemoVideoInput({ ...demoVideoInput, url: e.target.value })}
                            className="flex-1 px-3 py-2 bg-input border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary text-sm"
                            placeholder="https://youtube.com/watch?v=..."
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (demoVideoInput.title.trim() && demoVideoInput.url.trim()) {
                                setFormData(prev => ({ 
                                  ...prev, 
                                  demoVideos: [...(prev.demoVideos || []), { ...demoVideoInput }] 
                                }))
                                setDemoVideoInput({ title: "", url: "" })
                              }
                            }}
                            disabled={!demoVideoInput.title.trim() || !demoVideoInput.url.trim()}
                            className="px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed text-sm"
                          >
                            Add
                          </button>
                        </div>
                      </div>
                      {formData.demoVideos.length > 0 && (
                        <div className="mt-2 space-y-2">
                          {formData.demoVideos.map((video, index) => (
                            <div
                              key={index}
                              className="flex items-center justify-between p-2 bg-muted/30 border border-border rounded-lg"
                            >
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-medium truncate">{video.title}</p>
                                <p className="text-xs text-muted-foreground truncate">{video.url}</p>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setFormData(prev => ({ 
                                    ...prev, 
                                    demoVideos: (prev.demoVideos || []).filter((_, i) => i !== index) 
                                  }))
                                }}
                                className="ml-2 p-1.5 text-red-600 hover:bg-red-100 dark:hover:bg-red-900/30 rounded transition-colors"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      <p className="text-xs text-muted-foreground mt-1">
                        {formData.demoVideos.length} demo video{formData.demoVideos.length !== 1 ? 's' : ''} added
                      </p>
                    </div>
                  )}
                </div>

                {/* Divider */}
                <div className="hidden md:flex items-center justify-center">
                  <div className="h-full w-px bg-border"></div>
                </div>

                {/* Right Column */}
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium mb-2">Instructors</label>
                    <div className="grid grid-cols-2 gap-2 p-3 bg-muted/30 rounded-lg border border-border max-h-48 overflow-y-auto">
                      {teachers.length > 0 ? (
                        teachers.map((teacher) => (
                          <label
                            key={teacher.id}
                            className="flex items-center gap-2 p-2 rounded hover:bg-muted/50 cursor-pointer transition-colors"
                          >
                            <input
                              type="checkbox"
                              checked={formData.instructors.includes(teacher.name)}
                              onChange={(e) => {
                                const newInstructors = e.target.checked
                                  ? [...formData.instructors, teacher.name]
                                  : formData.instructors.filter((name) => name !== teacher.name)
                                setFormData({ ...formData, instructors: newInstructors })
                              }}
                              className="w-4 h-4 rounded border-border text-primary focus:ring-2 focus:ring-primary"
                            />
                            <span className="text-xs truncate">{teacher.name}</span>
                          </label>
                        ))
                      ) : (
                        <p className="text-xs text-muted-foreground col-span-full text-center py-2">
                          No teachers available
                        </p>
                      )}
                    </div>
                    {formData.instructors.length > 0 && (
                      <p className="text-xs text-muted-foreground mt-1.5">
                        Selected: {formData.instructors.join(", ")}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium mb-1.5">Categories</label>
                      <div className="grid max-h-40 grid-cols-1 gap-2 overflow-y-auto rounded-lg border border-border bg-input p-3 sm:grid-cols-2">
                        {categories
                          .filter((cat) => !cat.parentId)
                          .flatMap((parent) => [parent, ...categories.filter((cat) => cat.parentId === parent.id)])
                          .concat(categories.filter((cat) => cat.parentId && !categories.some((parent) => parent.id === cat.parentId)))
                          .map((cat) => (
                          <label key={cat.id} className={`flex cursor-pointer items-center gap-2 text-sm ${cat.parentId ? "pl-4" : ""}`}>
                            <input
                              type="checkbox"
                              checked={formData.categories.includes(cat.title)}
                              onChange={(event) => {
                                const nextCategories = event.target.checked
                                  ? [...formData.categories, cat.title]
                                  : formData.categories.filter((category) => category !== cat.title)
                                setFormData({ ...formData, categories: nextCategories })
                              }}
                              className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
                            />
                            <span>{cat.parentId ? `↳ ${cat.title}` : cat.title}</span>
                          </label>
                        ))}
                      </div>
                      <p className="mt-1.5 text-xs text-muted-foreground">
                        Select one or more categories.
                      </p>
                    </div>

                    <div>
                      <label className="block text-sm font-medium mb-1.5">Course Type</label>
                      <select
                        value={formData.type}
                        onChange={(e) => setFormData({ ...formData, type: e.target.value })}
                        className="w-full px-3 py-2 bg-input border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary text-sm"
                      >
                        <option value="subject">Subject</option>
                        <option value="batch">Batch</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-sm font-medium mb-1.5">Course Format</label>
                      <select
                        value={formData.courseFormat}
                        onChange={(e) => setFormData({ ...formData, courseFormat: e.target.value, bundledCourses: e.target.value === 'single' ? [] : formData.bundledCourses })}
                        className="w-full px-3 py-2 bg-input border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary text-sm"
                      >
                        <option value="single">Single</option>
                        <option value="bundle">Bundle</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-sm font-medium mb-1.5">Price (৳)</label>
                      <input
                        type="number"
                        value={formData.price}
                        onChange={(e) => {
                          const price = e.target.value
                          setFormData((currentForm) => ({ ...currentForm, price }))
                        }}
                        className="w-full px-3 py-2 bg-input border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary text-sm"
                        placeholder="0"
                        min="0"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium mb-1.5">Course Status</label>
                      <select
                        value={formData.status}
                        onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                        className="w-full px-3 py-2 bg-input border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary text-sm"
                      >
                        <option value="running">Running</option>
                        <option value="ongoing">Ongoing</option>
                        <option value="complete">Complete</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-sm font-medium mb-1.5">Publish Status</label>
                      <select
                        value={formData.publishStatus}
                        onChange={(e) => setFormData({ ...formData, publishStatus: e.target.value })}
                        className="w-full px-3 py-2 bg-input border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary text-sm"
                      >
                        <option value="published">Published</option>
                        <option value="draft">Draft</option>
                      </select>
                    </div>
                  </div>

                  <div className="rounded-lg border border-border bg-muted/20 p-4">
                    <div className="mb-3 flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-semibold">Optional Purchase Packages</h3>
                        <p className="text-xs text-muted-foreground">
                          Add any package name and price. Leave this list empty to use only the normal course price.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setFormData((currentForm) => ({
                            ...currentForm,
                            purchaseOptions: [
                              ...(currentForm.purchaseOptions || []),
                              { id: `option-${Date.now()}`, label: "", price: "" },
                            ],
                          }))
                        }
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
                      >
                        <Plus className="h-4 w-4" />
                        Add Option
                      </button>
                    </div>

                    <div className="mb-4 grid gap-3 rounded-lg border border-border bg-background p-3">
                      {purchaseOptionPresets.length > 0 && (
                        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
                          <select
                            value={selectedPresetId}
                            onChange={(event) => setSelectedPresetId(event.target.value)}
                            className="w-full rounded-lg border border-border bg-input px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                          >
                            <option value="">Select a saved preset...</option>
                            {purchaseOptionPresets.map((preset) => (
                              <option key={preset.id} value={preset.id}>
                                {preset.name} ({preset.options?.length || 0} options)
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={handleApplyPurchasePreset}
                            disabled={!selectedPresetId || savingPreset}
                            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            Add Preset Options
                          </button>
                          <button
                            type="button"
                            onClick={handleDeletePurchasePreset}
                            disabled={!selectedPresetId || savingPreset}
                            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-500/30 px-3 py-2 text-sm font-semibold text-red-500 hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Trash2 className="h-4 w-4" />
                            Delete
                          </button>
                        </div>
                      )}

                      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                        <input
                          type="text"
                          value={presetName}
                          onChange={(event) => setPresetName(event.target.value)}
                          placeholder="Preset name, e.g. YouTube + Official"
                          className="w-full rounded-lg border border-border bg-input px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                        />
                        <button
                          type="button"
                          onClick={handleSavePurchasePreset}
                          disabled={savingPreset}
                          className="rounded-lg border border-primary px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {savingPreset ? "Saving..." : "Save Current as Preset"}
                        </button>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Adding a preset keeps current options and skips duplicate option names. You can edit the copied values.
                      </p>
                    </div>

                    {(formData.purchaseOptions || []).length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        No purchase options added. Buyers will see the normal course price.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {formData.purchaseOptions.map((option, index) => (
                          <div
                            key={option.id}
                            className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-background p-3 sm:grid-cols-[minmax(0,1fr)_180px_auto]"
                          >
                            <input
                              type="text"
                              value={option.label}
                              onChange={(e) => updatePurchaseOption(option.id, { label: e.target.value })}
                              className="w-full px-3 py-2 bg-input border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary text-sm"
                              placeholder="Option name, e.g. YouTube Sheet সহ"
                            />
                            <input
                              type="number"
                              value={option.price}
                              onChange={(e) => updatePurchaseOption(option.id, { price: e.target.value })}
                              className="w-full px-3 py-2 bg-input border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary text-sm"
                              placeholder="Price (৳)"
                              min="0"
                            />
                            <button
                              type="button"
                              onClick={() => removePurchaseOption(option.id)}
                              className="inline-flex h-10 items-center justify-center rounded-lg border border-red-500/30 px-3 text-red-500 hover:bg-red-500/10"
                              aria-label={`Remove ${option.label || `option ${index + 1}`}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {formData.courseFormat === 'bundle' && (
                    <div>
                      <label className="block text-sm font-medium mb-1.5">Bundled Courses</label>
                      <div className="border border-border rounded-lg p-3 max-h-40 overflow-y-auto">
                        {courses.filter(c => c.id !== editingCourse?.id && c.courseFormat !== 'bundle').length > 0 ? (
                          <div className="grid grid-cols-1 gap-2">
                            {courses
                              .filter(c => c.id !== editingCourse?.id && c.courseFormat !== 'bundle')
                              .map((course) => (
                                <label
                                  key={course.id}
                                  className="flex items-center gap-2 p-2 hover:bg-muted rounded cursor-pointer text-sm"
                                >
                                  <input
                                    type="checkbox"
                                    checked={formData.bundledCourses.includes(course.id)}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        setFormData({
                                          ...formData,
                                          bundledCourses: [...formData.bundledCourses, course.id]
                                        })
                                      } else {
                                        setFormData({
                                          ...formData,
                                          bundledCourses: formData.bundledCourses.filter(id => id !== course.id)
                                        })
                                      }
                                    }}
                                    className="rounded border-border"
                                  />
                                  <span className="flex-1">{course.title}</span>
                                </label>
                              ))}
                          </div>
                        ) : (
                          <p className="text-xs text-muted-foreground text-center py-2">
                            No single courses available to bundle
                          </p>
                        )}
                      </div>
                      {formData.bundledCourses.length > 0 && (
                        <p className="text-xs text-muted-foreground mt-1.5">
                          Selected: {formData.bundledCourses.length} course{formData.bundledCourses.length > 1 ? 's' : ''}
                        </p>
                      )}
                    </div>
                  )}

                  <div>
                    <label className="block text-sm font-medium mb-1.5">Thumbnail Image</label>
                    <div className="flex gap-3 mb-3">
                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, imageType: "upload" })}
                        className={`flex-1 px-3 py-2 rounded-lg border text-sm transition-colors ${
                          formData.imageType === "upload"
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-card border-border hover:bg-muted"
                        }`}
                      >
                        <Upload className="w-4 h-4 inline mr-1.5" />
                        Upload
                      </button>
                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, imageType: "link" })}
                        className={`flex-1 px-3 py-2 rounded-lg border text-sm transition-colors ${
                          formData.imageType === "link"
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-card border-border hover:bg-muted"
                        }`}
                      >
                        <LinkIcon className="w-4 h-4 inline mr-1.5" />
                        Link
                      </button>
                    </div>

                    {formData.imageType === "upload" ? (
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => setImageFile(e.target.files[0])}
                        className="w-full px-3 py-2 bg-input border border-border rounded-lg text-sm file:mr-4 file:py-1 file:px-3 file:rounded file:border-0 file:text-sm file:bg-primary file:text-primary-foreground hover:file:bg-primary/90"
                      />
                    ) : (
                      <input
                        type="url"
                        value={formData.imageLink}
                        onChange={(e) => setFormData({ ...formData, imageLink: e.target.value })}
                        placeholder="https://example.com/image.jpg"
                        className="w-full px-3 py-2 bg-input border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary text-sm"
                      />
                    )}
                  </div>
                </div>
              </div>

              <div className="flex gap-3 pt-4 border-t border-border">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="flex-1 px-4 py-2 bg-muted hover:bg-muted/80 rounded-lg transition-colors text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 text-sm font-medium"
                >
                  {submitting ? "Saving..." : editingCourse ? "Update Course" : "Add Course"}
                </button>
              </div>
            </form>
          </motion.div>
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
    </div>
  )
}
