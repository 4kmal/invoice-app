import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'

export type ThemeChoice = 'system' | 'light' | 'dark'

export interface Appearance {
  theme: ThemeChoice
  animateLogo: boolean
}

/** Saved per device. index.html reads the same key before React loads, so there's no light flash. */
const STORAGE_KEY = 'invoice-app:appearance'
const DEFAULTS: Appearance = { theme: 'system', animateLogo: true }
const THEME_COLOR = { light: '#ffffff', dark: '#1a1a1d' }

function readStored(): Appearance {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<Appearance>
    return {
      theme: raw.theme === 'light' || raw.theme === 'dark' ? raw.theme : 'system',
      animateLogo: raw.animateLogo !== false,
    }
  } catch {
    return DEFAULTS
  }
}

function darkQuery(): MediaQueryList | null {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)')
  } catch {
    return null
  }
}

interface ThemeContextValue {
  appearance: Appearance
  /** The theme actually shown (System resolved to light or dark). */
  resolved: 'light' | 'dark'
  setAppearance: (patch: Partial<Appearance>) => void
  /** Flip between light and dark (leaves System). */
  toggle: () => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [appearance, setState] = useState<Appearance>(readStored)
  const [systemDark, setSystemDark] = useState(() => darkQuery()?.matches ?? false)

  // Follow the OS setting live, and keep other open tabs in sync.
  useEffect(() => {
    const mq = darkQuery()
    const onScheme = (e: MediaQueryListEvent) => setSystemDark(e.matches)
    const onStorage = (e: StorageEvent) => e.key === STORAGE_KEY && setState(readStored())
    mq?.addEventListener('change', onScheme)
    window.addEventListener('storage', onStorage)
    return () => {
      mq?.removeEventListener('change', onScheme)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  const resolved = appearance.theme === 'system' ? (systemDark ? 'dark' : 'light') : appearance.theme

  useLayoutEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', resolved === 'dark')
    root.classList.toggle('no-logo-anim', !appearance.animateLogo)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[resolved])
  }, [resolved, appearance.animateLogo])

  const setAppearance = useCallback((patch: Partial<Appearance>) => {
    setState((prev) => {
      const next = { ...prev, ...patch }
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      } catch {
        // Private mode / storage blocked: the choice still applies until reload.
      }
      return next
    })
  }, [])

  const toggle = useCallback(() => setAppearance({ theme: resolved === 'dark' ? 'light' : 'dark' }), [resolved, setAppearance])

  const value = useMemo(() => ({ appearance, resolved, setAppearance, toggle }), [appearance, resolved, setAppearance, toggle])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider')
  return ctx
}
