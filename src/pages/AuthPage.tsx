import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useSearchParams } from 'react-router'
import { ArrowLeft, BellRing, FileText, Link2, Receipt, Repeat } from 'lucide-react'
import { useAuth } from '../context/AuthProvider'
import { authClient, authErrorMessage } from '../lib/authClient'
import { Logo, ThemeToggle } from '../components/AppLayout'
import { SambalLogo } from '../components/SambalLogo'
import { Button, cx, Field, inputClass, PageLoader, PasswordInput, touchTarget } from '../components/ui'

type Mode = 'signin' | 'signup' | 'forgot'

const COPY: Record<Mode, { title: string; subtitle: string; cta: string; busy: string }> = {
  signin: { title: 'Welcome back', subtitle: 'Sign in to manage your invoices.', cta: 'Sign in', busy: 'Signing in…' },
  signup: { title: 'Create your account', subtitle: 'Free and takes a few seconds.', cta: 'Create account', busy: 'Creating account…' },
  forgot: { title: 'Reset your password', subtitle: "We'll email you a link to set a new one.", cta: 'Send reset link', busy: 'Sending link…' },
}

/** ?error=… that Better Auth adds when a Google sign-in comes back unsuccessful. */
function oauthErrorText(code: string | null): string | null {
  if (!code) return null
  if (code === 'access_denied') return 'Google sign-in was cancelled.'
  if (code === 'account_not_linked') return 'This Google account can’t be linked. Sign in with your password instead.'
  return 'Google sign-in didn’t work. Please try again.'
}

export default function AuthPage() {
  const { user, loading, refresh } = useAuth()
  const location = useLocation()
  const [params] = useSearchParams()
  // /login?mode=signup opens straight on "Create account" (the landing page links here).
  const [mode, setMode] = useState<Mode>(params.get('mode') === 'signup' ? 'signup' : 'signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [googleBusy, setGoogleBusy] = useState(false)
  const [error, setError] = useState<string | null>(() => oauthErrorText(params.get('error')))
  const [notice, setNotice] = useState<string | null>(null)

  const from = (location.state as { from?: string } | null)?.from
  const destination = from && from !== '/login' ? from : '/'

  if (loading) return <PageLoader />
  if (user) return <Navigate to={destination} replace />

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
    const origin = window.location.origin
    try {
      if (mode === 'signin') {
        const { error } = await authClient.signIn.email({ email, password })
        if (error) return setError(authErrorMessage(error))
        await refresh()
      } else if (mode === 'signup') {
        const { error } = await authClient.signUp.email({
          email,
          password,
          name: email.split('@')[0],
          callbackURL: `${origin}/`,
        })
        if (error) return setError(authErrorMessage(error))
        setNotice(`Almost there! We sent a confirmation link to ${email}. Open it to finish signing up.`)
        setPassword('')
        setMode('signin')
      } else {
        const { error } = await authClient.requestPasswordReset({ email, redirectTo: `${origin}/reset-password` })
        if (error) return setError(authErrorMessage(error))
        setNotice('If an account exists for that email, a reset link is on its way.')
      }
    } finally {
      setBusy(false)
    }
  }

  // Google: Better Auth (this app's own /api/auth) sends people to Google and back, so Google's
  // screen names this site. A Google account with the same verified email links to the existing account.
  async function signInWithGoogle() {
    setGoogleBusy(true)
    setError(null)
    setNotice(null)
    const origin = window.location.origin
    const { error } = await authClient.signIn.social({
      provider: 'google',
      callbackURL: `${origin}${destination}`,
      errorCallbackURL: `${origin}/login`,
    })
    if (error) {
      setError(authErrorMessage(error))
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
        <Link to="/" className="relative flex items-center gap-2 self-start text-lg font-semibold text-white">
          <span className="flex size-10 items-center justify-center rounded-lg bg-white/15">
            <SambalLogo className="size-8" />
          </span>
          Invoice App
        </Link>
        <div className="relative max-w-md">
          <h2 className="text-3xl font-semibold tracking-tight text-white">Get paid for your work, without the paperwork.</h2>
          <ul className="mt-8 space-y-4 text-sm">
            {[
              { icon: FileText, text: 'Professional invoices and crisp PDFs with your logo, tax and discounts' },
              { icon: Link2, text: 'Share a private link: clients view and download, no sign-up needed' },
              { icon: Repeat, text: 'Recurring invoices for retainers, sent on schedule' },
              { icon: BellRing, text: 'Payment reminders for clients and Telegram alerts for you' },
              { icon: Receipt, text: 'Mark it paid and send a receipt in one click' },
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
          <Link to="/" className="mb-8 inline-flex items-center gap-1.5 text-sm text-zinc-500 hover:text-zinc-900 pointer-coarse:min-h-11">
            <ArrowLeft className="size-4" /> Back to home
          </Link>
          <Logo className="mb-10 lg:hidden" />
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">{copy.title}</h1>
          <p className="mt-1 text-sm text-zinc-500">{copy.subtitle}</p>

          {mode !== 'forgot' && (
            <>
              <Button
                variant="secondary"
                loading={googleBusy}
                disabled={busy}
                onClick={signInWithGoogle}
                className="mt-8 h-11 w-full rounded-full"
              >
                {!googleBusy && <GoogleIcon />}
                {googleBusy ? 'Redirecting to Google…' : 'Continue with Google'}
              </Button>
              <div className="mt-6 flex items-center gap-3 text-xs text-zinc-500">
                <span className="h-px flex-1 bg-zinc-200" />
                or continue with email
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

            {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            {notice && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{notice}</p>}

            <Button type="submit" loading={busy} disabled={googleBusy} className="h-11 w-full rounded-full">
              {busy ? copy.busy : copy.cta}
            </Button>
          </form>

          <div className="mt-6 space-y-2 text-center text-sm text-zinc-500">
            {mode === 'signin' && (
              <>
                <p>
                  <button onClick={() => switchMode('forgot')} className="font-medium text-indigo-600 hover:text-indigo-500 pointer-coarse:min-h-11 pointer-coarse:px-1">
                    Forgot your password?
                  </button>
                </p>
                <p>
                  No account yet?{' '}
                  <button onClick={() => switchMode('signup')} className="font-medium text-indigo-600 hover:text-indigo-500 pointer-coarse:min-h-11 pointer-coarse:px-1">
                    Create one
                  </button>
                </p>
              </>
            )}
            {mode !== 'signin' && (
              <p>
                <button onClick={() => switchMode('signin')} className="font-medium text-indigo-600 hover:text-indigo-500 pointer-coarse:min-h-11 pointer-coarse:px-1">
                  Back to sign in
                </button>
              </p>
            )}
          </div>

          {mode !== 'forgot' && (
            <p className="mt-8 text-center text-xs leading-relaxed text-zinc-500">
              By continuing you agree to our{' '}
              <Link to="/terms" className={cx("relative underline underline-offset-2 hover:text-zinc-900", touchTarget)}>Terms</Link> and{' '}
              <Link to="/privacy" className={cx("relative underline underline-offset-2 hover:text-zinc-900", touchTarget)}>Privacy Policy</Link>.
            </p>
          )}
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
