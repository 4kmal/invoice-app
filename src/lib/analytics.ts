// Pure analytics over invoice summaries, for Insights, the Dashboard and Clients.
// Everything works in ONE currency at a time (amounts in different currencies are never added).
// Dates are plain YYYY-MM-DD strings compared lexically, like the rest of the app.

import { addDaysISO, balanceDue, daysBetween, parseISODate } from './format'
import { round2 } from './totals'
import type { Client, Expense, InvoiceSummary } from './types'

type Exp = Pick<Expense, 'spent_on' | 'amount' | 'currency' | 'category'>

type Inv = Pick<
  InvoiceSummary,
  'id' | 'number' | 'status' | 'issue_date' | 'due_date' | 'paid_at' | 'currency' | 'total' | 'client_id' | 'client_name' | 'client_company'
> &
  Partial<Pick<InvoiceSummary, 'amount_paid' | 'payments'>>

/**
 * Money received on an invoice, on the days it arrived. Deposits count when they land, not when the
 * invoice is finally settled. A paid invoice without payment rows (restored from an old backup) counts
 * once, in full, on its payment date.
 */
export function receipts(inv: Pick<Inv, 'status' | 'total' | 'paid_at' | 'issue_date' | 'payments'>): { amount: number; paid_on: string }[] {
  if (inv.payments?.length) return inv.payments.map((p) => ({ amount: Number(p.amount), paid_on: p.paid_on }))
  return inv.status === 'paid' ? [{ amount: Number(inv.total), paid_on: inv.paid_at ?? inv.issue_date }] : []
}

/** Payments received between two dates (inclusive), each with its invoice's currency. */
export function receiptsBetween(invoices: Inv[], from: string, to: string): { currency: string; total: number }[] {
  return invoices.flatMap((i) =>
    receipts(i)
      .filter((r) => r.paid_on >= from && r.paid_on <= to)
      .map((r) => ({ currency: i.currency, total: r.amount })),
  )
}

// ---------------------------------------------------------------------------
// Months
// ---------------------------------------------------------------------------

export const monthKey = (iso: string) => iso.slice(0, 7)

/** The last `count` month keys ending with today's month, oldest first: ['2025-12', …, '2026-11']. */
export function lastMonths(today: string, count: number): string[] {
  const d = parseISODate(today)
  const out: string[] = []
  for (let i = count - 1; i >= 0; i--) {
    const m = new Date(d.getFullYear(), d.getMonth() - i, 1)
    out.push(`${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`)
  }
  return out
}

export function monthLabel(key: string, withYear = false): string {
  const [y, m] = key.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('en-GB', withYear ? { month: 'short', year: 'numeric' } : { month: 'short' })
}

/** Currencies used by non-draft invoices (most used first), then any used only by expenses. */
export function currenciesUsed(invoices: Inv[], expenses: Exp[] = []): string[] {
  const counts = new Map<string, number>()
  for (const i of invoices) if (i.status !== 'draft') counts.set(i.currency, (counts.get(i.currency) ?? 0) + 1)
  for (const e of expenses) if (!counts.has(e.currency)) counts.set(e.currency, 0)
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c)
}

// ---------------------------------------------------------------------------
// Income over time
// ---------------------------------------------------------------------------

export interface MonthPoint {
  month: string // YYYY-MM
  label: string // "Nov" (or "Nov 2026" when the range spans years)
  invoiced: number // non-draft invoices by issue date
  received: number // payments by the date they arrived
  expenses: number // by the date they were paid
  profit: number // received − expenses
}

export function monthlySeries(invoices: Inv[], today: string, months: number, currency: string, expenses: Exp[] = []): MonthPoint[] {
  const keys = lastMonths(today, months)
  const rows = new Map(keys.map((k) => [k, { invoiced: 0, received: 0, expenses: 0 }]))
  for (const e of expenses) {
    const row = e.currency === currency ? rows.get(monthKey(e.spent_on)) : undefined
    if (row) row.expenses += Number(e.amount)
  }
  for (const inv of invoices) {
    if (inv.currency !== currency) continue
    if (inv.status !== 'draft') {
      const row = rows.get(monthKey(inv.issue_date))
      if (row) row.invoiced += Number(inv.total)
    }
    for (const r of receipts(inv)) {
      const row = rows.get(monthKey(r.paid_on))
      if (row) row.received += r.amount
    }
  }
  const spansYears = keys[0].slice(0, 4) !== keys[keys.length - 1].slice(0, 4)
  return keys.map((k) => {
    const r = rows.get(k)!
    return {
      month: k,
      label: monthLabel(k, spansYears && (k.endsWith('-01') || k === keys[0])),
      invoiced: round2(r.invoiced),
      received: round2(r.received),
      expenses: round2(r.expenses),
      profit: round2(r.received - r.expenses),
    }
  })
}

