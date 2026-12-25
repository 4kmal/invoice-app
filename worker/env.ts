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
  /** Client emails allowed per UTC day, in total and per user (numbers as strings). */
  EMAIL_DAILY_LIMIT?: string
  EMAIL_DAILY_PER_USER?: string

  // Secrets (`npx wrangler secret put <NAME>`, and .dev.vars locally)
  BETTER_AUTH_SECRET: string
  GOOGLE_CLIENT_SECRET: string
  /** Supabase → Settings → JWT Keys → Legacy JWT Secret. Signs the tokens PostgREST/RLS accept. */
  SUPABASE_JWT_SECRET: string
  /** Optional: without it, account emails are logged instead of sent, and client emails are off. */
  RESEND_API_KEY?: string
}
