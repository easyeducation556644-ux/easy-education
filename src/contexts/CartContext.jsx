// Holds the one course the student chose to buy, so /checkout can read it (also after a sign-in
// redirect or a refresh). There is no shopping cart: choosing another course replaces this one.
import { createContext, useContext, useState, useEffect } from "react"

const CartContext = createContext({})

export const useCart = () => {
  const context = useContext(CartContext)
  if (!context) {
    throw new Error("useCart must be used within CartProvider")
  }
  return context
}

export function CartProvider({ children }) {
  const [cartItems, setCartItems] = useState([])
  const [isLoaded, setIsLoaded] = useState(false)

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("cart") || "[]")
      setCartItems(Array.isArray(saved) ? saved.slice(-1) : [])
    } catch (error) {
      console.error("Error loading checkout course:", error)
    }
    setIsLoaded(true)
  }, [])

  useEffect(() => {
    if (!isLoaded) return
    localStorage.setItem("cart", JSON.stringify(cartItems))
  }, [cartItems, isLoaded])

  const setCartItem = (course) => setCartItems([course])
  const clearCart = () => setCartItems([])
  const getTotal = () => cartItems.reduce((total, item) => total + (item.price || 0), 0)

  return (
    <CartContext.Provider value={{ cartItems, setCartItem, clearCart, getTotal, isLoaded }}>
      {children}
    </CartContext.Provider>
  )
}
