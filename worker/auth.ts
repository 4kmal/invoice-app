import { betterAuth } from 'better-auth'
import { hashPassword, verifyPassword } from 'better-auth/crypto'
import bcrypt from 'bcryptjs'
import { Pool } from 'pg'
import type { Env } from './env'
import { sendActionEmail } from './email'

/**
 * Better Auth, built per request (Workers can't share a Postgres pool across requests).
 * Its tables are public.ba_user / ba_session / ba_account / ba_verification (supabase/schema.sql),
 * with uuid ids that are also the user_id of every invoice-app row and auth.uid() in RLS.
 */
export function createAuth(env: Env, pool: Pool) {
  return betterAuth({
    appName: 'Invoice App',
    baseURL: env.APP_URL,
    basePath: '/api/auth',
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.APP_URL],
    database: pool,

    user: { modelName: 'ba_user' },
    session: {
      modelName: 'ba_session',
      expiresIn: 60 * 60 * 24 * 30,
      updateAge: 60 * 60 * 24,
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    account: {
      modelName: 'ba_account',
      // Signing in with Google using the same verified email as a password account links to it.
      accountLinking: { enabled: true, trustedProviders: ['google'] },
    },
    verification: { modelName: 'ba_verification' },
    advanced: { database: { generateId: 'uuid' } },

    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      requireEmailVerification: true,
      revokeSessionsOnPasswordReset: true,
      password: {
        hash: hashPassword,
        // Accounts moved from Supabase Auth keep their bcrypt hash until the next password change.
        verify: async ({ hash, password }) =>
          hash.startsWith('$2') ? bcrypt.compare(password, hash) : verifyPassword({ hash, password }),
      },
      sendResetPassword: async ({ user, url }) => {
        await sendActionEmail(env, {
          to: user.email,
          subject: 'Reset your Invoice App password',
          heading: 'Reset your password',
          body: 'Someone asked to reset the password for your Invoice App account. The link works for one hour.',
          cta: 'Set a new password',
          url,
        })
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      // Signing in before confirming resends the link (AuthPage says so).
      sendOnSignIn: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => {
        await sendActionEmail(env, {
          to: user.email,
          subject: 'Confirm your Invoice App email',
          heading: 'Confirm your email',
          body: 'Thanks for signing up. Confirm your email address to start sending invoices.',
          cta: 'Confirm email',
          url,
        })
      },
    },

    socialProviders: {
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        scope: ['email', 'profile'],
        prompt: 'select_account',
      },
    },
  })
}
