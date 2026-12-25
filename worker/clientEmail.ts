// Emails to clients: invoices, receipts, payment reminders and quotes. Also tells owners what a client did.
//   • POST /api/email       one email, sent now by the signed-in user
//   • sendQueuedEmails()    the cron trigger: recurring invoices, automatic reminders and owner alerts,
//                           queued by Postgres
// Every email is a row in public.notification_outbox (channel 'email'), which is also the send log and what
// the daily limits count. The database connection bypasses RLS, so every query here filters by user_id.
import type { Pool } from 'pg'
import { clientMessage, type ClientMessageKind } from '../src/lib/clientMessages'
import { boldSegments, stripBold } from '../src/lib/richtext'
import { balanceDue, formatMoney } from '../src/lib/format'
import { actionHtml, EmailError, escapeHtml, sendEmail } from './email'
import type { Env } from './env'

type Db = Pick<Pool, 'query'>

export interface Sender {
  id: string
  emailVerified: boolean
}

const MAX_ATTEMPTS = 5
const MAX_NOTE = 1000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })

// ---------------------------------------------------------------------------
// What gets sent
// ---------------------------------------------------------------------------

/** What invoices and quotes have in common here. */
interface Doc {
  id: string
  number: string
  currency: string
  total: number
  /** An invoice's due date, or the last day a quote is valid. */
  due_date: string | null
  client_name: string | null
  client_email: string | null
  share_token: string
  business_name: string | null
  reply_to: string | null
  payment_details: string | null
  /** The owner's date, in their time zone. */
  today: string
  /** Where alerts to the owner go: the address they sign in with, once confirmed. */
  owner_email: string | null
}

interface InvoiceRow extends Doc {
  status: 'draft' | 'unpaid' | 'paid'
  amount_paid: number
  /** The client said they've paid, and the owner hasn't answered yet. */
  claimed: boolean
  payment_claim_note: string | null
}

interface QuoteRow extends Doc {
  status: 'draft' | 'sent' | 'accepted' | 'declined'
  responded_name: string | null
  response_note: string | null
}

const DOC_COLUMNS = `d.id, d.number, d.status, d.currency, d.total::float8 as total, d.client_name, d.client_email, d.share_token,
  p.business_name, coalesce(nullif(btrim(p.email), ''), u.email) as reply_to, p.payment_details,
  case when u."emailVerified" then u.email end as owner_email, public.local_today(p.timezone)::text as today`
const DOC_JOINS = `join public.ba_user u on u.id = d.user_id
  left join public.business_profiles p on p.user_id = d.user_id
 where d.id = $1 and d.user_id = $2`

async function loadInvoice(db: Db, id: string, userId: string): Promise<InvoiceRow | null> {
  const { rows } = await db.query<InvoiceRow>(
    `select ${DOC_COLUMNS}, d.due_date::text as due_date, d.amount_paid::float8 as amount_paid,
            d.payment_claimed_at is not null as claimed, d.payment_claim_note
       from public.invoices d ${DOC_JOINS}`,
    [id, userId],
  )
  return rows[0] ?? null
}

async function loadQuote(db: Db, id: string, userId: string): Promise<QuoteRow | null> {
  const { rows } = await db.query<QuoteRow>(
    `select ${DOC_COLUMNS}, d.valid_until::text as due_date, d.responded_name, d.response_note
       from public.quotes d ${DOC_JOINS}`,
    [id, userId],
  )
  return rows[0] ?? null
}

const appUrl = (env: Env) => env.APP_URL.replace(/\/$/, '')