// ---------------------------------------------------------------------------
// Expenses
// ---------------------------------------------------------------------------

/** Money spent per category between two dates (inclusive), largest first. */
export function expenseShares(expenses: Exp[], from: string, to: string, currency: string) {
  const map = new Map<string, { category: string; amount: number; count: number }>()
  for (const e of expenses) {
    if (e.currency !== currency || e.spent_on < from || e.spent_on > to) continue
    const row = map.get(e.category) ?? { category: e.category, amount: 0, count: 0 }
    row.amount += Number(e.amount)
    row.count++
    map.set(e.category, row)
  }
  const total = round2([...map.values()].reduce((s, r) => s + r.amount, 0))
  const rows = [...map.values()]
    .sort((a, b) => b.amount - a.amount)
    .map((r) => ({ ...r, amount: round2(r.amount), share: total > 0 ? r.amount / total : 0 }))
  return { rows, total }
}

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------

/** Saved clients are keyed by id; one-off clients by their name. */
export const clientKey = (i: Pick<Inv, 'client_id' | 'client_name'>) => i.client_id ?? `name:${(i.client_name ?? '').trim().toLowerCase() || 'unknown'}`

export interface ClientShare {
  key: string
  name: string
  company: string | null
  amount: number
  share: number // 0..1
  count: number
}

/** Money received per client between two dates (inclusive), largest first. */
export function clientShares(invoices: Inv[], from: string, to: string, currency: string) {
  const map = new Map<string, ClientShare>()
  for (const inv of invoices) {
    if (inv.currency !== currency) continue
    const received = receipts(inv).filter((r) => r.paid_on >= from && r.paid_on <= to)
    if (!received.length) continue
    const key = clientKey(inv)
    const row = map.get(key) ?? { key, name: inv.client_name || 'No client', company: inv.client_company, amount: 0, share: 0, count: 0 }
    row.amount += received.reduce((s, r) => s + r.amount, 0)
    row.count++
    map.set(key, row)
  }
  const rows = [...map.values()].sort((a, b) => b.amount - a.amount)
  const total = rows.reduce((s, r) => s + r.amount, 0)
  for (const r of rows) {
    r.amount = round2(r.amount)
    r.share = total > 0 ? r.amount / total : 0
  }
  const top = rows[0]
  return {
    rows,
    total: round2(total),
    /** One client brings in half or more of the income: a dependency risk. */
    concentrated: !!top && top.share >= 0.5,
  }
}

// ---------------------------------------------------------------------------
// Payment behaviour
// ---------------------------------------------------------------------------

/** Days after the due date an invoice was paid (negative = early). "On receipt" counts from the issue date. */
export const daysLate = (i: Pick<Inv, 'issue_date' | 'due_date' | 'paid_at'>) =>
  i.paid_at ? daysBetween(i.due_date ?? i.issue_date, i.paid_at) : null

export interface PaymentBehaviour {
  key: string
  name: string
  paidCount: number
  lateCount: number
  avgDaysLate: number // rounded to 1 decimal; negative = pays early on average
  avgDaysToPay: number // issue → payment
}

export function paymentBehaviour(invoices: Inv[]): PaymentBehaviour[] {
  const map = new Map<string, { name: string; late: number[]; toPay: number[] }>()
  for (const inv of invoices) {
    if (inv.status !== 'paid' || !inv.paid_at) continue
    const key = clientKey(inv)
    const row = map.get(key) ?? { name: inv.client_name || 'No client', late: [], toPay: [] }
    row.late.push(daysLate(inv)!)
    row.toPay.push(daysBetween(inv.issue_date, inv.paid_at))
    map.set(key, row)
  }
  const avg = (xs: number[]) => Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10
  return [...map.entries()]
    .map(([key, r]) => ({
      key,
      name: r.name,
      paidCount: r.late.length,
      lateCount: r.late.filter((d) => d > 0).length,
      avgDaysLate: avg(r.late),
      avgDaysToPay: avg(r.toPay),
    }))
    .sort((a, b) => b.avgDaysLate - a.avgDaysLate)
}

// ---------------------------------------------------------------------------
// Unpaid: aging and forecast
// ---------------------------------------------------------------------------

export type AgingKey = 'current' | 'd1_30' | 'd31_60' | 'd61'
export interface AgingBucket {
  key: AgingKey
  label: string
  amount: number
  count: number
}

