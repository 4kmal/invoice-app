// notify-dispatch — delivers queued notifications from public.notification_outbox.
//   • Telegram alerts to the invoice owner (needs secret TELEGRAM_BOT_TOKEN)
//   • Payment reminder emails to clients via Resend (needs secret RESEND_API_KEY)
// Called every 5 minutes by pg_cron (only when something is queued) and by the app's
// "Send test" button. Safe to call any time: it only sends what's queued, once.
//
// GET  → { telegram: bool, email: bool }  (which channels are configured)
// POST → processes up to 50 queued items
//
// Optional secrets: APP_URL (default https://invoice-app.iamaleep.workers.dev),
//                   EMAIL_FROM (default "Invoices <invoices@exepert.com>")
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

const TELEGRAM = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? ''
const RESEND = Deno.env.get('RESEND_API_KEY') ?? ''
const APP_URL = (Deno.env.get('APP_URL') ?? 'https://invoice-app.iamaleep.workers.dev').replace(/\/$/, '')
const EMAIL_FROM = Deno.env.get('EMAIL_FROM') ?? 'Invoices <invoices@exepert.com>'
const MAX_ATTEMPTS = 5

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

type Job = {
  id: number
  user_id: string
  invoice_id: string | null
  kind: string
  channel: 'telegram' | 'email'
  attempts: number
}
type Outcome = { status: 'sent' | 'skipped'; note?: string }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method === 'GET') return json({ telegram: !!TELEGRAM, email: !!RESEND })

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })

  // Release items stuck in "sending" (e.g. a crashed run) after 10 minutes.
  await db
    .from('notification_outbox')
    .update({ status: 'pending' })
    .eq('status', 'sending')
    .lt('claimed_at', new Date(Date.now() - 10 * 60_000).toISOString())

  const { data: jobs, error } = await db
    .from('notification_outbox')
    .select('id, user_id, invoice_id, kind, channel, attempts')
    .eq('status', 'pending')
    .order('id')
    .limit(50)
  if (error) return json({ error: error.message }, 500)

  const results: unknown[] = []
  for (const job of (jobs ?? []) as Job[]) {
    // Claim it so two runs never send the same message.
    const { data: claimed } = await db
      .from('notification_outbox')
      .update({ status: 'sending', claimed_at: new Date().toISOString() })
      .eq('id', job.id)
      .eq('status', 'pending')
      .select('id')
    if (!claimed?.length) continue

    try {
      const outcome = await handle(db, job)
      await db
        .from('notification_outbox')
        .update({
          status: outcome.status,
          attempts: job.attempts + 1,
          last_error: outcome.note ?? null,
          sent_at: outcome.status === 'sent' ? new Date().toISOString() : null,
        })
        .eq('id', job.id)
      results.push({ id: job.id, ...outcome })
    } catch (e) {
      const attempts = job.attempts + 1
      const message = e instanceof Error ? e.message : String(e)
      await db
        .from('notification_outbox')
        .update({ status: attempts >= MAX_ATTEMPTS ? 'failed' : 'pending', attempts, last_error: message.slice(0, 500) })
        .eq('id', job.id)
      results.push({ id: job.id, status: 'error', error: message })
    }
  }
  return json({ processed: results.length, results })
})

async function handle(db: SupabaseClient, job: Job): Promise<Outcome> {
  if (job.channel === 'telegram') {
    if (!TELEGRAM) return { status: 'skipped', note: 'TELEGRAM_BOT_TOKEN not set' }
    const { data: s } = await db.from('notification_settings').select('telegram_chat_id').eq('user_id', job.user_id).maybeSingle()
    if (!s?.telegram_chat_id) return { status: 'skipped', note: 'Telegram not connected' }
    if (job.kind === 'test') {
      await telegram(s.telegram_chat_id, '👋 <b>Invoice App</b>: Telegram alerts are working. You’ll get a message here when invoices are created, overdue or paid.')
      return { status: 'sent' }
    }
    const inv = await loadInvoice(db, job.invoice_id)
    if (!inv) return { status: 'skipped', note: 'Invoice deleted' }
    if (job.kind === 'invoice_overdue' && inv.status !== 'unpaid') return { status: 'skipped', note: 'No longer unpaid' }
    await telegram(s.telegram_chat_id, telegramText(job.kind, inv))
    return { status: 'sent' }
  }

  // Email reminder to the client
  if (!RESEND) return { status: 'skipped', note: 'RESEND_API_KEY not set' }
  const inv = await loadInvoice(db, job.invoice_id)
  if (!inv) return { status: 'skipped', note: 'Invoice deleted' }
  if (inv.status !== 'unpaid') return { status: 'skipped', note: 'No longer unpaid' }
  if (!inv.client_email) return { status: 'skipped', note: 'No client email' }
  const { data: profile } = await db
    .from('business_profiles')
    .select('business_name, email, payment_details')
    .eq('user_id', job.user_id)
    .maybeSingle()
  await sendReminder(inv, profile ?? {}, job.kind === 'client_reminder_after')
  return { status: 'sent' }
}

