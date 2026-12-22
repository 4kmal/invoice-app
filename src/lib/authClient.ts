import { createAuthClient } from 'better-auth/react'

/** Better Auth runs in the Worker on this same origin (worker/auth.ts, /api/auth/*). */
export const authClient = createAuthClient({
  baseURL: typeof window === 'undefined' ? 'http://localhost:5173' : window.location.origin,
  basePath: '/api/auth',
})

/** Better Auth error → a sentence for the UI. */
export function authErrorMessage(error: { message?: string; code?: string; status?: number } | null | undefined): string {
  switch (error?.code) {
    case 'INVALID_EMAIL_OR_PASSWORD':
      return 'That email and password don’t match. Try again, or reset your password.'
    case 'EMAIL_NOT_VERIFIED':
      return 'Confirm your email first. We’ve sent you a new confirmation link.'
    case 'USER_ALREADY_EXISTS':
    case 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL':
      return 'An account with this email already exists. Sign in instead.'
    case 'PASSWORD_TOO_SHORT':
      return 'Use at least 8 characters.'
    case 'INVALID_PASSWORD':
      return 'Your current password is incorrect.'
    case 'INVALID_TOKEN':
      return 'This link is invalid or has expired. Request a new one.'
  }
  if (error?.status === 429) return 'Too many attempts. Wait a minute and try again.'
  return error?.message || 'Something went wrong. Please try again.'
}
