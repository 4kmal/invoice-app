import { SignJWT } from 'jose'
import { Pool } from 'pg'
import { createAuth } from './auth'
import { handleSend, sendQueuedEmails } from './clientEmail'
import type { Env } from './env'

const TOKEN_TTL_SECONDS = 60 * 60

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request)

    // Whether the app can email clients (Settings and the send dialog).
    if (url.pathname === '/api/email/status') return json({ configured: !!env.RESEND_API_KEY })

    // One connection per request (Hyperdrive pools the real ones); closed once the response is built.
    const pool = new Pool({ connectionString: env.DB.connectionString, max: 1 })
    try {
      const auth = createAuth(env, pool)

      if (url.pathname.startsWith('/api/auth/')) return await auth.handler(request)

      // A short-lived Supabase access token for the signed-in user: PostgREST checks it with the
      // project's JWT secret, so RLS (auth.uid() = sub) works exactly as it did with Supabase Auth.
      if (url.pathname === '/api/supabase-token' && request.method === 'GET') {
        const session = await auth.api.getSession({ headers: request.headers })
        if (!session) return json({ error: 'Not signed in' }, 401)
        const now = Math.floor(Date.now() / 1000)
        const exp = now + TOKEN_TTL_SECONDS
        const token = await new SignJWT({
          email: session.user.email,
          role: 'authenticated',
          aal: 'aal1',
          is_anonymous: false,
          session_id: session.session.id,
        })
          .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
          .setSubject(session.user.id)
          .setAudience('authenticated')
          .setIssuedAt(now)
          .setExpirationTime(exp)
          .sign(new TextEncoder().encode(env.SUPABASE_JWT_SECRET))
        return json({ token, expiresAt: exp })
      }

      if (url.pathname === '/api/email' && request.method === 'POST') {
        // Only from the app's own pages (on top of the SameSite session cookie).
        const origin = request.headers.get('Origin')
        if (origin !== url.origin && origin !== new URL(env.APP_URL).origin) return json({ error: 'Not allowed' }, 403)
        const session = await auth.api.getSession({ headers: request.headers })
        if (!session) return json({ error: 'You’ve been signed out. Sign in and try again.' }, 401)
        return await handleSend(request, env, pool, session.user)
      }

      return json({ error: 'Not found' }, 404)
    } catch (err) {
      console.error(err)
      return json({ error: 'Something went wrong. Please try again.' }, 500)
    } finally {
      ctx.waitUntil(pool.end().catch(() => {}))
    }
  },

  /** Every 5 minutes (wrangler.jsonc → triggers): sends queued client emails. */
  async scheduled(_event: ScheduledController, env: Env): Promise<void> {
    const pool = new Pool({ connectionString: env.DB.connectionString, max: 1 })
    try {
      const done = await sendQueuedEmails(env, pool)
      if (done.sent || done.failed) console.log('client emails', done)
    } finally {
      await pool.end().catch(() => {})
    }
  },
} satisfies ExportedHandler<Env>
