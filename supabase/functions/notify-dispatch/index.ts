// notify-dispatch — delivers queued Telegram alerts from public.notification_outbox to the
// invoice owner (needs secret TELEGRAM_BOT_TOKEN). Rows with channel 'email' are not its job:
// the Cloudflare Worker sends those (worker/clientEmail.ts).
// Called every 5 minutes by pg_cron (only when something is queued) and by the app's
// "Send test" button. Safe to call any time: it only sends what's queued, once.
//
// GET  → { telegram: bool }  (whether the bot is configured)
// POST → processes up to 50 queued items
//
// Optional secret: APP_URL (default https://invoice-app.iamaleep.workers.dev)
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

const TELEGRAM = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? ''

const APP_URL = (Deno.env.get('APP_URL') ?? 'https://invoice-app.iamaleep.workers.dev').replace(/\/$/, '')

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
  quote_id: string | null
  kind: string
  attempts: number
}
type Outcome = { status: 'sent' | 'skipped'; note?: string }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method === 'GET') return json({ telegram: !!TELEGRAM })

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })

  // Release items stuck in "sending" (e.g. a crashed run) after 10 minutes.
  await db
    .from('notification_outbox')
    .update({ status: 'pending' })
    .eq('channel', 'telegram')
    .eq('status', 'sending')
    .lt('claimed_at', new Date(Date.now() - 10 * 60_000).toISOString())

  const { data: jobs, error } = await db
    .from('notification_outbox')
    .select('id, user_id, invoice_id, quote_id, kind, attempts')
    .eq('channel', 'telegram')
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
  if (!TELEGRAM) return { status: 'skipped', note: 'TELEGRAM_BOT_TOKEN not set' }
  const { data: s } = await db.from('notification_settings').select('telegram_chat_id').eq('user_id', job.user_id).maybeSingle()
  if (!s?.telegram_chat_id) return { status: 'skipped', note: 'Telegram not connected' }
  if (job.kind === 'test') {
    await telegram(s.telegram_chat_id, '👋 <b>Invoice App</b>: Telegram alerts are working. You’ll get a message here when invoices are created, overdue or paid.')
    return { status: 'sent' }
  }
  if (job.quote_id) {
    const quote = await loadQuote(db, job.quote_id)
    if (!quote) return { status: 'skipped', note: 'Quote deleted' }
    if (job.kind !== `quote_${quote.status}`) return { status: 'skipped', note: 'Changed since' }
    await telegram(s.telegram_chat_id, quoteText(quote))
    return { status: 'sent' }
  }
  const inv = await loadInvoice(db, job.invoice_id)
  if (!inv) return { status: 'skipped', note: 'Invoice deleted' }
  if (job.kind === 'invoice_overdue' && inv.status !== 'unpaid') return { status: 'skipped', note: 'No longer unpaid' }
  if (job.kind === 'payment_claimed' && !inv.payment_claimed_at) return { status: 'skipped', note: 'Already dealt with' }
  await telegram(s.telegram_chat_id, telegramText(job.kind, inv))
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
  payment_claimed_at: string | null
  payment_claim_note: string | null
}

async function loadInvoice(db: SupabaseClient, id: string | null): Promise<Inv | null> {
  if (!id) return null
  const { data } = await db
    .from('invoices')
    .select('id, number, status, due_date, currency, total, amount_paid, client_name, payment_claimed_at, payment_claim_note')
    .eq('id', id)
    .maybeSingle()
  return (data as Inv) ?? null
}

type Quote = {
  id: string
  number: string
  status: string
  currency: string
  total: number
  client_name: string | null
  responded_name: string | null
  response_note: string | null
}

async function loadQuote(db: SupabaseClient, id: string): Promise<Quote | null> {
  const { data } = await db
    .from('quotes')
    .select('id, number, status, currency, total, client_name, responded_name, response_note')
    .eq('id', id)
    .maybeSingle()
  return (data as Quote) ?? null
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

function quoteText(q: Quote): string {
  const accepted = q.status === 'accepted'
  return [
    `${accepted ? '🎉' : '👎'} ${esc(q.responded_name || q.client_name || 'Your client')} ${accepted ? 'accepted' : 'declined'} quote <b>${esc(q.number)}</b>: <b>${money(q.total, q.currency)}</b>.`,
    q.response_note && `“${esc(q.response_note)}”`,
    `<a href="${APP_URL}/quotes/${q.id}">Open in Invoice App</a>`,
  ]
    .filter(Boolean)
    .join('\n')
}

function telegramText(kind: string, inv: Inv): string {
  const who = esc(inv.client_name || 'your client')
  const amount = money(inv.total, inv.currency)
  const link = `${APP_URL}/invoices/${inv.id}`
  const head =
    kind === 'invoice_created'
      ? `🧾 <b>${esc(inv.number)}</b> was created for ${who}: <b>${amount}</b>, due ${date(inv.due_date)}${inv.status === 'draft' ? ' (saved as a draft for you to review)' : ''}.`
      : kind === 'invoice_overdue'
        ? `⏰ <b>${esc(inv.number)}</b> is overdue: <b>${balanceText(inv)}</b> from ${who} was due ${date(inv.due_date)}.`
        : kind === 'payment_claimed'
          ? `💸 ${who} says <b>${esc(inv.number)}</b> is paid: <b>${balanceText(inv)}</b>.${inv.payment_claim_note ? ` Reference: ${esc(inv.payment_claim_note)}.` : ''} Check that the money has arrived, then record the payment.`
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
