import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAuth } from '../context/AuthProvider'
import { errorMessage, supabase } from '../lib/supabase'
import { Logo } from '../components/AppLayout'
import { Button, buttonClass, Field, inputClass, PageLoader } from '../components/ui'
import { useToast } from '../context/ToastProvider'

export default function ResetPassword() {
  const { user, loading, clearRecovering } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (loading) return <PageLoader />

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (password !== confirm) {
      setError('Passwords do not match.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const { error } = await supabase.auth.updateUser({ password })
      if (error) throw error
      clearRecovering()
      toast.success('Password updated.')
      navigate('/', { replace: true })
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        <Logo className="mb-10" />
        {!user ? (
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
            <p className="mt-1 text-sm text-zinc-500">For {user.email}</p>
            <form onSubmit={submit} className="mt-8 space-y-4">
              <Field label="New password" hint="At least 8 characters.">
                {(id) => (
                  <input id={id} type="password" autoComplete="new-password" required minLength={8}
                    value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
                )}
              </Field>
              <Field label="Confirm password">
                {(id) => (
                  <input id={id} type="password" autoComplete="new-password" required minLength={8}
                    value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputClass} />
                )}
              </Field>
              {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
              <Button type="submit" loading={busy} className="w-full">
                Update password
              </Button>
            </form>
          </>
        )}
      </div>
    </div>
  )
}
