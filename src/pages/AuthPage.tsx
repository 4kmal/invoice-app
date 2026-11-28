import { useState, type FormEvent } from 'react'
import { Navigate, useLocation } from 'react-router'
import { CheckCircle2, FileText, Receipt, Users } from 'lucide-react'
import { useAuth } from '../context/AuthProvider'
import { errorMessage, supabase } from '../lib/supabase'
import { Logo, ThemeToggle } from '../components/AppLayout'
import { SambalLogo } from '../components/SambalLogo'
import { Button, Field, inputClass, PageLoader, PasswordInput } from '../components/ui'

type Mode = 'signin' | 'signup' | 'forgot'

const COPY: Record<Mode, { title: string; subtitle: string; cta: string }> = {
  signin: { title: 'Welcome back', subtitle: 'Sign in to manage your invoices.', cta: 'Sign in' },
  signup: { title: 'Create your account', subtitle: 'Free and takes a few seconds.', cta: 'Create account' },
  forgot: { title: 'Reset your password', subtitle: "We'll email you a link to set a new one.", cta: 'Send reset link' },
}

export default function AuthPage() {
  const { user, loading } = useAuth()
  const location = useLocation()
  const [mode, setMode] = useState<Mode>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  if (loading) return <PageLoader />
  if (user) {
    const from = (location.state as { from?: string } | null)?.from
    return <Navigate to={from && from !== '/login' ? from : '/'} replace />
  }

  function switchMode(next: Mode) {
    setMode(next)
    setError(null)
    setNotice(null)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
      } else if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin },
        })
        if (error) throw error
        if (!data.session) {
          setNotice('Almost there! Check your inbox for a confirmation link, then sign in.')
          setMode('signin')
        }
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/reset-password`,
        })
        if (error) throw error
        setNotice('If an account exists for that email, a reset link is on its way.')
      }
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const copy = COPY[mode]

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-indigo-600 p-12 text-white/90 lg:flex lg:flex-col lg:justify-between">
        <div
          className="absolute inset-0 opacity-30"
          style={{ backgroundImage: 'radial-gradient(circle at 20% 20%, #a5b4fc 0, transparent 40%), radial-gradient(circle at 80% 70%, #312e81 0, transparent 45%)' }}
        />
        <div className="relative flex items-center gap-2 text-lg font-semibold text-white">
          <span className="flex size-10 items-center justify-center rounded-lg bg-white/15">
            <SambalLogo className="size-8" />
          </span>
          Invoice App
        </div>
        <div className="relative max-w-md">
          <h2 className="text-3xl font-semibold tracking-tight text-white">Get paid for your work, without the paperwork.</h2>
          <ul className="mt-8 space-y-4 text-sm">
            {[
              { icon: FileText, text: 'Professional invoices with your logo, tax and discounts' },
              { icon: Receipt, text: 'Turn paid invoices into receipts in one click' },
              { icon: Users, text: 'Keep a client address book and track who still owes you' },
              { icon: CheckCircle2, text: 'Print or download crisp PDFs to send to clients' },
            ].map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-start gap-3">
                <Icon className="mt-0.5 size-4 shrink-0 text-white/70" />
                {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-white/70">Built for freelancers.</p>
      </div>

      <div className="relative flex items-center justify-center px-4 py-12 sm:px-8">
        <ThemeToggle className="absolute top-4 right-4" />
        <div className="w-full max-w-sm">
          <Logo className="mb-10 lg:hidden" />
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">{copy.title}</h1>
          <p className="mt-1 text-sm text-zinc-500">{copy.subtitle}</p>

          <form onSubmit={submit} className="mt-8 space-y-4">
            <Field label="Email">
              {(id) => (
                <input
                  id={id}
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputClass}
                  placeholder="you@example.com"
                />
              )}
            </Field>
            {mode !== 'forgot' && (
              <Field label="Password" hint={mode === 'signup' ? 'At least 8 characters.' : undefined}>
                {(id) => (
                  <PasswordInput
                    id={id}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    required
                    minLength={mode === 'signup' ? 8 : undefined}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={inputClass}
                  />
                )}
              </Field>
            )}

            {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            {notice && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{notice}</p>}

            <Button type="submit" loading={busy} className="w-full">
              {copy.cta}
            </Button>
          </form>

          <div className="mt-6 space-y-2 text-center text-sm text-zinc-500">
            {mode === 'signin' && (
              <>
                <p>
                  <button onClick={() => switchMode('forgot')} className="font-medium text-indigo-600 hover:text-indigo-500">
                    Forgot your password?
                  </button>
                </p>
                <p>
                  No account yet?{' '}
                  <button onClick={() => switchMode('signup')} className="font-medium text-indigo-600 hover:text-indigo-500">
                    Create one
                  </button>
                </p>
              </>
            )}
            {mode !== 'signin' && (
              <p>
                <button onClick={() => switchMode('signin')} className="font-medium text-indigo-600 hover:text-indigo-500">
                  Back to sign in
                </button>
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
