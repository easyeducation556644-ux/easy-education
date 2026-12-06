import { useEffect, useState } from "react"
import { collection, getDocs, query, where } from "firebase/firestore"
import { db } from "./firebase"

// Public on/off switches managed in Admin → Settings → Features.
const DEFAULTS = { communityEnabled: true, announcementsEnabled: true, problemBoxEnabled: true }
let cached = null
let pending = null

function load() {
  if (cached) return Promise.resolve(cached)
  if (!pending) {
    pending = getDocs(query(collection(db, "settings"), where("type", "==", "general")))
      .then((snapshot) => {
        const data = snapshot.empty ? {} : snapshot.docs[0].data()
        cached = {
          communityEnabled: data.communityEnabled !== false,
          announcementsEnabled: data.announcementsEnabled !== false,
          problemBoxEnabled: data.problemBoxEnabled !== false,
        }
        return cached
      })
      .catch(() => DEFAULTS)
      .finally(() => { pending = null })
  }
  return pending
}

export function useSiteFeatures() {
  const [features, setFeatures] = useState(cached || DEFAULTS)
  useEffect(() => {
    let active = true
    load().then((value) => { if (active) setFeatures(value) })
    return () => { active = false }
  }, [])
  return features
}
