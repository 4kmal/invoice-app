// Client-side mirror of the recurring-invoice schedule logic in supabase/schema.sql
// (recurring_run_date / recurring_next_date / recurring_due_date / recurring_fill).
// Used for previews ("next invoice on…"), Make-recurring defaults and the cash-flow forecast.

import { addDaysISO, daysBetween, formatDate, parseISODate, toISODate } from './format'
import { computeTotals } from './totals'
import type { DueMode, InvoiceWithItems, RecurringInput, RecurringTemplate } from './types'

const lastDayOfMonth = (y: number, m0: number) => new Date(y, m0 + 1, 0).getDate()

/** Run date in `iso`'s month: day 1–28, or the last day when day = 0. */
export function runDateInMonth(iso: string, day: number): string {
  const d = parseISODate(iso)
  const y = d.getFullYear()
  const m0 = d.getMonth()
  return toISODate(new Date(y, m0, day <= 0 ? lastDayOfMonth(y, m0) : Math.min(day, 28)))
}

/** Run date in the month after `afterISO`. */
export function nextRunDate(afterISO: string, day: number): string {
  const d = parseISODate(afterISO)
  return runDateInMonth(toISODate(new Date(d.getFullYear(), d.getMonth() + 1, 1)), day)
}

/** First run date on or after `today`. */
export function nextRunOnOrAfter(today: string, day: number): string {
  const thisMonth = runDateInMonth(today, day)
  return thisMonth >= today ? thisMonth : nextRunDate(today, day)
}

export function dueDateFor(issue: string, mode: DueMode, days: number): string | null {
  if (mode === 'end_of_month') return runDateInMonth(issue, 0)
  if (mode === 'days') return addDaysISO(issue, Math.max(0, Math.round(days) || 0))
  return null
}

/** {month} → "December", {year} → "2026". */
export function fillTokens(text: string | null | undefined, issue: string): string {
  if (!text) return ''
  const d = parseISODate(issue)
  return text
    .replace(/\{month\}/g, d.toLocaleDateString('en-GB', { month: 'long' }))
    .replace(/\{year\}/g, String(d.getFullYear()))
}

const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

export function scheduleLabel(t: Pick<RecurringTemplate, 'day_of_month' | 'due_mode' | 'due_days'>): string {
  const when = t.day_of_month <= 0 ? 'Monthly on the last day' : `Monthly on the ${ordinal(t.day_of_month)}`
  const due = t.due_mode === 'end_of_month' ? 'due end of month' : t.due_mode === 'days' ? `due in ${t.due_days} days` : 'due on receipt'
  return `${when} · ${due}`
}

export function templateTotal(t: Pick<RecurringTemplate, 'items' | 'discount_type' | 'discount_value' | 'tax_rate'>): number {
  return computeTotals(t.items, t.discount_type, Number(t.discount_value), Number(t.tax_rate)).total
}

/** Sensible template defaults from an existing invoice (e.g. "1st of the month, due end of month"). */
export function templateFromInvoice(inv: InvoiceWithItems, today: string): RecurringInput {
  const issue = parseISODate(inv.issue_date)
  const isLastDay = issue.getDate() === lastDayOfMonth(issue.getFullYear(), issue.getMonth())
  const day = isLastDay || issue.getDate() > 28 ? 0 : issue.getDate()

  let due_mode: DueMode = 'on_receipt'
  let due_days = 14
  if (inv.due_date) {
    if (inv.due_date === runDateInMonth(inv.issue_date, 0)) due_mode = 'end_of_month'
    else {
      due_mode = 'days'
      due_days = Math.max(0, daysBetween(inv.issue_date, inv.due_date))
    }
  }

  let next = nextRunDate(inv.issue_date, day)
  while (next < today) next = nextRunDate(next, day)

  return {
    name: inv.client_name ? `${inv.client_name} monthly` : null,
    client_id: inv.client_id,
    client_name: inv.client_name ?? '',
    client_company: inv.client_company,
    client_email: inv.client_email,
    client_phone: inv.client_phone,
    client_address: inv.client_address,
    currency: inv.currency,
    tax_label: inv.tax_label,
    tax_rate: Number(inv.tax_rate),
    discount_type: inv.discount_type,
    discount_value: Number(inv.discount_value),
    notes: inv.notes,
    terms: inv.terms,
    items: inv.invoice_items.map((i) => ({ description: i.description, quantity: Number(i.quantity), unit_price: Number(i.unit_price) })),
    day_of_month: day,
    due_mode,
    due_days,
    auto_send: true,
    email_client: false,
    next_run_date: next,
    active: true,
  }
}

export interface ProjectedRun {
  id: string
  label: string
  client: string
  amount: number
  dueDate: string
  currency: string
}

/** Invoices active templates will create within `horizonDays` (for the cash-flow forecast). */
export function projectedRuns(templates: RecurringTemplate[], today: string, horizonDays = 90): ProjectedRun[] {
  const end = addDaysISO(today, horizonDays)
  const out: ProjectedRun[] = []
  for (const t of templates) {
    if (!t.active) continue
    const amount = templateTotal(t)
    let run = t.next_run_date
    for (let guard = 0; run <= end && guard < 24; guard++) {
      out.push({
        id: `${t.id}:${run}`,
        label: `${t.name || 'Recurring'} · ${formatDate(run).replace(/^\d+ /, '')}`,
        client: t.client_name,
        amount,
        dueDate: dueDateFor(run, t.due_mode, t.due_days) ?? run,
        currency: t.currency,
      })
      run = nextRunDate(run, t.day_of_month)
    }
  }
  return out
}
