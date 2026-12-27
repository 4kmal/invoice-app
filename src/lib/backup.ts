// Full-account backup (JSON) and restore, plus client CSV export/import.
// Import only ever adds: nothing that exists is changed or removed.
import { addPayments, listClients, listExpenses, listInvoices, listQuotes, listRecurring, saveClient, saveInvoice, saveRecurring, updateProfile } from './api'
import { downloadCsv, downloadFile, parseCsv } from './csv'
import { partMissing } from './loadPart'
import { supabase } from './supabase'
import { todayISO } from './format'
import type { IdeaBank } from './ideas'
import { hasIdeaBank } from './useIdeaBank'
import type { BusinessProfile, Client, ClientInput, Expense, Invoice, LineItem, Payment, Quote, RecurringTemplate } from './types'

export interface BackupInvoice extends Invoice {
  items: LineItem[]
  payments: Pick<Payment, 'amount' | 'paid_on' | 'method' | 'reference'>[]
}

export interface BackupFile {
  app: 'invoice-app'
  version: 1
  exported_at: string
  profile: Omit<BusinessProfile, 'user_id'>
  clients: Client[]
  invoices: BackupInvoice[]
  recurring: RecurringTemplate[]
  /** Missing in backups made before quotes existed. */
  quotes?: Quote[]
  /** Missing in backups made before expenses existed. Receipt files are never included. */
  expenses?: Expense[]
  /** Only from an account with an idea bank. Pictures are never included. */
  ideas?: IdeaBank
}

/** The same purchase, for skipping what a restore already added. */
const expenseKey = (e: Expense) => JSON.stringify([e.spent_on, Number(e.amount), e.currency, e.category, e.vendor, e.note])

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export async function buildBackup(profile: BusinessProfile, includeLogo: boolean): Promise<BackupFile> {
  const [ideas, clients, recurring, expenses, invRes, quoteRes] = await Promise.all([
    hasIdeaBank(profile.user_id).then(async (has) => (has ? (await import('./ideas').catch(partMissing)).ideasForBackup() : undefined)),
    listClients(),
    listRecurring(),
    listExpenses(),
    supabase
      .from('invoices')
      .select('*, invoice_items(description, quantity, unit_price, position), payments(amount, paid_on, method, reference)')
      .order('issue_date'),
    supabase.from('quotes').select('*').order('issue_date'),
  ])
  if (invRes.error) throw new Error(invRes.error.message)
  if (quoteRes.error) throw new Error(quoteRes.error.message)
  type Row = Invoice & {
    invoice_items: (LineItem & { position: number })[]
    payments: BackupInvoice['payments'] | null
  }
  const invoices = ((invRes.data ?? []) as Row[]).map(({ invoice_items, payments, ...inv }) => ({
    ...inv,
    items: [...invoice_items]
      .sort((a, b) => a.position - b.position)
      .map(({ description, quantity, unit_price }) => ({ description, quantity: Number(quantity), unit_price: Number(unit_price) })),
    payments: (payments ?? []).map((p) => ({ ...p, amount: Number(p.amount) })),
  }))
  const { user_id: _uid, ...rest } = profile
  return {
    app: 'invoice-app',
    version: 1,
    exported_at: new Date().toISOString(),
    profile: { ...rest, logo_data: includeLogo ? rest.logo_data : null, payment_qr: includeLogo ? rest.payment_qr : null },
    clients,
    invoices,
    recurring,
    quotes: (quoteRes.data ?? []) as Quote[],
    expenses: expenses.map((e) => ({ ...e, receipt_path: null })),
    ideas,
  }
}

