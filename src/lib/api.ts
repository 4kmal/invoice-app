import { supabase } from './supabase'
import { guessCurrency, todayISO, addDaysISO, daysBetween } from './format'
import { round2, splitDescription } from './totals'
import type { ClientMessageKind } from './clientMessages'
import type {
  BusinessProfile,
  Client,
  ClientEmail,
  ClientInput,
  Expense,
  ExpenseInput,
  DocData,
  Invoice,
  InvoiceDraft,
  InvoiceSummary,
  InvoiceWithItems,
  LineItem,
  NotificationPrefs,
  Payment,
  PaymentInput,
  NotificationSettings,
  Quote,
  QuoteAnswer,
  QuoteDraft,
  QuoteSummary,
  RecurringInput,
  RecurringTemplate,
  SharedInvoice,
  SharedQuote,
} from './types'

type DbError = { message: string; code?: string; details?: string | null } | null

export function check(error: DbError): void {
  if (!error) return
  if (error.code === '23505' && /recurring/.test(`${error.message} ${error.details ?? ''}`)) {
    throw new Error("That month's invoice already exists for this recurring schedule.")
  }
  if (error.code === '23505' && /number/.test(`${error.message} ${error.details ?? ''}`)) {
    throw new Error(`That ${/quotes/.test(error.message) ? 'quote' : 'invoice'} number is already used. Pick another or leave it blank to auto-number.`)
  }
  if (error.code === '42P01' || /relation .* does not exist|Could not find the table/i.test(error.message)) {
    throw new Error('Database tables are missing. Run supabase/schema.sql in your Supabase SQL editor.')
  }
  throw new Error(error.message)
}

// ---------------------------------------------------------------------------
// Business profile
// ---------------------------------------------------------------------------

