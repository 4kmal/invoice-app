import type { ReactNode } from 'react'
import { NavLink, Link, Outlet, Navigate, useLocation } from 'react-router'
import { LayoutDashboard, FileText, Users, Settings, Plus, LogOut, ChartColumn, Moon, Sun } from 'lucide-react'
import { useAuth } from '../context/AuthProvider'
import { useProfile } from '../context/ProfileProvider'
import { useTheme } from '../context/ThemeProvider'
import { SambalLogo } from './SambalLogo'
import { GlobalShortcuts } from './Shortcuts'
import { buttonClass, cx, ErrorBox, PageLoader } from './ui'

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/invoices', label: 'Invoices', icon: FileText, end: false },
  { to: '/insights', label: 'Insights', icon: ChartColumn, end: false },
  { to: '/clients', label: 'Clients', icon: Users, end: false },
  { to: '/settings', label: 'Settings', icon: Settings, end: false },
]

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cx('flex items-center gap-2 font-semibold tracking-tight text-zinc-900', className)}>
      <SambalLogo className="size-8" />
      Invoice App
    </span>
  )
}

/** Quick light/dark switch (the full choice, incl. System, is in Settings → Appearance). */
export function ThemeToggle({ className }: { className?: string }) {
  const { resolved, toggle } = useTheme()
  const label = resolved === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
  return (
    <button
      type="button"
      onClick={toggle}
      title={label}
      aria-label={label}
      className={cx('flex size-9 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 pointer-coarse:size-11', className)}
    >
      {resolved === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  )
}

/**
 * Signed-in shell: sidebar on desktop, top bar + bottom tabs on phones.
 * Signed out, `/` shows `signedOutHome` (the public landing page); any other page goes to /login.
 */
export function AppLayout({ signedOutHome }: { signedOutHome?: ReactNode }) {
  const { user, loading, signOut } = useAuth()
  const { profile, error, reload } = useProfile()
  const location = useLocation()

  if (loading) return <PageLoader />
  if (!user) {
    if (location.pathname === '/' && signedOutHome) return signedOutHome
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }

  return (
    <div className="min-h-dvh bg-zinc-50 print:bg-white">
      <GlobalShortcuts />
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col border-r border-zinc-200 bg-surface px-4 py-5 lg:flex print:hidden">
        <Link to="/" className="px-2">
          <Logo />
        </Link>
        <Link to="/invoices/new" className={buttonClass('primary', 'md', 'mt-6 w-full')}>
          <Plus className="size-4" /> New invoice
        </Link>
        <nav className="mt-6 flex flex-1 flex-col gap-1">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cx(
                  'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors pointer-coarse:min-h-11',
                  isActive ? 'bg-indigo-50 text-indigo-700' : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900',
                )
              }
            >
              <Icon className="size-4" />
              {label}
            </NavLink>
          ))}
        </nav>
        <p className="px-2 pb-3 text-xs text-zinc-400">
          Press <kbd className="rounded bg-zinc-100 px-1 font-mono ring-1 ring-zinc-200 ring-inset">?</kbd> for shortcuts
        </p>
        <div className="border-t border-zinc-100 pt-4">
          <p className="truncate px-2 text-xs text-zinc-500" title={user.email}>
            {user.email}
          </p>
          <div className="mt-2 flex items-center gap-1">
            <button
              onClick={() => void signOut()}
              className="flex flex-1 items-center gap-3 rounded-lg px-2 py-2 text-sm text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 pointer-coarse:min-h-11"
            >
              <LogOut className="size-4" /> Sign out
            </button>
            <ThemeToggle />
          </div>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-zinc-200 bg-surface/90 px-4 backdrop-blur lg:hidden print:hidden">
        <Link to="/">
          <Logo />
        </Link>
        <div className="flex items-center gap-1">
          <ThemeToggle />
          <Link to="/invoices/new" className={buttonClass('primary', 'sm')}>
            <Plus className="size-4" /> New
          </Link>
        </div>
      </header>

      <main className="px-4 pt-6 pb-28 sm:px-6 lg:ml-60 lg:px-10 lg:pt-10 lg:pb-12 print:m-0 print:p-0">
        <div className="mx-auto max-w-6xl print:max-w-none">
          {error ? (
            <ErrorBox message={error} onRetry={() => void reload()} />
          ) : profile ? (
            <Outlet />
          ) : (
            <PageLoader />
          )}
        </div>
      </main>

      {/* Mobile bottom tabs */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-zinc-200 bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden">
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              cx(
                'flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium',
                isActive ? 'text-indigo-600' : 'text-zinc-500',
              )
            }
          >
            <Icon className="size-5" />
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
