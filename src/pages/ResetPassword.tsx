import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { authClient, authErrorMessage } from '../lib/authClient'
import { Logo } from '../components/AppLayout'
import { Button, buttonClass, Field, inputClass, PasswordInput } from '../components/ui'
import { useToast } from '../context/ToastProvider'

/** Landing page of the reset email: Better Auth checks the link, then sends people here with ?token=… (or ?error=…). */
export default function ResetPassword() {
  const [params] = useSearchParams()
  const token = params.get('token')
  const linkError = params.get('error')
  const navigate = useNavigate()
  const toast = useToast()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!token) return
    if (password !== confirm) {
      setError('Passwords do not match.')
      return
    }
    setBusy(true)
    setError(null)
    const { error } = await authClient.resetPassword({ newPassword: password, token })
    setBusy(false)
    if (error) {
      setError(authErrorMessage(error))
      return
    }
    toast.success('Password updated. Sign in with your new password.')
    navigate('/login', { replace: true })
  }

  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        <Logo className="mb-10" />
        {!token || linkError ? (
          <>
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">Link expired</h1>
            <p className="mt-2 text-sm text-zinc-500">
              This password reset link is invalid or has expired. Request a new one from the sign-in page.
            </p>
            <Link to="/login" className={buttonClass('primary', 'md', 'mt-6 w-full')}>
              Back to sign in
            </Link>
          </>
        ) : (
          <>
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">Choose a new password</h1>
            <p className="mt-1 text-sm text-zinc-500">You’ll sign in with it next time.</p>
            <form onSubmit={submit} className="mt-8 space-y-4">
              <Field label="New password" hint="At least 8 characters.">
                {(id) => (
                  <PasswordInput id={id} autoComplete="new-password" required minLength={8}
                    value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
                )}
              </Field>
              <Field label="Confirm password">
                {(id) => (
                  <PasswordInput id={id} autoComplete="new-password" required minLength={8}
                    value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputClass} />
                )}
              </Field>
              {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
              <Button type="submit" loading={busy} className="w-full">
                {busy ? 'Updating password…' : 'Update password'}
              </Button>
            </form>
          </>
        )}
      </div>
    </div>
  )
}