/** "Aina Studio via Invoice App" <…>: the business is named, but the sender is never disguised as it. */
function fromHeader(env: Env, business: string | null): string {
  const address = /<([^>]+)>/.exec(env.EMAIL_FROM)?.[1] ?? env.EMAIL_FROM
  const name = (business ?? '')
    .replace(/[^\p{L}\p{N} .&'()+-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
  return name ? `"${name} via Invoice App" <${address}>` : env.EMAIL_FROM
}

/** **bold** → <strong>, newlines → <br>, everything else escaped. */
const richHtml = (s: string) =>
  boldSegments(s)
    .map((seg) => (seg.bold ? `<strong>${escapeHtml(seg.text)}</strong>` : escapeHtml(seg.text)))
    .join('')
    .replace(/\r?\n/g, '<br>')

function render(env: Env, kind: ClientMessageKind, doc: Doc, note: string) {
  const m = clientMessage(kind, doc, doc.business_name, doc.today)
  const url = `${appUrl(env)}/${kind === 'quote' ? 'q' : 'i'}/${doc.share_token}`
  const hello = doc.client_name?.trim() || 'there'
  const business = doc.business_name ?? ''
  const pay = kind === 'receipt' || kind === 'quote' ? '' : (doc.payment_details ?? '').trim()
  const para = (html: string, style = '') => `<p style="margin:0 0 16px;${style}">${html}</p>`

  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-radius:12px"><tr><td style="padding:28px;color:#18181b;font-size:15px;line-height:1.55">
${para(`Hi ${escapeHtml(hello)},`)}
${note ? para(escapeHtml(note).replace(/\r?\n/g, '<br>')) : ''}
${para(richHtml(m.lead))}
<p style="margin:0 0 20px"><a href="${escapeHtml(url)}" style="display:inline-block;background:#4f46e5;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600">${escapeHtml(m.cta)}</a></p>
${pay ? `<p style="margin:0 0 4px;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#71717a">Payment instructions</p>${para(richHtml(pay), 'color:#3f3f46')}` : ''}
<p style="margin:0">Thank you,<br>${escapeHtml(business)}</p>
</td></tr></table>
<p style="color:#a1a1aa;font-size:12px;line-height:1.5;margin:16px 0 0">${m.footnote ? `${escapeHtml(m.footnote)}<br>` : ''}Sent with Invoice App${business ? ` for ${escapeHtml(business)}` : ''}. Reply to this email to reach them directly.</p>
</td></tr></table></body></html>`

  const text = [
    `Hi ${hello},`,
    note,
    stripBold(m.lead),
    `${m.linkIntro}\n${url}`,
    pay && `Payment instructions:\n${stripBold(pay)}`,
    m.footnote,
    `Thank you,\n${business}`.trim(),
  ]
    .filter(Boolean)
    .join('\n\n')

  return { subject: m.subject, html, text }
}

// ---------------------------------------------------------------------------
// Daily limits (UTC day, like Resend's own)
// ---------------------------------------------------------------------------

const limits = (env: Env) => ({
  total: Number(env.EMAIL_DAILY_LIMIT) || 80,
  perUser: Number(env.EMAIL_DAILY_PER_USER) || 30,
})

const SENT_TODAY = `channel = 'email' and status in ('sent', 'sending')
  and coalesce(sent_at, claimed_at) >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'`

async function sentToday(db: Db, userId: string): Promise<{ total: number; mine: number }> {
  const { rows } = await db.query<{ total: number; mine: number }>(
    `select count(*)::int as total, (count(*) filter (where user_id = $1))::int as mine
       from public.notification_outbox where ${SENT_TODAY}`,
    [userId],
  )
  return rows[0]
}

// ---------------------------------------------------------------------------
// Sent by hand
// ---------------------------------------------------------------------------

const LOG_KIND: Record<ClientMessageKind, string> = {
  invoice: 'invoice_email',
  receipt: 'receipt_email',
  reminder: 'reminder_email',
  quote: 'quote_email',
}

/** Why this can't be sent as it is now, or null. */
function refuseInvoice(kind: ClientMessageKind, inv: InvoiceRow): string | null {
  if (kind === 'receipt') return inv.status === 'paid' ? null : 'This invoice isn’t paid yet, so there’s no receipt to send.'
  if (inv.status === 'paid') return 'This invoice is already paid. Send the receipt instead.'
  if (kind === 'reminder' && inv.status === 'draft') return 'Send the invoice before reminding anyone about it.'
  return null
}

function refuseQuote(quote: QuoteRow): string | null {
  if (quote.status === 'accepted') return 'This quote is already accepted.'
  if (quote.status === 'declined') return 'This quote was declined. Edit it before sending it again.'
  if (quote.due_date && quote.due_date < quote.today) return 'This quote has expired. Change its “valid until” date first.'
  return null
}

/** POST /api/email { kind, id, to, message? } → { to } or { error }. */
export async function handleSend(request: Request, env: Env, db: Db, user: Sender): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const kind = body?.kind as ClientMessageKind
  const id = String(body?.id ?? '')
  const to = String(body?.to ?? '').trim()
  const note = String(body?.message ?? '').trim()

  if (!Object.hasOwn(LOG_KIND, kind) || !UUID.test(id)) return json({ error: 'That can’t be sent.' }, 400)
  if (!EMAIL.test(to) || to.length > 200) return json({ error: 'Enter one valid email address.' }, 400)
  if (note.length > MAX_NOTE) return json({ error: `Keep the message under ${MAX_NOTE} characters.` }, 400)
  if (!env.RESEND_API_KEY) return json({ error: 'Email sending isn’t set up on this server yet.' }, 503)
  if (!user.emailVerified) return json({ error: 'Confirm your own email address before emailing clients.' }, 403)

  const isQuote = kind === 'quote'
  const quote = isQuote ? await loadQuote(db, id, user.id) : null
  const inv = isQuote ? null : await loadInvoice(db, id, user.id)
  const doc = quote ?? inv
  if (!doc) return json({ error: `${isQuote ? 'Quote' : 'Invoice'} not found.` }, 404)
  const refusal = quote ? refuseQuote(quote) : refuseInvoice(kind, inv!)
  if (refusal) return json({ error: refusal }, 409)

  const used = await sentToday(db, user.id)
  const max = limits(env)
  if (used.mine >= max.perUser) return json({ error: `You’ve reached today’s limit of ${max.perUser} emails. Try again tomorrow, or use your own mail app.` }, 429)
  if (used.total >= max.total) return json({ error: 'The app has reached its email limit for today. Try again tomorrow, or use your own mail app.' }, 429)

  // Recorded first, so it counts towards the limits; a double click within a minute is refused.
  const { rows } = await db.query<{ id: string }>(
    `insert into public.notification_outbox (user_id, ${isQuote ? 'quote_id' : 'invoice_id'}, kind, channel, recipient, dedupe_key, status, attempts, claimed_at)
     select $1, $2, $3, 'email', $4, 'manual:' || gen_random_uuid(), 'sending', 1, now()
      where not exists (select 1 from public.notification_outbox
                         where ${isQuote ? 'quote_id' : 'invoice_id'} = $2 and kind = $3 and lower(recipient) = lower($4) and channel = 'email'
                           and status in ('sending', 'sent') and created_at > now() - interval '1 minute')
     returning id`,
    [user.id, doc.id, LOG_KIND[kind], to],
  )
  const logId = rows[0]?.id
  if (!logId) return json({ error: `That was just emailed to ${to}.` }, 409)

  try {
    await sendEmail(env, { from: fromHeader(env, doc.business_name), to, replyTo: doc.reply_to, ...render(env, kind, doc, note), idempotencyKey: `outbox-${logId}` })
  } catch (err) {
    console.error('client email', err)
    await db.query(`update public.notification_outbox set status = 'failed', last_error = $2 where id = $1`, [logId, String(err).slice(0, 500)])
    const rejected = err instanceof EmailError && (err.status === 400 || err.status === 422)
    return json({ error: rejected ? `${to} was rejected. Check the address and try again.` : 'The email couldn’t be sent. Try again, or use your own mail app.' }, 502)
  }

  await db.query(`update public.notification_outbox set status = 'sent', sent_at = now() where id = $1`, [logId])
  // Emailing a draft sends it; the address is kept if there was none (automatic reminders need it).
  await db.query(
    `update public.${isQuote ? 'quotes' : 'invoices'}
        set status = case when status = 'draft' then '${isQuote ? 'sent' : 'unpaid'}' else status end,
            client_email = coalesce(nullif(btrim(client_email), ''), $3)
      where id = $1 and user_id = $2 and (status = 'draft' or coalesce(btrim(client_email), '') = '')${isQuote ? ` and status in ('draft', 'sent')` : ''}`,
    [doc.id, user.id, to],
  )
  return json({ to })
}

// ---------------------------------------------------------------------------
// Queued by Postgres (recurring invoices, automatic reminders)
// ---------------------------------------------------------------------------

interface Job {
  id: string
  user_id: string
  invoice_id: string | null
  quote_id: string | null
  kind: string
  recipient: string | null
  attempts: number
}

/** Sends what's queued, within today's limits; the rest waits for the next run. Safe to run twice at once. */
export async function sendQueuedEmails(env: Env, db: Db): Promise<{ sent: number; skipped: number; failed: number }> {
  const done = { sent: 0, skipped: 0, failed: 0 }
  if (!env.RESEND_API_KEY) return done // stays queued until there is a key

  // Left over from a crashed run: queued emails are retried (Resend drops duplicates), hand-sent ones are not.
  await db.query(
    `update public.notification_outbox
        set status = case when dedupe_key like 'manual:%' then 'failed' else 'pending' end
      where channel = 'email' and status = 'sending' and claimed_at < now() - interval '10 minutes'`,
  )

  const max = limits(env)
  // Claims the oldest emails, up to each user's and the app's remaining allowance. A second run waits on the
  // row lock, then sees status 'sending' and leaves the row alone.
  const { rows: jobs } = await db.query<Job>(
    `with used as (
       select user_id, count(*) as n from public.notification_outbox where ${SENT_TODAY} group by user_id
     ), queue as (
       select o.id, coalesce(u.n, 0) + row_number() over (partition by o.user_id order by o.id) as nth
         from public.notification_outbox o left join used u on u.user_id = o.user_id
        where o.channel = 'email' and o.status = 'pending'
     ), picked as (
       select id from queue where nth <= $1 order by id
        limit least(20, greatest(0, $2 - (select coalesce(sum(n), 0) from used)))
     )
     update public.notification_outbox set status = 'sending', claimed_at = now()
      where id in (select id from picked) and status = 'pending'
     returning id, user_id, invoice_id, quote_id, kind, recipient, attempts`,
    [max.perUser, max.total],
  )

  for (const job of jobs) {
    try {
      const skip = await sendJob(env, db, job)
      await db.query(
        `update public.notification_outbox
            set status = $2, last_error = $3, attempts = attempts + 1, sent_at = case when $2 = 'sent' then now() end
          where id = $1`,
        [job.id, skip ? 'skipped' : 'sent', skip],
      )
      done[skip ? 'skipped' : 'sent']++
    } catch (err) {
      const status = err instanceof EmailError ? err.status : 0
      const final = status === 400 || status === 422 || job.attempts + 1 >= MAX_ATTEMPTS
      // 429 is Resend asking us to slow down: try again next time without using up an attempt.
      await db.query(
        `update public.notification_outbox set status = $2, last_error = $3, attempts = attempts + $4 where id = $1`,
        [job.id, final && status !== 429 ? 'failed' : 'pending', String(err).slice(0, 500), status === 429 ? 0 : 1],
      )
      done.failed++
    }
  }
  return done
}

/** Sends one queued email. Returns why it was skipped, or null once sent. */
async function sendJob(env: Env, db: Db, job: Job): Promise<string | null> {
  if (job.quote_id) {
    const quote = await loadQuote(db, job.quote_id, job.user_id)
    return quote ? sendQuoteAlert(env, job, quote) : 'Quote deleted'
  }
  const inv = job.invoice_id ? await loadInvoice(db, job.invoice_id, job.user_id) : null
  if (!inv) return 'Invoice deleted'
  if (inv.status !== 'unpaid') return 'No longer unpaid'
  if (job.kind === 'payment_claimed') return sendClaimAlert(env, job, inv)
  const to = (job.recipient || inv.client_email || '').trim()
  if (!EMAIL.test(to)) return 'No valid client email'

  const reminder = job.kind !== 'invoice_email'
  if (reminder) {
    if (inv.claimed) return 'The client says they’ve paid'
    const { rows } = await db.query(
      `select 1 from public.notification_outbox
        where invoice_id = $1 and kind = 'reminder_email' and status = 'sent' and sent_at > now() - interval '2 days' limit 1`,
      [inv.id],
    )
    if (rows.length) return 'You reminded them in the last two days'
  }

  const mail = render(env, reminder ? 'reminder' : 'invoice', inv, '')
  await sendEmail(env, { from: fromHeader(env, inv.business_name), to, replyTo: inv.reply_to, ...mail, idempotencyKey: `outbox-${job.id}` })
  await db.query(`update public.notification_outbox set recipient = $2 where id = $1`, [job.id, to])
  return null
}

/** To the owner: the client pressed "I've paid" on the share link. */
async function sendClaimAlert(env: Env, job: Job, inv: InvoiceRow): Promise<string | null> {
  if (!inv.claimed) return 'Already dealt with'
  const who = inv.client_name?.trim() || 'Your client'
  return sendOwnerAlert(env, job, inv, {
    subject: `${who} says invoice ${inv.number} is paid`,
    heading: `${who} says they’ve paid`,
    body: [
      `Invoice ${inv.number}, ${formatMoney(balanceDue(inv), inv.currency)}.`,
      inv.payment_claim_note && `Their reference: ${inv.payment_claim_note}.`,
      'Check that the money has arrived, then record the payment. Automatic reminders are paused until you do.',
    ],
    cta: 'Open the invoice',
    path: `/invoices/${inv.id}`,
  })
}

/** To the owner: the client accepted or declined on the share link. */
async function sendQuoteAlert(env: Env, job: Job, quote: QuoteRow): Promise<string | null> {
  const accepted = job.kind === 'quote_accepted'
  if (quote.status !== (accepted ? 'accepted' : 'declined')) return 'Changed since'
  const who = quote.responded_name || quote.client_name?.trim() || 'Your client'
  const verb = accepted ? 'accepted' : 'declined'
  return sendOwnerAlert(env, job, quote, {
    subject: `${who} ${verb} quote ${quote.number}`,
    heading: `${who} ${verb} your quote`,
    body: [
      `Quote ${quote.number}${quote.client_name ? ` for ${quote.client_name}` : ''}, ${formatMoney(quote.total, quote.currency)}.`,
      quote.response_note && `They wrote: “${quote.response_note}”`,
      accepted ? 'You can turn it into an invoice with one click.' : 'You can change it and send it again.',
    ],
    cta: 'Open the quote',
    path: `/quotes/${quote.id}`,
  })
}

async function sendOwnerAlert(
  env: Env,
  job: Job,
  doc: Doc,
  alert: { subject: string; heading: string; body: (string | null)[]; cta: string; path: string },
): Promise<string | null> {
  if (!doc.owner_email) return 'No confirmed owner email'
  const mail = {
    heading: alert.heading,
    body: alert.body.filter(Boolean).join(' '),
    cta: alert.cta,
    url: `${appUrl(env)}${alert.path}`,
    footnote: 'Turn these emails off in Settings → Notifications → Client responses.',
  }
  await sendEmail(env, {
    from: env.EMAIL_FROM,
    to: doc.owner_email,
    subject: alert.subject.replace(/\s+/g, ' '),
    html: actionHtml(mail),
    text: `${mail.heading}\n\n${mail.body}\n\n${mail.url}\n\n${mail.footnote}`,
    idempotencyKey: `outbox-${job.id}`,
  })
  return null
}