export async function fetchProfile(userId: string): Promise<BusinessProfile> {
  const first = await supabase.from('business_profiles').select('*').eq('user_id', userId).maybeSingle()
  check(first.error)
  if (first.data) return first.data as BusinessProfile

  const created = await supabase
    .from('business_profiles')
    .upsert(
      {
        user_id: userId,
        default_currency: guessCurrency(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kuala_Lumpur',
      },
      { onConflict: 'user_id', ignoreDuplicates: true },
    )
  check(created.error)

  const again = await supabase.from('business_profiles').select('*').eq('user_id', userId).single()
  check(again.error)
  return again.data as BusinessProfile
}

export async function updateProfile(
  userId: string,
  patch: Partial<Omit<BusinessProfile, 'user_id'>>,
): Promise<BusinessProfile> {
  const { data, error } = await supabase
    .from('business_profiles')
    .update(patch)
    .eq('user_id', userId)
    .select('*')
    .single()
  check(error)
  return data as BusinessProfile
}

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------

export async function listClients(): Promise<Client[]> {
  const { data, error } = await supabase.from('clients').select('*').order('name')
  check(error)
  return (data ?? []) as Client[]
}

export async function saveClient(input: ClientInput): Promise<Client> {
  const payload = {
    name: input.name.trim(),
    company: input.company?.trim() || null,
    email: input.email?.trim() || null,
    phone: input.phone?.trim() || null,
    address: input.address?.trim() || null,
    notes: input.notes?.trim() || null,
    // Only sent when the form includes them, so older callers don't wipe a client's defaults.
    ...('default_currency' in input && {
      default_currency: input.default_currency || null,
      default_tax_label: input.default_tax_label?.trim() || null,
      default_tax_rate: input.default_tax_rate ?? null,
      default_due_days: input.default_due_days ?? null,
    }),
  }
  const query = input.id
    ? supabase.from('clients').update(payload).eq('id', input.id)
    : supabase.from('clients').insert(payload)
  const { data, error } = await query.select('*').single()
  check(error)
  return data as Client
}

export async function deleteClient(id: string): Promise<void> {
  const { error } = await supabase.from('clients').delete().eq('id', id)
  check(error)
}

// ---------------------------------------------------------------------------
// Invoices
// ---------------------------------------------------------------------------

const SUMMARY_COLUMNS =
  'id, number, status, issue_date, due_date, currency, total, client_id, client_name, client_company, paid_at, created_at, recurring_id, amount_paid, share_token, client_email, client_phone, payment_claimed_at, payment_claim_note, payments(amount, paid_on)'

// The invoice list can start loading as soon as we know who is signed in, alongside the profile
// (ProfileProvider), instead of after it. The first listInvoices() call within 10 s takes that result.
let invoicesPrefetch: { at: number; promise: Promise<InvoiceSummary[]> } | null = null

export function prefetchInvoices(): void {
  if (invoicesPrefetch && Date.now() - invoicesPrefetch.at < 10_000) return
  const promise = fetchInvoices()
  promise.catch(() => {}) // a failure surfaces when the page asks for the list
  invoicesPrefetch = { at: Date.now(), promise }
}

export function clearInvoicesPrefetch(): void {
  invoicesPrefetch = null
}

export async function listInvoices(): Promise<InvoiceSummary[]> {
  const pre = invoicesPrefetch
  invoicesPrefetch = null
  if (pre && Date.now() - pre.at < 10_000) return pre.promise
  return fetchInvoices()
}

async function fetchInvoices(): Promise<InvoiceSummary[]> {
  const { data, error } = await supabase
    .from('invoices')
    .select(SUMMARY_COLUMNS)
    .order('issue_date', { ascending: false })
    .order('created_at', { ascending: false })
  check(error)
  return (data ?? []) as InvoiceSummary[]
}

export type InvoiceExportRow = InvoiceSummary &
  Pick<
    Invoice,
    'subtotal' | 'tax_label' | 'tax_rate' | 'discount_type' | 'discount_value' | 'client_email' | 'payment_method' | 'payment_reference'
  >

/** Everything an accountant needs per invoice (no line items). */
export async function listInvoicesForExport(): Promise<InvoiceExportRow[]> {
  const { data, error } = await supabase
    .from('invoices')
    .select(
      `${SUMMARY_COLUMNS}, subtotal, tax_label, tax_rate, discount_type, discount_value, client_email, payment_method, payment_reference`,
    )
    .order('issue_date', { ascending: true })
    .order('created_at', { ascending: true })
  check(error)
  return (data ?? []) as InvoiceExportRow[]
}

export async function getInvoice(id: string): Promise<InvoiceWithItems> {
  const { data, error } = await supabase
    .from('invoices')
    .select('*, invoice_items(*)')
    .eq('id', id)
    .order('position', { referencedTable: 'invoice_items' })
    .maybeSingle()
  check(error)
  if (!data) throw new Error('Invoice not found.')
  return data as InvoiceWithItems
}

export interface ItemSuggestion {
  /** Full description from the most recent use (title + detail lines). */
  description: string
  title: string
  /** Latest rate per currency. */
  rates: Record<string, number>
  uses: number
  lastUsed: string
}

/** Past line items, grouped by their first line, most used and recent first. */
export async function listItemHistory(): Promise<ItemSuggestion[]> {
  const { data, error } = await supabase
    .from('invoice_items')
    .select('description, unit_price, invoices!inner(issue_date, currency)')
    .order('invoices(issue_date)', { ascending: false })
    .limit(1000)
  check(error)
  type Row = { description: string; unit_price: number; invoices: { issue_date: string; currency: string } }
  const rows = ((data ?? []) as unknown as Row[]).slice().sort((a, b) => b.invoices.issue_date.localeCompare(a.invoices.issue_date))
  const groups = new Map<string, ItemSuggestion>()
  for (const r of rows) {
    const [title] = splitDescription(r.description)
    if (!title) continue
    const key = title.toLowerCase()
    let g = groups.get(key)
    if (!g) {
      g = { description: r.description, title, rates: {}, uses: 0, lastUsed: r.invoices.issue_date }
      groups.set(key, g)
    }
    g.uses++
    if (!(r.invoices.currency in g.rates)) g.rates[r.invoices.currency] = Number(r.unit_price)
  }
  return [...groups.values()].sort((a, b) => b.uses - a.uses || b.lastUsed.localeCompare(a.lastUsed))
}

export async function saveInvoice(draft: InvoiceDraft, items: LineItem[]): Promise<string> {
  const { data, error } = await supabase.rpc('save_invoice', {
    p_invoice: draft,
    p_items: items.map(({ description, quantity, unit_price }) => ({ description, quantity, unit_price })),
  })
  check(error)
  return data as string
}

export async function updateInvoice(
  id: string,
  patch: Partial<Pick<InvoiceDraft, 'status' | 'paid_at' | 'payment_method' | 'payment_reference'>>,
): Promise<void> {
  const { error } = await supabase.from('invoices').update(patch).eq('id', id)
  check(error)
}

export async function deleteInvoice(id: string): Promise<void> {
  const { error } = await supabase.from('invoices').delete().eq('id', id)
  check(error)
}

export async function deleteInvoices(ids: string[]): Promise<void> {
  if (!ids.length) return
  const { error } = await supabase.from('invoices').delete().in('id', ids)
  check(error)
}

/** Drafts → sent (unpaid). Other statuses are left alone. */
export async function markInvoicesSent(ids: string[]): Promise<void> {
  if (!ids.length) return
  const { error } = await supabase.from('invoices').update({ status: 'unpaid' }).in('id', ids).eq('status', 'draft')
  check(error)
}

// ---------------------------------------------------------------------------
// Payments (the database keeps invoices.amount_paid / status / paid_at in step)
// ---------------------------------------------------------------------------

export async function listPayments(invoiceId: string): Promise<Payment[]> {
  const { data, error } = await supabase
    .from('payments')
    .select('id, invoice_id, amount, paid_on, method, reference, created_at')
    .eq('invoice_id', invoiceId)
    .order('paid_on')
    .order('created_at')
  check(error)
  return (data ?? []) as Payment[]
}

export async function addPayment(input: PaymentInput): Promise<void> {
  const { error } = await supabase.from('payments').insert({
    invoice_id: input.invoice_id,
    amount: round2(Number(input.amount)),
    paid_on: input.paid_on,
    method: input.method?.trim() || null,
    reference: input.reference?.trim() || null,
  })
  check(error)
}

export async function addPayments(inputs: PaymentInput[]): Promise<void> {
  if (!inputs.length) return
  const { error } = await supabase.from('payments').insert(
    inputs.map((p) => ({
      invoice_id: p.invoice_id,
      amount: round2(Number(p.amount)),
      paid_on: p.paid_on,
      method: p.method?.trim() || null,
      reference: p.reference?.trim() || null,
    })),
  )
  check(error)
}

export async function deletePayment(id: string): Promise<void> {
  const { error } = await supabase.from('payments').delete().eq('id', id)
  check(error)
}

/** "Mark as unpaid": removes every payment, which reopens the invoice. */
export async function clearPayments(invoiceId: string): Promise<void> {
  const { error } = await supabase.from('payments').delete().eq('invoice_id', invoiceId)
  check(error)
  // An invoice marked paid without payment rows (shouldn't exist after the backfill) is reopened directly.
  const { error: e2 } = await supabase
    .from('invoices')
    .update({ status: 'unpaid', paid_at: null, payment_method: null, payment_reference: null })
    .eq('id', invoiceId)
    .eq('status', 'paid')
  check(e2)
}

/** "Not received": answers the client's "I've paid", so reminders go out again and they can press it again. */
export async function dismissPaymentClaim(invoiceId: string): Promise<void> {
  const { error } = await supabase.from('invoices').update({ payment_claimed_at: null, payment_claim_note: null }).eq('id', invoiceId)
  check(error)
}

// ---------------------------------------------------------------------------
// Recurring invoices
// ---------------------------------------------------------------------------

export async function listRecurring(): Promise<RecurringTemplate[]> {
  const { data, error } = await supabase.from('recurring_invoices').select('*').order('next_run_date')
  check(error)
  return (data ?? []) as RecurringTemplate[]
}

export async function saveRecurring(input: RecurringInput): Promise<RecurringTemplate> {
  const { id, ...rest } = input
  const payload = {
    ...rest,
    name: rest.name?.trim() || null,
    client_name: rest.client_name.trim(),
    client_company: rest.client_company?.trim() || null,
    client_email: rest.client_email?.trim() || null,
    client_phone: rest.client_phone?.trim() || null,
    client_address: rest.client_address?.trim() || null,
    notes: rest.notes?.trim() || null,
    terms: rest.terms?.trim() || null,
    items: rest.items.map((i) => ({ description: i.description.trim(), quantity: Number(i.quantity), unit_price: Number(i.unit_price) })),
  }
  const query = id
    ? supabase.from('recurring_invoices').update(payload).eq('id', id)
    : supabase.from('recurring_invoices').insert(payload)
  const { data, error } = await query.select('*').single()
  check(error)
  return data as RecurringTemplate
}

export async function updateRecurring(id: string, patch: Partial<Pick<RecurringTemplate, 'active' | 'next_run_date'>>) {
  const { data, error } = await supabase.from('recurring_invoices').update(patch).eq('id', id).select('*').single()
  check(error)
  return data as RecurringTemplate
}

export async function deleteRecurring(id: string): Promise<void> {
  const { error } = await supabase.from('recurring_invoices').delete().eq('id', id)
  check(error)
}

/** Creates the template's next invoice right away; returns the new invoice id. */
export async function runRecurringNow(id: string): Promise<string> {
  const { data, error } = await supabase.rpc('run_recurring_now', { p_template_id: id })
  check(error)
  return data as string
}

// ---------------------------------------------------------------------------
// Quotes (the database numbers them and works out the totals, see prepare_quote)
// ---------------------------------------------------------------------------

const QUOTE_COLUMNS =
  'id, number, status, issue_date, valid_until, currency, total, client_id, client_name, client_company, client_email, client_phone, share_token, responded_at, invoice_id, created_at'

export async function listQuotes(): Promise<QuoteSummary[]> {
  const { data, error } = await supabase
    .from('quotes')
    .select(QUOTE_COLUMNS)
    .order('issue_date', { ascending: false })
    .order('created_at', { ascending: false })
  check(error)
  return (data ?? []) as QuoteSummary[]
}

/** Accepted, but not turned into an invoice yet. */
export async function listQuotesToInvoice(): Promise<QuoteSummary[]> {
  const { data, error } = await supabase
    .from('quotes')
    .select(QUOTE_COLUMNS)
    .eq('status', 'accepted')
    .is('invoice_id', null)
    .order('responded_at')
  check(error)
  return (data ?? []) as QuoteSummary[]
}

export async function getQuote(id: string): Promise<Quote> {
  const { data, error } = await supabase.from('quotes').select('*').eq('id', id).maybeSingle()
  check(error)
  if (!data) throw new Error('Quote not found.')
  return data as Quote
}

export async function saveQuote({ id, ...fields }: QuoteDraft): Promise<string> {
  const query = id ? supabase.from('quotes').update(fields).eq('id', id) : supabase.from('quotes').insert(fields)
  const { data, error } = await query.select('id').maybeSingle()
  check(error)
  if (!data) throw new Error('Quote not found.')
  return data.id as string
}

/** Marking it accepted or declined by hand leaves the client's name empty; the database sees to that. */
export async function setQuoteStatus(id: string, status: Quote['status']): Promise<Quote> {
  const { data, error } = await supabase.from('quotes').update({ status }).eq('id', id).select('*').single()
  check(error)
  return data as Quote
}

/** Drafts → sent. Other statuses are left alone. */
export async function markQuoteSent(id: string): Promise<void> {
  const { error } = await supabase.from('quotes').update({ status: 'sent' }).eq('id', id).eq('status', 'draft')
  check(error)
}

export async function deleteQuote(id: string): Promise<void> {
  const { error } = await supabase.from('quotes').delete().eq('id', id)
  check(error)
}

/** Copy a quote as a new draft dated today, valid for the same number of days. */
export async function duplicateQuote(q: Quote): Promise<string> {
  const today = todayISO()
  return saveQuote({
    client_id: q.client_id,
    client_name: q.client_name,
    client_company: q.client_company,
    client_email: q.client_email,
    client_phone: q.client_phone,
    client_address: q.client_address,
    number: '',
    status: 'draft',
    issue_date: today,
    valid_until: q.valid_until ? addDaysISO(today, Math.max(daysBetween(q.issue_date, q.valid_until), 0)) : null,
    currency: q.currency,
    tax_label: q.tax_label,
    tax_rate: Number(q.tax_rate),
    discount_type: q.discount_type,
    discount_value: Number(q.discount_value),
    notes: q.notes,
    terms: q.terms,
    items: q.items,
  })
}

/** Makes a draft invoice from an accepted quote (or returns the one already made) → its id. */
export async function convertQuote(id: string): Promise<string> {
  const { data, error } = await supabase.rpc('convert_quote', { p_quote_id: id })
  check(error)
  return data as string
}

export const quoteUrl = (token: string) => `${window.location.origin}/q/${token}`

/** Public. Null when the link is invalid, reset, or the quote is a draft. */
export async function getSharedQuote(token: string): Promise<SharedQuote | null> {
  const { data, error } = await supabase.rpc('get_shared_quote', { p_token: token })
  check(error)
  return (data as SharedQuote | null) ?? null
}

/** Public: the client accepts (with their name) or declines. */
export async function respondToQuote(
  token: string,
  answer: { accept: boolean; version: string; name: string; note: string },
): Promise<QuoteAnswer> {
  const { data, error } = await supabase.rpc('respond_to_quote', {
    p_token: token,
    p_accept: answer.accept,
    p_version: answer.version,
    p_name: answer.name.trim() || null,
    p_note: answer.note.trim() || null,
  })
  check(error)
  return data as QuoteAnswer
}

export async function resetQuoteLink(quoteId: string): Promise<string> {
  const token = crypto.randomUUID()
  const { error } = await supabase.from('quotes').update({ share_token: token }).eq('id', quoteId)
  check(error)
  return token
}

// ---------------------------------------------------------------------------
// Expenses and their receipts
// ---------------------------------------------------------------------------

/** Newest first; `from` limits it to that day onwards. */
export async function listExpenses(from?: string): Promise<Expense[]> {
  let query = supabase.from('expenses').select('*').order('spent_on', { ascending: false }).order('created_at', { ascending: false })
  if (from) query = query.gte('spent_on', from)
  const { data, error } = await query
  check(error)
  return (data ?? []) as Expense[]
}

export async function saveExpense({ id, ...fields }: ExpenseInput): Promise<void> {
  const { error } = id ? await supabase.from('expenses').update(fields).eq('id', id) : await supabase.from('expenses').insert(fields)
  check(error)
}

export async function deleteExpense(e: Pick<Expense, 'id' | 'receipt_path'>): Promise<void> {
  const { error } = await supabase.from('expenses').delete().eq('id', e.id)
  check(error)
  if (e.receipt_path) await deleteReceipt(e.receipt_path)
}

const receipts = () => supabase.storage.from('invoice-receipts')

const EXTENSIONS: Record<string, string> = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }

