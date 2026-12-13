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
  const [isOpen, setIsOpen] = useState(false)
  const [isLoaded, setIsLoaded] = useState(false)

  useEffect(() => {
    const stored = localStorage.getItem("cart")
    if (stored) {
      try {
        // The cart holds one course at a time; keep only the latest if an old cart has several.
        const saved = JSON.parse(stored)
        setCartItems(Array.isArray(saved) ? saved.slice(-1) : [])
      } catch (error) {
        console.error("Error loading cart:", error)
      }
    }
    setIsLoaded(true)
  }, [])

  useEffect(() => {
    localStorage.setItem("cart", JSON.stringify(cartItems))
  }, [cartItems])

  const addToCart = (course) => {
    const exists = cartItems.find((item) => item.id === course.id)
    if (exists && cartItems.length === 1) {
      return false
    }
    // One course per order: choosing another course replaces the one in the cart.
    setCartItems([course])
    return true
  }

  const removeFromCart = (courseId) => {
    setCartItems(cartItems.filter((item) => item.id !== courseId))
  }

  const setCartItem = (course) => {
    setCartItems([course])
  }

  const clearCart = () => {
    setCartItems([])
  }

  const getTotal = () => {
    return cartItems.reduce((total, item) => total + (item.price || 0), 0)
  }

  const openCart = () => setIsOpen(true)
  const closeCart = () => setIsOpen(false)

  const value = {
    cartItems,
    addToCart,
    setCartItem,
    removeFromCart,
    clearCart,
    getTotal,
    isOpen,
    openCart,
    closeCart,
    isLoaded,
  }

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}
