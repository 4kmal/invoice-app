import type { DisplayStatus, Invoice } from './types'

// ---------------------------------------------------------------------------
// Money
// ---------------------------------------------------------------------------

const moneyFormatters = new Map<string, Intl.NumberFormat>()

function moneyFormatter(currency: string): Intl.NumberFormat {
  const cached = moneyFormatters.get(currency)
  if (cached) return cached
  let fmt: Intl.NumberFormat
  try {
    const narrow = new Intl.NumberFormat('en-US', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' })
    const symbol = narrow.formatToParts(0).find((p) => p.type === 'currency')?.value
    // A bare "$" is ambiguous for SGD, AUD, CAD… so use "SGD", "A$", "CA$" there.
    fmt =
      symbol === '$' && currency !== 'USD'
        ? new Intl.NumberFormat('en-US', { style: 'currency', currency, currencyDisplay: 'symbol' })
        : narrow
  } catch {
    fmt = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  }
  moneyFormatters.set(currency, fmt)
  return fmt
}

export function formatMoney(amount: number, currency: string): string {
  return moneyFormatter(currency).format(Number(amount) || 0)
}

/** Same symbol choice as formatMoney, without decimals (e.g. "RM 2,000") — for chart axes and tiles. */
export function formatMoneyWhole(amount: number, currency: string): string {
  return formatMoneyWith(amount, currency, { maximumFractionDigits: 0, minimumFractionDigits: 0 })
}

/** Compact money for axes that reach 10,000+ (e.g. "RM 12K", "RM 1.2M"). */
export function formatMoneyCompact(amount: number, currency: string): string {
  return formatMoneyWith(amount, currency, { notation: 'compact', minimumFractionDigits: 0, maximumFractionDigits: 1 })
}

function formatMoneyWith(amount: number, currency: string, extra: Intl.NumberFormatOptions): string {
  const display = moneyFormatter(currency).resolvedOptions().currencyDisplay as Intl.NumberFormatOptions['currencyDisplay']
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, currencyDisplay: display, ...extra }).format(
      Number(amount) || 0,
    )
  } catch {
    return new Intl.NumberFormat('en-US', extra).format(Number(amount) || 0)
  }
}

/** The PDF's built-in Helvetica covers Latin-1 + €; other symbols (₹ ₱ ₩ ฿…) fall back to the ISO code. */
export function formatMoneyPdf(amount: number, currency: string): string {
  const s = formatMoney(amount, currency)
  if (/^[\u0000-ÿ€]*$/.test(s)) return s
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, currencyDisplay: 'code' })
      .format(Number(amount) || 0)
      .replace(/ /g, ' ')
  } catch {
    return s
  }
}

export const COMMON_CURRENCIES = [
  'USD', 'EUR', 'GBP', 'MYR', 'SGD', 'AUD', 'CAD', 'NZD', 'INR', 'IDR', 'PHP', 'THB', 'JPY', 'AED', 'CHF',
]

export function allCurrencies(): string[] {
  try {
    return Intl.supportedValuesOf('currency')
  } catch {
    return COMMON_CURRENCIES
  }
}

export function currencyName(code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'currency' }).of(code) ?? code
  } catch {
    return code
  }
}

/** Best guess at the user's currency from their time zone, for first-time setup. */
export function guessCurrency(): string {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? ''
  const exact: Record<string, string> = {
    'Asia/Kuala_Lumpur': 'MYR', 'Asia/Kuching': 'MYR', 'Asia/Singapore': 'SGD', 'Asia/Jakarta': 'IDR',
    'Asia/Makassar': 'IDR', 'Asia/Manila': 'PHP', 'Asia/Bangkok': 'THB', 'Asia/Kolkata': 'INR',
    'Asia/Calcutta': 'INR', 'Asia/Tokyo': 'JPY', 'Asia/Dubai': 'AED', 'Europe/London': 'GBP',
    'Europe/Zurich': 'CHF', 'Pacific/Auckland': 'NZD', 'America/Toronto': 'CAD', 'America/Vancouver': 'CAD',
  }
  if (exact[tz]) return exact[tz]
  if (tz.startsWith('Australia/')) return 'AUD'
  if (tz.startsWith('Europe/')) return 'EUR'
  return 'USD'
}

// ---------------------------------------------------------------------------
// Dates (always plain YYYY-MM-DD in local time, never shifted by time zones)
// ---------------------------------------------------------------------------

export function toISODate(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

export function todayISO(): string {
  return toISODate(new Date())
}

export function parseISODate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}

/** '2026-12' → "December 2026" */
export function monthTitle(month: string): string {
  return parseISODate(`${month}-01`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
}

export function addDaysISO(s: string, days: number): string {
  const d = parseISODate(s)
  d.setDate(d.getDate() + days)
  return toISODate(d)
}

export function daysBetween(from: string, to: string): number {
  return Math.round((parseISODate(to).getTime() - parseISODate(from).getTime()) / 86_400_000)
}

/** "today", "yesterday", "5 days ago", "3 months ago", "2 years ago". */
export function relativeDays(from: string, today: string = todayISO()): string {
  const d = daysBetween(from, today)
  if (d <= 0) return d === 0 ? 'today' : `in ${-d} day${d === -1 ? '' : 's'}`
  if (d === 1) return 'yesterday'
  if (d < 45) return `${d} days ago`
  const months = Math.round(d / 30.4)
  if (months < 18) return `${months} month${months === 1 ? '' : 's'} ago`
  const years = Math.round(d / 365)
  return `${years} year${years === 1 ? '' : 's'} ago`
}

export function formatDate(s?: string | null): string {
  if (!s) return '—'
  return parseISODate(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

export function displayStatus(inv: Pick<Invoice, 'status' | 'due_date'> & { amount_paid?: number; total?: number }): DisplayStatus {
  if (inv.status === 'unpaid' && inv.due_date && inv.due_date < todayISO()) return 'overdue'
  if (inv.status === 'unpaid' && Number(inv.amount_paid) > 0) return 'partial'
  return inv.status
}

/** What's still owed on an invoice (total minus payments, never below 0). */
export function balanceDue(inv: { total: number; amount_paid?: number | null }): number {
  return Math.max(Math.round((Number(inv.total) - (Number(inv.amount_paid) || 0)) * 100) / 100, 0)
}

/** Like sumByCurrency, but adds up what's still owed (part-payments taken off). */
export function sumOwedByCurrency<T extends { currency: string; total: number; amount_paid?: number | null }>(rows: T[]): [string, number][] {
  return sumByCurrency(rows.map((r) => ({ currency: r.currency, total: balanceDue(r) })))
}

export function dueLabel(inv: Pick<Invoice, 'status' | 'due_date' | 'paid_at'>): string {
  if (inv.status === 'paid') return inv.paid_at ? `Paid ${formatDate(inv.paid_at)}` : 'Paid'
  if (!inv.due_date) return 'Due on receipt'
  const days = daysBetween(todayISO(), inv.due_date)
  if (inv.status === 'draft') return `Due ${formatDate(inv.due_date)}`
  if (days === 0) return 'Due today'
  if (days > 0) return `Due in ${days} day${days === 1 ? '' : 's'}`
  return `${-days} day${days === -1 ? '' : 's'} overdue`
}

export function sumByCurrency<T extends { currency: string; total: number }>(rows: T[]): [string, number][] {
  const map = new Map<string, number>()
  for (const r of rows) map.set(r.currency, (map.get(r.currency) ?? 0) + Number(r.total))
  return [...map.entries()].sort((a, b) => b[1] - a[1])
}