// ---------------------------------------------------------------------------

type Inv = {
  id: string
  number: string
  status: string
  due_date: string | null
  currency: string
  total: number
  amount_paid: number | null
  client_name: string | null
  client_email: string | null
  share_token: string
}

async function loadInvoice(db: SupabaseClient, id: string | null): Promise<Inv | null> {
  if (!id) return null
  const { data } = await db
    .from('invoices')
    .select('id, number, status, due_date, currency, total, amount_paid, client_name, client_email, share_token')
    .eq('id', id)
    .maybeSingle()
  return (data as Inv) ?? null
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const money = (n: number, currency: string) => {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).format(Number(n) || 0)
  } catch {
    return `${currency} ${Number(n).toFixed(2)}`
  }
}
/** What's still owed, plus "(of RM 5,000)" when part of it has been paid. */
const balanceText = (inv: Inv) => {
  const paid = Number(inv.amount_paid) || 0
  if (paid <= 0 || paid >= Number(inv.total)) return money(inv.total, inv.currency)
  return `${money(Number(inv.total) - paid, inv.currency)} (of ${money(inv.total, inv.currency)})`
}
const date = (iso: string | null) =>
  iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'on receipt'

function telegramText(kind: string, inv: Inv): string {
  const who = esc(inv.client_name || 'your client')
  const amount = money(inv.total, inv.currency)
  const link = `${APP_URL}/invoices/${inv.id}`
  const head =
    kind === 'invoice_created'
      ? `🧾 <b>${esc(inv.number)}</b> was created for ${who}: <b>${amount}</b>, due ${date(inv.due_date)}${inv.status === 'draft' ? ' (saved as a draft for you to review)' : ''}.`
      : kind === 'invoice_overdue'
        ? `⏰ <b>${esc(inv.number)}</b> is overdue: <b>${balanceText(inv)}</b> from ${who} was due ${date(inv.due_date)}.`
        : `✅ <b>${esc(inv.number)}</b> is paid: <b>${amount}</b> from ${who}.`
  return `${head}\n<a href="${link}">Open in Invoice App</a>`
}

async function telegram(chatId: number, text: string) {
  const res = await fetch(`https://api.telegram.org/bot${TELEGRAM}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok || !body.ok) throw new Error(`Telegram: ${body.description ?? res.status}`)
}

/** **bold** → <strong>, newlines → <br>, everything else escaped. */
const richHtml = (s: string) => esc(s).replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>')
const plain = (s: string) => s.replace(/\*\*([^*\n]+?)\*\*/g, '$1')

async function sendReminder(
  inv: Inv,
  profile: { business_name?: string | null; email?: string | null; payment_details?: string | null },
  overdue: boolean,
) {
  const biz = profile.business_name || 'Your supplier'
  const amount = balanceText(inv)
  const link = `${APP_URL}/i/${inv.share_token}`
  const subject = overdue
    ? `Overdue: invoice ${inv.number} from ${biz} (due ${date(inv.due_date)})`
    : `Reminder: invoice ${inv.number} from ${biz} is due ${date(inv.due_date)}`
  const lead = overdue
    ? `This is a friendly reminder that invoice <strong>${esc(inv.number)}</strong> for <strong>${amount}</strong> was due on ${date(inv.due_date)} and is still unpaid.`
    : `This is a friendly reminder that invoice <strong>${esc(inv.number)}</strong> for <strong>${amount}</strong> is due on ${date(inv.due_date)}.`
  const pay = profile.payment_details
    ? `<p style="margin:20px 0 4px;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#71717a">Payment instructions</p>
       <p style="margin:0;color:#3f3f46">${richHtml(profile.payment_details)}</p>`
    : ''
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
  <div style="max-width:520px;margin:0 auto;padding:32px 16px">
    <div style="background:#fff;border-radius:12px;padding:28px;color:#18181b;font-size:15px;line-height:1.55">
      <p style="margin:0 0 12px">Hi ${esc(inv.client_name || 'there')},</p>
      <p style="margin:0 0 20px">${lead}</p>
      <p style="margin:0 0 8px"><a href="${link}" style="display:inline-block;background:#4f46e5;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600">View &amp; download invoice</a></p>
      ${pay}
      <p style="margin:24px 0 0">Thank you,<br>${esc(biz)}</p>
    </div>
    <p style="text-align:center;color:#a1a1aa;font-size:12px;margin-top:16px">If you've already paid, please ignore this email.</p>
  </div></body></html>`
  const text = `Hi ${inv.client_name || 'there'},\n\n${plain(lead.replace(/<[^>]+>/g, ''))}\n\nView & download: ${link}\n${
    profile.payment_details ? `\nPayment instructions:\n${plain(profile.payment_details)}\n` : ''
  }\nThank you,\n${biz}`

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: EMAIL_FROM,
      to: [inv.client_email],
      reply_to: profile.email || undefined,
      subject,
      html,
      text,
    }),
  })
  if (!res.ok) throw new Error(`Resend: ${res.status} ${(await res.text()).slice(0, 200)}`)
}
