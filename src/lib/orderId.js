import { doc, runTransaction } from "firebase/firestore"
import { db } from "./firebase"

// Same sequence the server uses (settings/orderCounter), for payments approved from the admin panel.
export async function allocateOrderId() {
  const counterRef = doc(db, "settings", "orderCounter")
  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(counterRef)
    const serial = Math.max(1, Number(snapshot.exists() ? snapshot.data().next : 1) || 1)
    transaction.set(counterRef, { next: serial + 1 }, { merge: true })
    return { orderSerial: serial, orderId: `EE${String(serial).padStart(9, "0")}` }
  })
}