/** Unpaid (sent) invoices grouped by how far past due they are. Drafts are not counted. */
export function agingBuckets(invoices: Inv[], today: string, currency: string): AgingBucket[] {
  const buckets: AgingBucket[] = [
    { key: 'current', label: 'Not due yet', amount: 0, count: 0 },
    { key: 'd1_30', label: '1–30 days overdue', amount: 0, count: 0 },
    { key: 'd31_60', label: '31–60 days overdue', amount: 0, count: 0 },
    { key: 'd61', label: '61+ days overdue', amount: 0, count: 0 },
  ]
  for (const inv of invoices) {
    if (inv.status !== 'unpaid' || inv.currency !== currency) continue
    const over = daysBetween(inv.due_date ?? inv.issue_date, today)
    const b = over <= 0 ? buckets[0] : over <= 30 ? buckets[1] : over <= 60 ? buckets[2] : buckets[3]
    b.amount += balanceDue(inv)
    b.count++
  }
  for (const b of buckets) b.amount = round2(b.amount)
  return buckets
}

export interface ExpectedPayment {
  id: string
  label: string // invoice number or template name
  client: string
  amount: number
  dueDate: string
  expectedDate: string
  overdue: boolean
  projected: boolean // true for not-yet-created recurring invoices
}

export type ForecastKey = 'now' | 'd30' | 'd60' | 'd90'
export interface ForecastBucket {
  key: ForecastKey
  label: string
  amount: number
  count: number
}

/**
 * Money expected in the next 90 days: each unpaid invoice lands on its due date plus that client's
 * average lateness (never before today). Overdue invoices count as "expected now".
 * `projected` adds future invoices that don't exist yet (e.g. recurring templates).
 */
export function cashForecast(
  invoices: Inv[],
  today: string,
  currency: string,
  behaviour: PaymentBehaviour[] = [],
  projected: Omit<ExpectedPayment, 'expectedDate' | 'overdue' | 'projected'>[] = [],
) {
  const lateBy = new Map(behaviour.map((b) => [b.key, Math.max(0, Math.round(b.avgDaysLate))]))
  const items: ExpectedPayment[] = []
  for (const inv of invoices) {
    if (inv.status !== 'unpaid' || inv.currency !== currency) continue
    const due = inv.due_date ?? inv.issue_date
    const overdue = due < today
    // Overdue → "chase now" (today). Not yet due → due date pushed back by the client's usual lateness.
    const shifted = overdue ? today : addDaysISO(due, lateBy.get(clientKey(inv)) ?? 0)
    items.push({
      id: inv.id,
      label: inv.number,
      client: inv.client_name || 'No client',
      amount: balanceDue(inv),
      dueDate: due,
      expectedDate: shifted,
      overdue,
      projected: false,
    })
  }
  for (const p of projected) {
    items.push({ ...p, expectedDate: p.dueDate < today ? today : p.dueDate, overdue: false, projected: true })
  }
  items.sort((a, b) => a.expectedDate.localeCompare(b.expectedDate))

  const buckets: ForecastBucket[] = [
    { key: 'now', label: 'Overdue — chase now', amount: 0, count: 0 },
    { key: 'd30', label: 'Next 30 days', amount: 0, count: 0 },
    { key: 'd60', label: 'In 31–60 days', amount: 0, count: 0 },
    { key: 'd90', label: 'In 61–90 days', amount: 0, count: 0 },
  ]
  const inHorizon: ExpectedPayment[] = []
  for (const it of items) {
    const days = daysBetween(today, it.expectedDate)
    const b = it.overdue ? buckets[0] : days <= 30 ? buckets[1] : days <= 60 ? buckets[2] : days <= 90 ? buckets[3] : null
    if (!b) continue
    b.amount += it.amount
    b.count++
    inHorizon.push(it)
  }
  for (const b of buckets) b.amount = round2(b.amount)
  return { buckets, items: inHorizon, total: round2(buckets.reduce((s, b) => s + b.amount, 0)) }
}

// ---------------------------------------------------------------------------
// Goals, tax and rates
// ---------------------------------------------------------------------------

function receivedBetween(invoices: Inv[], from: string, to: string, currency: string): number {
  return round2(receiptsBetween(invoices, from, to).reduce((s, r) => (r.currency === currency ? s + r.total : s), 0))
}

function invoicedBetween(invoices: Inv[], from: string, to: string, currency: string): number {
  let sum = 0
  for (const i of invoices) {
    if (i.currency === currency && i.status !== 'draft' && i.issue_date >= from && i.issue_date <= to) sum += Number(i.total)
  }
  return round2(sum)
}

