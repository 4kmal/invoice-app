import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthProvider'
import { supabase } from './supabase'

const KEY = 'idea-bank:'
const checks = new Map<string, Promise<boolean>>()

function remembered(userId: string | undefined): boolean {
  try {
    return !!userId && localStorage.getItem(KEY + userId) === '1'
  } catch {
    return false
  }
}

/** Row Level Security returns the tabs to their owner only; everyone else gets none, or no such table. */
async function ask(userId: string): Promise<boolean> {
  const { data, error } = await supabase.from('tabcard').select('type').limit(1)
  // PGRST205 / 42P01: a project without the tables. Anything else (offline): keep what we knew.
  if (error && !['PGRST205', '42P01', '42501'].includes(error.code)) {
    checks.delete(userId)
    return remembered(userId)
  }
  const has = !!data?.length
  try {
    if (has) localStorage.setItem(KEY + userId, '1')
    else localStorage.removeItem(KEY + userId)
  } catch {
    /* storage unavailable: asked again next time */
  }
  return has
}

/** Asked once per visit. */
export function hasIdeaBank(userId: string): Promise<boolean> {
  if (!checks.has(userId)) checks.set(userId, ask(userId))
  return checks.get(userId)!
}

/** Whether the signed-in user has an idea bank: true, false, or null while it's being checked the first time. */
export function useIdeaBank(): boolean | null {
  const userId = useAuth().user?.id
  const [has, setHas] = useState<boolean | null>(() => remembered(userId) || null)

  useEffect(() => {
    setHas(remembered(userId) || null)
    if (!userId) return
    let active = true
    void hasIdeaBank(userId).then((v) => active && setHas(v))
    return () => {
      active = false
    }
  }, [userId])

  return has
}
