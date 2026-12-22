import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { fetchProfile, prefetchInvoices } from '../lib/api'
import { errorMessage } from '../lib/supabase'
import type { BusinessProfile } from '../lib/types'
import { useAuth } from './AuthProvider'

interface ProfileState {
  profile: BusinessProfile | null
  error: string | null
  setProfile: (p: BusinessProfile) => void
  reload: () => Promise<void>
}

const ProfileContext = createContext<ProfileState | null>(null)

export function ProfileProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const userId = user?.id
  const [profile, setProfile] = useState<BusinessProfile | null>(null)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    if (!userId) {
      setProfile(null)
      return
    }
    setError(null)
    try {
      setProfile(await fetchProfile(userId))
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [userId])

  // New user: fetch the invoice list alongside the profile (pages then get it without waiting).
  useEffect(() => {
    if (userId) prefetchInvoices()
    void reload()
  }, [reload, userId])

  return (
    <ProfileContext.Provider value={{ profile, error, setProfile, reload }}>{children}</ProfileContext.Provider>
  )
}

export function useProfile(): ProfileState {
  const ctx = useContext(ProfileContext)
  if (!ctx) throw new Error('useProfile must be used inside <ProfileProvider>')
  return ctx
}

/** For pages rendered inside <AppLayout>, which waits for the profile to load. */
export function useLoadedProfile(): BusinessProfile {
  const { profile } = useProfile()
  if (!profile) throw new Error('Profile not loaded yet')
  return profile
}