const monthStart = (today: string) => `${today.slice(0, 7)}-01`
const yearStart = (today: string) => `${today.slice(0, 4)}-01-01`

export function goalProgress(invoices: Inv[], today: string, goal: number, currency: string) {
  const received = receivedBetween(invoices, monthStart(today), today, currency)
  const invoiced = invoicedBetween(invoices, monthStart(today), today, currency)
  return {
    goal,
    received,
    invoiced,
    /** 0..1+ — received as a share of the goal. */
    progress: goal > 0 ? received / goal : 0,
    remaining: round2(Math.max(goal - received, 0)),
    /** How much more needs invoicing this month to be able to reach the goal. */
    toInvoice: round2(Math.max(goal - invoiced, 0)),
  }
}

/** A share of what's left after expenses, never below zero. An estimate: not every cost is deductible. */
export function taxReserve(invoices: Inv[], today: string, pct: number, currency: string, expenses: Exp[] = []) {
  const rate = Math.min(Math.max(pct, 0), 100) / 100
  const since = (from: string) => {
    const received = receivedBetween(invoices, from, today, currency)
    const spent = expenseShares(expenses, from, today, currency).total
    return { received, spent, reserve: round2(Math.max(received - spent, 0) * rate) }
  }
  const month = since(monthStart(today))
  const year = since(yearStart(today))
  return { pct, month: month.reserve, year: year.reserve, receivedYear: year.received, expensesYear: year.spent }
}

/** Average non-draft invoice total over the last 12 months (0 when there are none). */
export function averageInvoice(invoices: Inv[], today: string, currency: string): number {
  const from = `${lastMonths(today, 12)[0]}-01`
  const xs = invoices.filter((i) => i.currency === currency && i.status !== 'draft' && i.issue_date >= from && i.issue_date <= today)
  return xs.length ? round2(xs.reduce((s, i) => s + Number(i.total), 0) / xs.length) : 0
}

export function rateHelper(goal: number, hours: number, avgInvoice: number) {
  return {
    hourly: goal > 0 && hours > 0 ? round2(goal / hours) : null,
    invoicesNeeded: goal > 0 && avgInvoice > 0 ? Math.ceil(goal / avgInvoice) : null,
  }
}

// ---------------------------------------------------------------------------
// Client health (Clients page)
// ---------------------------------------------------------------------------

export interface ClientHealth {
  lifetimeReceived: number
  outstanding: number
  invoiceCount: number
  lastInvoiced: string | null
  avgDaysLate: number | null
  top: boolean
  paysLate: boolean
  dormant: boolean
}

export const DORMANT_AFTER_DAYS = 60
export const LATE_AFTER_DAYS = 7

/** Health per saved client, in one currency. */
export function clientHealth(clients: Pick<Client, 'id'>[], invoices: Inv[], today: string, currency: string): Map<string, ClientHealth> {
  const behaviour = new Map(paymentBehaviour(invoices.filter((i) => i.currency === currency)).map((b) => [b.key, b]))
  const out = new Map<string, ClientHealth>()
  for (const c of clients) {
    const mine = invoices.filter((i) => i.client_id === c.id)
    const sent = mine.filter((i) => i.status !== 'draft')
    const inCur = sent.filter((i) => i.currency === currency)
    // Invoices dated in the future (e.g. next month's retainer) don't count as "last invoiced".
    const lastInvoiced = sent.reduce<string | null>((m, i) => (i.issue_date <= today && (!m || i.issue_date > m) ? i.issue_date : m), null)
    const b = behaviour.get(c.id)
    out.set(c.id, {
      lifetimeReceived: round2(inCur.reduce((s, i) => s + receipts(i).reduce((a, r) => a + r.amount, 0), 0)),
      outstanding: round2(inCur.filter((i) => i.status === 'unpaid').reduce((s, i) => s + balanceDue(i), 0)),
      invoiceCount: sent.length,
      lastInvoiced,
      avgDaysLate: b ? b.avgDaysLate : null,
      top: false,
      paysLate: !!b && b.avgDaysLate > LATE_AFTER_DAYS,
      dormant: !!lastInvoiced && daysBetween(lastInvoiced, today) > DORMANT_AFTER_DAYS,
    })
  }
  // Top client = the most money received (only when someone has paid anything).
  let topId: string | null = null
  for (const [id, h] of out) if (h.lifetimeReceived > 0 && (!topId || h.lifetimeReceived > out.get(topId)!.lifetimeReceived)) topId = id
  if (topId && out.size > 1) out.get(topId)!.top = true
  return out
}
