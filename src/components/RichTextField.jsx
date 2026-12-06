import { useEffect, useRef } from "react"
import { AlignCenter, AlignLeft, AlignRight, Bold, Eraser, Italic, List, ListOrdered, Strikethrough, Underline } from "lucide-react"
import { sanitizeRichText } from "../lib/richText"

const SIZES = [
  { value: "2", label: "ছোট" },
  { value: "3", label: "স্বাভাবিক" },
  { value: "4", label: "একটু বড়" },
  { value: "5", label: "বড়" },
  { value: "6", label: "অনেক বড়" },
  { value: "7", label: "সবচেয়ে বড়" },
]
const COLORS = ["#111827", "#6b7280", "#ffffff", "#ef4444", "#f97316", "#eab308", "#22c55e", "#0ea5e9", "#6366f1", "#a855f7", "#ec4899"]

// Small WYSIWYG field (bold / italic / underline / strike / size / colour / align) that stores sanitized HTML.
export default function RichTextField({ value, onChange, placeholder, minHeight = 44 }) {
  const editorRef = useRef(null)
  const lastHtmlRef = useRef(null)

  useEffect(() => {
    const editor = editorRef.current
    if (!editor || value === lastHtmlRef.current) return
    editor.innerHTML = sanitizeRichText(value)
    lastHtmlRef.current = value
  }, [value])

  const emit = () => {
    const html = editorRef.current?.innerHTML || ""
    const next = editorRef.current?.textContent.trim() ? html : ""
    lastHtmlRef.current = next
    onChange(next)
  }

  const run = (command, arg) => {
    editorRef.current?.focus()
    try {
      document.execCommand("styleWithCSS", false, false)
    } catch {
      // Older engines ignore this flag.
    }
    document.execCommand(command, false, arg)
    emit()
  }

  const button = (icon, title, command, arg) => {
    const Icon = icon
    return (
      <button
        type="button"
        title={title}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => run(command, arg)}
        className="p-1.5 rounded-md hover:bg-muted text-foreground"
      >
        <Icon className="w-4 h-4" />
      </button>
    )
  }

  return (
    <div className="border border-border rounded-lg bg-background focus-within:ring-2 focus-within:ring-primary">
      <div className="flex flex-wrap items-center gap-0.5 border-b border-border px-1.5 py-1">
        {button(Bold, "Bold", "bold")}
        {button(Italic, "Italic", "italic")}
        {button(Underline, "Underline", "underline")}
        {button(Strikethrough, "Strikethrough", "strikeThrough")}
        <span className="mx-1 h-5 w-px bg-border" />
        <select
          defaultValue=""
          onMouseDown={(event) => event.stopPropagation()}
          onChange={(event) => {
            if (event.target.value) run("fontSize", event.target.value)
            event.target.value = ""
          }}
          className="h-7 rounded-md border border-border bg-background px-1.5 text-xs"
          title="লেখার সাইজ"
        >
          <option value="">সাইজ</option>
          {SIZES.map((size) => (
            <option key={size.value} value={size.value}>
              {size.label}
            </option>
          ))}
        </select>
        <span className="mx-1 h-5 w-px bg-border" />
        {COLORS.map((color) => (
          <button
            key={color}
            type="button"
            title={color}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => run("foreColor", color)}
            className="h-5 w-5 rounded-full border border-border shadow-sm"
            style={{ backgroundColor: color }}
          />
        ))}
        <label className="relative h-5 w-5 rounded-full border border-border overflow-hidden cursor-pointer bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]" title="অন্য রং">
          <input
            type="color"
            className="absolute inset-0 opacity-0 cursor-pointer"
            onChange={(event) => run("foreColor", event.target.value)}
          />
        </label>
        <span className="mx-1 h-5 w-px bg-border" />
        {button(AlignLeft, "বাম দিকে", "justifyLeft")}
        {button(AlignCenter, "মাঝে", "justifyCenter")}
        {button(AlignRight, "ডান দিকে", "justifyRight")}
        {button(List, "বুলেট লিস্ট", "insertUnorderedList")}
        {button(ListOrdered, "নম্বর লিস্ট", "insertOrderedList")}
        {button(Eraser, "ফরম্যাট মুছুন", "removeFormat")}
      </div>
      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        onInput={emit}
        onBlur={emit}
        data-placeholder={placeholder}
        className="px-3 py-2 text-sm outline-none [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_a]:text-primary [&_a]:underline empty:before:content-[attr(data-placeholder)] empty:before:text-muted-foreground"
        style={{ minHeight }}
      />
    </div>
  )
}
