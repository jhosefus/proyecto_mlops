import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { reservasApi, type Reserva } from '../../api/api'
import { getFriendlyErrorMessage } from '../../api/errorHandler'

/** Producto dentro del carrito de reserva (cliente). */
export type CartItem = {
  id_producto: number
  nombre: string
  precio: number
  url_imagen?: string | null
  cantidad: number
  /** Stock máximo del producto (unidades disponibles) para topar la cantidad. */
  stock?: number
}

export type CartProduct = {
  id_producto: number
  nombre: string
  precio: number
  url_imagen?: string | null
  stock?: number
}

/** Máximo de unidades (suma de cantidades) que puede tener una reserva. */
const CART_MAX_UNITS = 10

type CartContextValue = {
  items: CartItem[]
  /** Total de unidades (suma de cantidades). */
  count: number
  total: number
  /** Unidades que aún se pueden añadir hasta el tope `CART_MAX_UNITS`. */
  remaining: number
  maxUnits: number
  isOpen: boolean
  /** Última reserva confirmada (para mostrar el código). */
  lastReserva: Reserva | null
  error: string
  submitting: boolean
  open: () => void
  close: () => void
  add: (product: CartProduct, cantidad?: number) => void
  remove: (idProducto: number) => void
  setQuantity: (idProducto: number, cantidad: number) => void
  clear: () => void
  dismissReserva: () => void
  confirm: () => Promise<void>
}

const STORAGE_KEY = 'bolfitness_cart'
const CartContext = createContext<CartContextValue | undefined>(undefined)

function loadCart(): CartItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((i) => i && i.id_producto) : []
  } catch {
    return []
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>(loadCart)
  const [isOpen, setIsOpen] = useState(false)
  const [lastReserva, setLastReserva] = useState<Reserva | null>(null)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  // Persistir el carrito para no perderlo al recargar o cambiar de página.
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
    } catch {
      /* almacenamiento no disponible: el carrito sigue en memoria */
    }
  }, [items])

  const add = useCallback((product: CartProduct, cantidad = 1) => {
    setItems((prev) => {
      const totalActual = prev.reduce((sum, i) => sum + i.cantidad, 0)
      const restante = CART_MAX_UNITS - totalActual
      if (restante <= 0) return prev
      const existing = prev.find((i) => i.id_producto === product.id_producto)
      // No superar el stock del producto ni el tope global de la reserva.
      const stock = product.stock ?? existing?.stock ?? Number.POSITIVE_INFINITY
      const yaTengo = existing?.cantidad ?? 0
      const aAgregar = Math.max(0, Math.min(cantidad, restante, stock - yaTengo))
      if (aAgregar <= 0) return prev
      if (existing) {
        return prev.map((i) =>
          i.id_producto === product.id_producto ? { ...i, cantidad: i.cantidad + aAgregar } : i,
        )
      }
      return [...prev, { ...product, cantidad: aAgregar }]
    })
  }, [])

  const remove = useCallback((idProducto: number) => {
    setItems((prev) => prev.filter((i) => i.id_producto !== idProducto))
  }, [])

  const setQuantity = useCallback((idProducto: number, cantidad: number) => {
    setItems((prev) => {
      const item = prev.find((i) => i.id_producto === idProducto)
      if (!item) return prev
      const otrasUnidades = prev
        .filter((i) => i.id_producto !== idProducto)
        .reduce((sum, i) => sum + i.cantidad, 0)
      const restante = CART_MAX_UNITS - otrasUnidades
      const stock = item.stock ?? Number.POSITIVE_INFINITY
      const nueva = Math.max(0, Math.min(cantidad, restante, stock))
      return prev
        .map((i) => (i.id_producto === idProducto ? { ...i, cantidad: nueva } : i))
        .filter((i) => i.cantidad > 0)
    })
  }, [])

  const clear = useCallback(() => setItems([]), [])

  const confirm = useCallback(async () => {
    if (items.length === 0) return
    setSubmitting(true)
    setError('')
    try {
      const response = await reservasApi.createCart({
        items: items.map((i) => ({ product_id: i.id_producto, cantidad: i.cantidad })),
      })
      setLastReserva(response.data.reserva)
      setItems([])
      setIsOpen(false)
    } catch (err: unknown) {
      setError(getFriendlyErrorMessage(err, 'No se pudo confirmar la reserva.'))
    } finally {
      setSubmitting(false)
    }
  }, [items])

  const value = useMemo<CartContextValue>(() => {
    const count = items.reduce((sum, i) => sum + i.cantidad, 0)
    const total = items.reduce((sum, i) => sum + i.cantidad * i.precio, 0)
    return {
      items,
      count,
      total,
      remaining: Math.max(0, CART_MAX_UNITS - count),
      maxUnits: CART_MAX_UNITS,
      isOpen,
      lastReserva,
      error,
      submitting,
      open: () => setIsOpen(true),
      close: () => setIsOpen(false),
      add,
      remove,
      setQuantity,
      clear,
      dismissReserva: () => setLastReserva(null),
      confirm,
    }
  }, [items, isOpen, lastReserva, error, submitting, add, remove, setQuantity, clear, confirm])

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}

export function useCart() {
  const context = useContext(CartContext)
  if (!context) throw new Error('CartProvider requerido')
  return context
}