export async function downloadBackup(profile: BusinessProfile, includeLogo: boolean): Promise<BackupFile> {
  const backup = await buildBackup(profile, includeLogo)
  downloadFile(`invoice-app-backup-${todayISO()}.json`, JSON.stringify(backup, null, 2), 'application/json')
  return backup
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

/** Parses and checks a backup file; throws a readable error when it isn't one. */
export function parseBackup(text: string): BackupFile {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error("This file isn't valid JSON.")
  }
  const b = data as Partial<BackupFile>
  if (!b || b.app !== 'invoice-app') throw new Error("This isn't an Invoice App backup file.")
  if (b.version !== 1) throw new Error(`This backup is from a newer version (${String(b.version)}). Update the app and try again.`)
  if (!Array.isArray(b.clients) || !Array.isArray(b.invoices) || !Array.isArray(b.recurring) || !b.profile
    || (b.ideas && (!Array.isArray(b.ideas.tabs) || !Array.isArray(b.ideas.cards)))) {
    throw new Error('This backup file is incomplete.')
  }
  return b as BackupFile
}

export interface ImportResult {
  clientsAdded: number
  clientsMatched: number
  invoicesAdded: number
  recurringAdded: number
  quotesAdded: number
  expensesAdded: number
  ideasAdded: number
  profileRestored: boolean
  skipped: string[]
}

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase()

/** Key used to spot a client that already exists: email, or name when there's no email. */
const clientKey = (c: Pick<Client, 'name' | 'email'>) => (c.email ? `e:${norm(c.email)}` : `n:${norm(c.name)}`)

/**
 * Adds what's in the backup to the signed-in account.
 * - Clients that already exist (same email, or same name without email) are reused.
 * - Invoices and quotes whose number is already taken are skipped.
 * - Recurring schedules are added paused, so nothing is created twice by surprise.
 * - Business details are only filled in when yours are still blank.
 */