/** Stores a receipt (or a picture in an idea) in the user's own folder → its path. */
export async function uploadReceipt(userId: string, file: Blob): Promise<string> {
  const path = `${userId}/${crypto.randomUUID()}.${EXTENSIONS[file.type] ?? 'jpg'}`
  const { error } = await receipts().upload(path, file, { contentType: file.type })
  if (error) throw new Error(`The file couldn’t be uploaded: ${error.message}`)
  return path
}

/** Nothing refers to the file any more, so a failure only leaves an unused file behind. */
export async function deleteReceipt(path: string): Promise<void> {
  await receipts().remove([path]).catch(() => {})
}

/** A link to a private file that works for five minutes (or `seconds`). */
export async function receiptUrl(path: string, seconds = 300): Promise<string> {
  const { data, error } = await receipts().createSignedUrl(path, seconds)
  if (error) throw new Error(`The file couldn’t be opened: ${error.message}`)
  return data.signedUrl
}

// ---------------------------------------------------------------------------
// Share links
// ---------------------------------------------------------------------------

export const shareUrl = (token: string) => `${window.location.origin}/i/${token}`

/** Public: works signed in or out. Null when the link is invalid, reset, or the invoice is a draft. */
export async function getSharedInvoice(token: string): Promise<SharedInvoice | null> {
  const { data, error } = await supabase.rpc('get_shared_invoice', { p_token: token })
  check(error)
  return (data as SharedInvoice | null) ?? null
}

