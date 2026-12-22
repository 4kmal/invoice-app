/** Bindings, vars and secrets of the invoice-app Worker (see wrangler.jsonc and README → Auth). */
export interface Env {
  /** Static build output (dist/). */
  ASSETS: Fetcher
  /** Hyperdrive → Supabase Postgres, where Better Auth keeps its ba_* tables. */
  DB: Hyperdrive

  /** Public origin of the app, e.g. https://invoice-app.iamaleep.workers.dev (.dev.vars: http://localhost:5173). */
  APP_URL: string
  GOOGLE_CLIENT_ID: string
  EMAIL_FROM: string

  // Secrets (`npx wrangler secret put <NAME>`, and .dev.vars locally)
  BETTER_AUTH_SECRET: string
  GOOGLE_CLIENT_SECRET: string
  /** Supabase → Settings → JWT Keys → Legacy JWT Secret. Signs the tokens PostgREST/RLS accept. */
  SUPABASE_JWT_SECRET: string
  /** Optional: without it, verification and reset emails are logged instead of sent. */
  RESEND_API_KEY?: string
}
