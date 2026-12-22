import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

export const supabaseConfigured = Boolean(url && key)

// ---------------------------------------------------------------------------
// Sign-in is Better Auth (worker/auth.ts). The Worker turns the Better Auth session into a
// short-lived Supabase token (GET /api/supabase-token), and every query below sends it, so
// Row Level Security (auth.uid() = the user's id) works as before. Signed out → the public key only.
// ---------------------------------------------------------------------------

let cached: { token: string; expiresAt: number } | null = null
let inflight: Promise<string | null> | null = null

async function fetchToken(): Promise<string | null> {
  const res = await fetch('/api/supabase-token', { credentials: 'same-origin', cache: 'no-store' })
  if (res.status === 401) {
    cached = null
    return null
  }
  if (!res.ok) throw new Error('Could not reach the sign-in service. Please try again.')
  const body = (await res.json()) as { token: string; expiresAt: number }
  cached = body
  return body.token
}

/** The current user's Supabase token, refreshed a minute before it expires; null when signed out. */
export async function getSupabaseToken(): Promise<string | null> {
  if (cached && cached.expiresAt - 60 > Date.now() / 1000) return cached.token
  inflight ??= fetchToken().finally(() => {
    inflight = null
  })
  return inflight
}

/** Forget the cached token (sign-in, sign-out, or a different user). */
export function clearSupabaseToken(): void {
  cached = null
  inflight = null
}

export const supabase = createClient(url ?? 'http://localhost', key ?? 'missing-key', {
  accessToken: getSupabaseToken,
})

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  if (err && typeof err === 'object' && 'message' in err) return String((err as { message: unknown }).message)
  return 'Something went wrong. Please try again.'
}
