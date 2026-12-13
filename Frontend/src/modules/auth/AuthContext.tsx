import { createContext, useContext, useState, type ReactNode } from 'react'
import type { AuthUser } from '../../api/api'

type Context = {
  user: AuthUser | null
  login: (user: AuthUser, token?: string) => void
  updateUser: (partial: Partial<AuthUser>) => void
  logout: () => void
}

const AuthContext = createContext<Context | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(() => {
    try {
      return JSON.parse(localStorage.getItem('bolfitness_user') ?? 'null')
    } catch {
      return null
    }
  })

  const login = (nextUser: AuthUser, token?: string) => {
    setUser(nextUser)
    localStorage.setItem('bolfitness_user', JSON.stringify(nextUser))
    if (token) localStorage.setItem('bolfitness_token', token)
  }

  const updateUser = (partial: Partial<AuthUser>) => {
    setUser((prev) => {
      if (!prev) return null
      const updated = { ...prev, ...partial }
      localStorage.setItem('bolfitness_user', JSON.stringify(updated))
      return updated
    })
  }

  const logout = () => {
    setUser(null)
    localStorage.removeItem('bolfitness_user')
    localStorage.removeItem('bolfitness_token')
    // El carrito de reserva es del cliente: no debe sobrevivir al cierre de sesión.
    localStorage.removeItem('bolfitness_cart')
  }

  return (
    <AuthContext.Provider value={{ user, login, updateUser, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('AuthProvider requerido')
  return context
}
