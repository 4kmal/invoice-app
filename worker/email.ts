import type { Env } from './env'

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** A short transactional email with one button, sent through Resend. */
export async function sendActionEmail(
  env: Env,
  opts: { to: string; subject: string; heading: string; body: string; cta: string; url: string },
): Promise<void> {
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#fff;border-radius:12px;padding:32px">
<tr><td style="font-size:20px;font-weight:600;color:#18181b">${escape(opts.heading)}</td></tr>
<tr><td style="padding:12px 0 24px;font-size:14px;line-height:1.6;color:#52525b">${escape(opts.body)}</td></tr>
<tr><td><a href="${escape(opts.url)}" style="display:inline-block;background:#4f46e5;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:10px 18px;border-radius:8px">${escape(opts.cta)}</a></td></tr>
<tr><td style="padding-top:24px;font-size:12px;line-height:1.5;color:#a1a1aa">If the button doesn't work, paste this link into your browser:<br>${escape(opts.url)}</td></tr>
<tr><td style="padding-top:16px;font-size:12px;color:#a1a1aa">If you didn't ask for this, you can ignore this email.</td></tr>
</table></td></tr></table></body></html>`

  if (!env.RESEND_API_KEY) {
    console.warn(`[email] RESEND_API_KEY not set; not sending "${opts.subject}" to ${opts.to}: ${opts.url}`)
    return
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [opts.to], subject: opts.subject, html }),
  })
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`)
}
