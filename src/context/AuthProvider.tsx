import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import { authClient } from '../lib/authClient'
import { clearSupabaseToken } from '../lib/supabase'

export interface AuthUser {
  id: string
  email: string
  name: string
  image?: string | null
  emailVerified: boolean
}

interface AuthState {
  user: AuthUser | null
  loading: boolean
  /** Re-read the session (after signing in or out without a page load). */
  refresh: () => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const { data, isPending, refetch } = authClient.useSession()
  const user: AuthUser | null = data?.user
    ? {
        id: data.user.id,
        email: data.user.email,
        name: data.user.name,
        image: data.user.image,
        emailVerified: data.user.emailVerified,
      }
    : null

  // A different user (or none) means the cached Supabase token belongs to someone else.
  const lastUserId = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    if (isPending) return
    const id = user?.id ?? null
    if (lastUserId.current !== undefined && lastUserId.current !== id) clearSupabaseToken()
    lastUserId.current = id
  }, [user?.id, isPending])

  const value: AuthState = {
    user,
    loading: isPending,
    refresh: async () => {
      clearSupabaseToken()
      await refetch()
    },
    signOut: async () => {
      await authClient.signOut()
      clearSupabaseToken()
      await refetch()
    },
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}
