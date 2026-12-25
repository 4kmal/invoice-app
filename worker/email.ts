import type { Env } from './env'

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export class EmailError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

export interface OutgoingEmail {
  from: string
  to: string
  replyTo?: string | null
  subject: string
  html: string
  text?: string
  /** Resend ignores a second request with the same key for 24 hours, so a retry never sends twice. */
  idempotencyKey?: string
}

/** Sends one email through Resend; throws EmailError when it isn't accepted. */
export async function sendEmail(env: Env, mail: OutgoingEmail): Promise<void> {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY ?? ''}`,
      'Content-Type': 'application/json',
      ...(mail.idempotencyKey && { 'Idempotency-Key': mail.idempotencyKey }),
    },
    body: JSON.stringify({
      from: mail.from,
      to: [mail.to],
      reply_to: mail.replyTo || undefined,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
    }),
  })
  if (!res.ok) throw new EmailError(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`, res.status)
}

export interface ActionEmail {
  heading: string
  body: string
  cta: string
  url: string
  footnote?: string
}

/** A short email with one button. */
export const actionHtml = (opts: ActionEmail) => `<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#fff;border-radius:12px;padding:32px">
<tr><td style="font-size:20px;font-weight:600;color:#18181b">${escapeHtml(opts.heading)}</td></tr>
<tr><td style="padding:12px 0 24px;font-size:14px;line-height:1.6;color:#52525b">${escapeHtml(opts.body)}</td></tr>
<tr><td><a href="${escapeHtml(opts.url)}" style="display:inline-block;background:#4f46e5;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:10px 18px;border-radius:8px">${escapeHtml(opts.cta)}</a></td></tr>
<tr><td style="padding-top:24px;font-size:12px;line-height:1.5;color:#a1a1aa">If the button doesn't work, paste this link into your browser:<br>${escapeHtml(opts.url)}</td></tr>
<tr><td style="padding-top:16px;font-size:12px;color:#a1a1aa">${escapeHtml(opts.footnote ?? "If you didn't ask for this, you can ignore this email.")}</td></tr>
</table></td></tr></table></body></html>`

/** Account emails: confirm your address, reset your password. */
export async function sendActionEmail(env: Env, opts: ActionEmail & { to: string; subject: string }): Promise<void> {
  if (!env.RESEND_API_KEY) {
    console.warn(`[email] RESEND_API_KEY not set; not sending "${opts.subject}" to ${opts.to}: ${opts.url}`)
    return
  }
  await sendEmail(env, { from: env.EMAIL_FROM, to: opts.to, subject: opts.subject, html: actionHtml(opts) })
}