/** Public: the client says they've paid. False when the link no longer leads to an unpaid invoice. */
export async function claimPayment(token: string, reference: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('claim_payment', { p_token: token, p_reference: reference.trim() || null })
  check(error)
  return !!data
}

/** Makes the old link stop working. */
export async function resetShareLink(invoiceId: string): Promise<string> {
  const token = crypto.randomUUID()
  const { error } = await supabase.from('invoices').update({ share_token: token }).eq('id', invoiceId)
  check(error)
  return token
}

// ---------------------------------------------------------------------------
// Emails to clients (sent by the Worker, see worker/clientEmail.ts)
// ---------------------------------------------------------------------------

export async function sendClientEmail(input: { kind: ClientMessageKind; id: string; to: string; message: string }): Promise<void> {
  const res = await fetch('/api/email', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (res.ok) return
  const body = (await res.json().catch(() => null)) as { error?: string } | null
  throw new Error(body?.error ?? 'The email couldn’t be sent. Please try again.')
}

let emailStatus: Promise<boolean> | null = null

/** Whether this server can email clients. Asked once per visit. */
export function emailConfigured(): Promise<boolean> {
  emailStatus ??= fetch('/api/email/status')
    .then((r) => {
      if (!r.ok) throw new Error('Could not check email sending.')
      return r.json() as Promise<{ configured: boolean }>
    })
    .then((b) => b.configured)
    .catch((err) => {
      emailStatus = null
      throw err
    })
  return emailStatus
}

/** Emails sent (or queued) to the client about an invoice, newest first. */
export async function listInvoiceEmails(invoiceId: string): Promise<ClientEmail[]> {
  const { data, error } = await supabase.rpc('invoice_emails', { p_invoice_id: invoiceId })
  check(error)
  return (data ?? []) as ClientEmail[]
}

export async function listQuoteEmails(quoteId: string): Promise<ClientEmail[]> {
  const { data, error } = await supabase.rpc('quote_emails', { p_quote_id: quoteId })
  check(error)
  return (data ?? []) as ClientEmail[]
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

const FUNCTIONS_URL = `${import.meta.env.VITE_SUPABASE_URL ?? ''}/functions/v1`
const PUBLIC_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ''

export async function getNotificationSettings(): Promise<NotificationSettings | null> {
  const { data, error } = await supabase
    .from('notification_settings')
    .select('user_id, telegram_chat_id, notify_created, notify_overdue, notify_paid, notify_client_actions, client_reminders, remind_days_before, remind_days_after')
    .maybeSingle()
  check(error)
  return (data as NotificationSettings) ?? null
}

/** Insert-or-update the user's toggles (chat id is never written from the browser). */
export async function saveNotificationPrefs(userId: string, exists: boolean, prefs: NotificationPrefs): Promise<void> {
  const { error } = exists
    ? await supabase.from('notification_settings').update(prefs).eq('user_id', userId)
    : await supabase.from('notification_settings').insert({ user_id: userId, ...prefs })
  check(error)
}

export async function createTelegramLink(): Promise<string> {
  const { data, error } = await supabase.rpc('create_telegram_link')
  check(error)
  return data as string
}

export async function disconnectTelegram(): Promise<void> {
  const { error } = await supabase.rpc('disconnect_telegram')
  check(error)
}

/** Queues a test message and asks the dispatcher to send it right away. */
export async function sendTestNotification(): Promise<boolean> {
  const { data, error } = await supabase.rpc('send_test_notification')
  check(error)
  if (data) await flushNotifications()
  return !!data
}

/** Runs the dispatcher now instead of waiting for the 5-minute schedule (best effort). */
export async function flushNotifications(): Promise<void> {
  await fetch(`${FUNCTIONS_URL}/notify-dispatch`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${PUBLIC_KEY}`, apikey: PUBLIC_KEY, 'Content-Type': 'application/json' },
    body: '{}',
  }).catch(() => undefined)
}

/** Which delivery channels the server has keys for, and the Telegram bot's username. */
export async function notificationChannels(): Promise<{ telegram: boolean; email: boolean; botUsername: string | null }> {
  const [dispatch, email, bot] = await Promise.all([
    fetch(`${FUNCTIONS_URL}/notify-dispatch`, { headers: { Authorization: `Bearer ${PUBLIC_KEY}`, apikey: PUBLIC_KEY } })
      .then((r) => (r.ok ? r.json() : { telegram: false }))
      .catch(() => ({ telegram: false })),
    emailConfigured().catch(() => false),
    fetch(`${FUNCTIONS_URL}/telegram-webhook`)
      .then((r) => (r.ok ? r.json() : { configured: false }))
      .catch(() => ({ configured: false })),
  ])
  return { telegram: !!dispatch.telegram && !!bot.configured, email, botUsername: bot.username ?? null }
}

/** Copy an invoice as a new draft dated today, keeping the same payment window. */
export async function duplicateInvoice(inv: InvoiceWithItems): Promise<string> {
  const today = todayISO()
  const termDays = inv.due_date ? daysBetween(inv.issue_date, inv.due_date) : null
  const { id: _id, ...copy } = draftFromInvoice(inv)
  return saveInvoice(
    {
      ...copy,
      number: '',
      status: 'draft',
      issue_date: today,
      due_date: termDays === null ? null : addDaysISO(today, termDays),
      paid_at: null,
      payment_method: null,
      payment_reference: null,
    },
    inv.invoice_items,
  )
}

export function draftFromInvoice(inv: InvoiceWithItems): InvoiceDraft {
  return {
    id: inv.id,
    client_id: inv.client_id,
    client_name: inv.client_name,
    client_company: inv.client_company,
    client_email: inv.client_email,
    client_phone: inv.client_phone ?? null,
    client_address: inv.client_address,
    number: inv.number,
    status: inv.status,
    issue_date: inv.issue_date,
    due_date: inv.due_date,
    currency: inv.currency,
    tax_label: inv.tax_label,
    tax_rate: Number(inv.tax_rate),
    discount_type: inv.discount_type,
    discount_value: Number(inv.discount_value),
    notes: inv.notes,
    terms: inv.terms,
    paid_at: inv.paid_at,
    payment_method: inv.payment_method,
    payment_reference: inv.payment_reference,
  }
}

export function docDataFromInvoice(inv: InvoiceWithItems): DocData {
  const { id: _id, client_id: _client, ...rest } = draftFromInvoice(inv)
  return {
    ...rest,
    amount_paid: Number(inv.amount_paid) || 0,
    items: inv.invoice_items.map((i) => ({
      description: i.description,
      quantity: Number(i.quantity),
      unit_price: Number(i.unit_price),
    })),
  }
}