export async function importBackup(
  backup: BackupFile,
  profile: BusinessProfile,
  onProgress?: (done: number, total: number) => void,
): Promise<{ result: ImportResult; profile: BusinessProfile | null }> {
  const result: ImportResult = { clientsAdded: 0, clientsMatched: 0, invoicesAdded: 0, recurringAdded: 0, quotesAdded: 0, expensesAdded: 0, ideasAdded: 0, profileRestored: false, skipped: [] }
  const quotes = backup.quotes ?? []
  const expenses = backup.expenses ?? []
  const ideas = backup.ideas?.cards.length ?? 0
  const total = backup.clients.length + backup.invoices.length + backup.recurring.length + quotes.length + expenses.length + ideas
  let done = 0
  const tick = () => onProgress?.(++done, total)

  // Business details: only into an empty profile.
  let newProfile: BusinessProfile | null = null
  if (!profile.business_name && backup.profile.business_name) {
    const { next_invoice_number: _n, invoice_prefix: _p, next_quote_number: _q, quote_prefix: _x, ...details } = backup.profile
    newProfile = await updateProfile(profile.user_id, {
      ...details,
      logo_data: details.logo_data ?? profile.logo_data,
      payment_qr: details.payment_qr ?? profile.payment_qr,
    })
    result.profileRestored = true
  }

  // Clients
  const existing = await listClients()
  const byKey = new Map(existing.map((c) => [clientKey(c), c.id]))
  const clientMap = new Map<string, string>() // backup id → id in this account
  for (const c of backup.clients) {
    const key = clientKey(c)
    const found = byKey.get(key)
    if (found) {
      clientMap.set(c.id, found)
      result.clientsMatched++
    } else {
      try {
        const saved = await saveClient(clientInput(c))
        clientMap.set(c.id, saved.id)
        byKey.set(key, saved.id)
        result.clientsAdded++
      } catch (err) {
        result.skipped.push(`Client “${c.name}”: ${(err as Error).message}`)
      }
    }
    tick()
  }

  // Invoices
  const invoiceMap = new Map<string, string>() // for the quotes they were made from
  const here = await listInvoices()
  const taken = new Set(here.map((i) => i.number.toLowerCase()))
  for (const inv of backup.invoices) {
    tick()
    if (taken.has(inv.number.toLowerCase())) {
      // The same invoice, not just the same number: its quote stays linked to it.
      const same = here.find((i) => i.number === inv.number && i.issue_date === inv.issue_date && Number(i.total) === Number(inv.total))
      if (same) invoiceMap.set(inv.id, same.id)
      result.skipped.push(`Invoice ${inv.number}: that number is already used.`)
      continue
    }
    if (!inv.items?.length) {
      result.skipped.push(`Invoice ${inv.number}: it has no line items.`)
      continue
    }
    try {
      const payments = inv.payments ?? []
      // With payment rows, the database works out paid/part-paid; without them, keep the status as it was.
      const usePayments = payments.length > 0
      const id = await saveInvoice(
        {
          client_id: inv.client_id ? (clientMap.get(inv.client_id) ?? null) : null,
          client_name: inv.client_name,
          client_company: inv.client_company,
          client_email: inv.client_email,
          client_phone: inv.client_phone ?? null,
          client_address: inv.client_address,
          number: inv.number,
          status: usePayments ? (inv.status === 'draft' ? 'draft' : 'unpaid') : inv.status,
          issue_date: inv.issue_date,
          due_date: inv.due_date,
          currency: inv.currency,
          tax_label: inv.tax_label,
          tax_rate: Number(inv.tax_rate),
          discount_type: inv.discount_type,
          discount_value: Number(inv.discount_value),
          notes: inv.notes,
          terms: inv.terms,
          paid_at: usePayments ? null : inv.paid_at,
          payment_method: usePayments ? null : inv.payment_method,
          payment_reference: usePayments ? null : inv.payment_reference,
        },
        inv.items,
      )
      if (usePayments) {
        await addPayments(payments.map((p) => ({ invoice_id: id, amount: Number(p.amount), paid_on: p.paid_on, method: p.method, reference: p.reference })))
      }
      taken.add(inv.number.toLowerCase())
      invoiceMap.set(inv.id, id)
      result.invoicesAdded++
    } catch (err) {
      result.skipped.push(`Invoice ${inv.number}: ${(err as Error).message}`)
    }
  }

  // Quotes, with the client's answer
  const takenQuotes = new Set(quotes.length ? (await listQuotes()).map((q) => q.number.toLowerCase()) : [])
  for (const q of quotes) {
    tick()
    if (takenQuotes.has(q.number.toLowerCase())) {
      result.skipped.push(`Quote ${q.number}: that number is already used.`)
      continue
    }
    const { id: _id, user_id: _u, share_token: _s, subtotal: _sub, total: _t, created_at: _c, updated_at: _up, ...fields } = q
    const { error } = await supabase.from('quotes').insert({
      ...fields,
      client_id: q.client_id ? (clientMap.get(q.client_id) ?? null) : null,
      invoice_id: q.invoice_id ? (invoiceMap.get(q.invoice_id) ?? null) : null,
    })
    if (error) {
      result.skipped.push(`Quote ${q.number}: ${error.message}`)
      continue
    }
    takenQuotes.add(q.number.toLowerCase())
    result.quotesAdded++
  }

  // Expenses. They have no number, so ones already here are recognised by their details.
  const spent = new Set(expenses.length ? (await listExpenses()).map(expenseKey) : [])
  for (const e of expenses) {
    tick()
    const label = `Expense ${e.spent_on} ${e.vendor ?? e.category}`
    if (spent.has(expenseKey(e))) {
      result.skipped.push(`${label}: already here.`)
      continue
    }
    const { id: _id, user_id: _u, created_at: _c, updated_at: _up, ...fields } = e as Expense & { updated_at?: string }
    const { error } = await supabase
      .from('expenses')
      .insert({ ...fields, receipt_path: null, client_id: e.client_id ? (clientMap.get(e.client_id) ?? null) : null })
    if (error) result.skipped.push(`${label}: ${error.message}`)
    else result.expensesAdded++
  }

  // Recurring schedules (paused)
  const existingRecurring = await listRecurring()
  const recurringKey = (r: Pick<RecurringTemplate, 'name' | 'client_name'>) => `${norm(r.name)}|${norm(r.client_name)}`
  const haveRecurring = new Set(existingRecurring.map(recurringKey))
  for (const r of backup.recurring) {
    tick()
    if (haveRecurring.has(recurringKey(r))) {
      result.skipped.push(`Recurring “${r.name || r.client_name}”: you already have one like it.`)
      continue
    }
    try {
      const { id: _id, user_id: _u, last_run_at: _l, last_error: _e, created_at: _c, ...rest } = r
      await saveRecurring({ ...rest, client_id: r.client_id ? (clientMap.get(r.client_id) ?? null) : null, active: false })
      result.recurringAdded++
    } catch (err) {
      result.skipped.push(`Recurring “${r.name || r.client_name}”: ${(err as Error).message}`)
    }
  }

  // Ideas
  if (backup.ideas) {
    if (await hasIdeaBank(profile.user_id)) {
      const { added, skipped } = await (await import('./ideas').catch(partMissing)).importIdeas(backup.ideas, tick)
      result.ideasAdded = added
      result.skipped.push(...skipped)
    } else if (ideas) result.skipped.push(`${ideas} idea card${ideas === 1 ? '' : 's'}: this account has no idea bank.`)
  }

  return { result, profile: newProfile }
}

