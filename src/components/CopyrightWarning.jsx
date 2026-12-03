import { useEffect, useState } from "react"
import { ShieldAlert } from "lucide-react"

// Full-screen notice shown when developer tools are opened. It hides the page underneath.
export default function CopyrightWarning({ open, onReturn }) {
  const [stillOpen, setStillOpen] = useState(false)

  useEffect(() => {
    if (!open) {
      setStillOpen(false)
      return undefined
    }
    document.querySelectorAll("video").forEach((video) => {
      try { video.pause() } catch { /* ignore */ }
    })
    const previous = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => { document.body.style.overflow = previous }
  }, [open])

  if (!open) return null

  const handleReturn = () => {
    const closed = onReturn()
    setStillOpen(!closed)
  }

  return (
    <div
      className="fixed inset-0 z-[2147483000] flex items-center justify-center overflow-y-auto bg-[#0b1220]/95 backdrop-blur-xl p-4 select-none"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="copyright-warning-title"
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className="w-full max-w-xl rounded-3xl border border-white/5 bg-[#111a2e] px-6 py-8 sm:px-10 sm:py-10 text-center text-slate-200 shadow-2xl">
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-full bg-red-500/15">
          <ShieldAlert className="h-8 w-8 text-red-500" />
        </div>
        <h2 id="copyright-warning-title" className="text-2xl font-bold text-white">কপিরাইট সতর্কতা</h2>
        <p className="mt-1 text-sm font-semibold text-amber-400">কৌতূহল ভালো – তবে এখানে নয় 😉</p>

        <p className="mt-5 text-sm leading-7 text-slate-300">
          এই কোর্সের ভিডিও, নোট ও অন্যান্য সকল কনটেন্ট কপিরাইট আইন দ্বারা সুরক্ষিত। ডেভেলপার টুলস বা ইন্সপেক্ট চালু থাকা অবস্থায় কোর্সের কনটেন্ট দেখা যাবে না।
        </p>
        <p className="mt-4 text-sm leading-7 text-slate-300">
          শুধু কোর্স নয়, ল্যাব, ক্যালকুলেটর, কমিউনিটিসহ এই ওয়েবসাইটের সকল ফিচার ও সিস্টেমও কপিরাইট আইন দ্বারা সুরক্ষিত।
        </p>

        <ul className="mx-auto mt-5 max-w-md space-y-2.5 text-left text-sm text-slate-300">
          {[
            "কোর্সের কনটেন্ট কোনোভাবে কপি বা সংরক্ষণ করা যাবে না।",
            "কনটেন্ট ডাউনলোড, রেকর্ড বা পুনঃপ্রকাশ করা যাবে না।",
            "অন্য কারও সাথে শেয়ার বা বাণিজ্যিকভাবে ব্যবহার করা যাবে না।",
          ].map((line) => (
            <li key={line} className="flex gap-3">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" />
              <span>{line}</span>
            </li>
          ))}
        </ul>

        <p className="mt-5 text-sm leading-7 text-slate-300">
          এগুলো কপিরাইট আইনের লঙ্ঘন এবং দণ্ডনীয় অপরাধ। এমন কার্যকলাপ প্রমাণিত হলে আপনার অ্যাকাউন্ট বাতিলসহ আইনানুগ ব্যবস্থা গ্রহণ করা হবে।
        </p>
        <p className="mt-5 text-sm font-bold text-white">কোর্সে ফিরে যেতে ডেভেলপার টুলস বন্ধ করে নিচের বাটনে ক্লিক করুন।</p>

        {stillOpen && <p className="mt-3 text-xs font-semibold text-red-400">ডেভেলপার টুলস এখনো খোলা আছে। আগে বন্ধ করুন।</p>}

        <button
          type="button"
          onClick={handleReturn}
          className="mt-6 rounded-xl bg-cyan-400 px-6 py-3 text-sm font-bold text-slate-900 shadow-lg shadow-cyan-500/20 transition hover:bg-cyan-300 active:scale-95"
        >
          কোর্সে ফিরে যান
        </button>
      </div>
    </div>
  )
}
