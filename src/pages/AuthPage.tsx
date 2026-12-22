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
  const [googleBusy, setGoogleBusy] = useState(false)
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

  // Google sign-in: Supabase redirects to Google and back here; detectSessionInUrl
  // picks up the session. Signing in with the same verified email as an existing
  // password account links to that account rather than creating a new one.
  async function signInWithGoogle() {
    setGoogleBusy(true)
    setError(null)
    setNotice(null)
    const from = (location.state as { from?: string } | null)?.from
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}${from && from !== '/login' ? from : '/'}` },
    })
    if (error) {
      setError(errorMessage(error))
      setGoogleBusy(false)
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

          {mode !== 'forgot' && (
            <>
              <Button variant="secondary" loading={googleBusy} onClick={signInWithGoogle} className="mt-8 w-full">
                {!googleBusy && <GoogleIcon />}
                Continue with Google
              </Button>
              <div className="mt-6 flex items-center gap-3 text-xs text-zinc-400">
                <span className="h-px flex-1 bg-zinc-200" />
                or with email
                <span className="h-px flex-1 bg-zinc-200" />
              </div>
            </>
          )}

          <form onSubmit={submit} className={mode === 'forgot' ? 'mt-8 space-y-4' : 'mt-6 space-y-4'}>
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

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true">
      <path fill="#4285F4" d="M23.52 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.81z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.9l-3.88-3.01c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.11A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.29 14.29A7.2 7.2 0 0 1 4.91 12c0-.8.14-1.57.38-2.29V6.6H1.28a12 12 0 0 0 0 10.8l4.01-3.11z" />
      <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.6l4.01 3.11C6.23 6.88 8.88 4.77 12 4.77z" />
    </svg>
  )
}