function clientInput(c: Client): ClientInput {
  return {
    name: c.name,
    company: c.company,
    email: c.email,
    phone: c.phone,
    address: c.address,
    notes: c.notes,
    default_currency: c.default_currency ?? null,
    default_tax_label: c.default_tax_label ?? null,
    default_tax_rate: c.default_tax_rate ?? null,
    default_due_days: c.default_due_days ?? null,
  }
}

// ---------------------------------------------------------------------------
// Clients CSV
// ---------------------------------------------------------------------------

const CLIENT_COLUMNS = ['Name', 'Company', 'Email', 'Phone', 'Address', 'Notes'] as const

export async function downloadClientsCsv(): Promise<number> {
  const clients = await listClients()
  downloadCsv(`clients-${todayISO()}.csv`, [
    [...CLIENT_COLUMNS],
    ...clients.map((c) => [c.name, c.company, c.email, c.phone, c.address, c.notes]),
  ])
  return clients.length
}

export interface ClientCsvRow {
  name: string
  company: string | null
  email: string | null
  phone: string | null
  address: string | null
  notes: string | null
}

/** Reads a clients CSV. Column order doesn't matter; headers are matched by name (Name is required). */
export function parseClientsCsv(text: string): ClientCsvRow[] {
  const [header, ...rows] = parseCsv(text).filter((r) => r.some((v) => v.trim()))
  if (!header) throw new Error('The file is empty.')
  const idx = (name: string) => header.findIndex((h) => norm(h) === name)
  const col = {
    name: idx('name'),
    company: idx('company'),
    email: idx('email'),
    phone: idx('phone'),
    address: idx('address'),
    notes: idx('notes'),
  }
  if (col.name < 0) throw new Error('No “Name” column found. The first row must be the column headings.')
  const get = (r: string[], i: number) => (i >= 0 ? r[i]?.trim() || null : null)
  return rows
    .map((r) => ({
      name: get(r, col.name) ?? '',
      company: get(r, col.company),
      email: get(r, col.email),
      phone: get(r, col.phone),
      address: get(r, col.address),
      notes: get(r, col.notes),
    }))
    .filter((r) => r.name)
}

export async function importClients(rows: ClientCsvRow[]): Promise<{ added: number; skipped: number }> {
  const existing = await listClients()
  const keys = new Set(existing.map(clientKey))
  let added = 0
  let skipped = 0
  for (const r of rows) {
    const key = clientKey(r)
    if (keys.has(key)) {
      skipped++
      continue
    }
    await saveClient(r)
    keys.add(key)
    added++
  }
  return { added, skipped }
}
