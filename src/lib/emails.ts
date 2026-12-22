import { shareUrl } from './api'
import { balanceDue, daysBetween, formatDate, formatMoney, todayISO } from './format'
import type { BusinessProfile, Invoice } from './types'

/** The invoice fields an email to the client needs. */
export type EmailableInvoice = Pick<
  Invoice,
  'number' | 'client_name' | 'client_email' | 'currency' | 'total' | 'due_date' | 'share_token'
> & { amount_paid?: number | null }

type Sender = Pick<BusinessProfile, 'business_name'>

function mailto(to: string, subject: string, body: string): string {
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

const signOff = (p: Sender) => `Best regards,\n${p.business_name ?? ''}`
const from = (p: Sender) => (p.business_name ? ` from ${p.business_name}` : '')

/** The invoice, with its share link. Null without a client email. */
export function invoiceEmail(inv: EmailableInvoice, profile: Sender): string | null {
  if (!inv.client_email) return null
  const amount = formatMoney(inv.total, inv.currency)
  const due = inv.due_date ? `, due ${formatDate(inv.due_date)}` : ''
  return mailto(
    inv.client_email,
    `Invoice ${inv.number}${from(profile)}`,
    `Hi ${inv.client_name ?? ''},\n\nPlease find invoice ${inv.number} for ${amount}${due}. You can view and download it here:\n${shareUrl(inv.share_token)}\n\n${signOff(profile)}`,
  )
}

/** Proof of payment, with the share link (which shows the receipt once paid). */
export function receiptEmail(inv: EmailableInvoice, profile: Sender): string | null {
  if (!inv.client_email) return null
  const amount = formatMoney(inv.total, inv.currency)
  return mailto(
    inv.client_email,
    `Receipt ${inv.number}${from(profile)}`,
    `Hi ${inv.client_name ?? ''},\n\nThank you for your payment of ${amount}. You can view and download the receipt for invoice ${inv.number} here:\n${shareUrl(inv.share_token)}\n\n${signOff(profile)}`,
  )
}

/** A polite nudge for an unpaid invoice: what's owed, since when, and the link to pay. */
export function reminderEmail(inv: EmailableInvoice, profile: Sender): string | null {
  if (!inv.client_email) return null
  const owed = formatMoney(balanceDue(inv), inv.currency)
  const late = inv.due_date ? daysBetween(inv.due_date, todayISO()) : 0
  const overdue = late > 0
  const when = inv.due_date
    ? overdue
      ? `was due on ${formatDate(inv.due_date)} (${late} day${late === 1 ? '' : 's'} ago)`
      : `is due on ${formatDate(inv.due_date)}`
    : 'is due'
  return mailto(
    inv.client_email,
    overdue ? `Reminder: invoice ${inv.number} is overdue` : `Reminder: invoice ${inv.number}`,
    `Hi ${inv.client_name ?? ''},\n\nA friendly reminder that invoice ${inv.number} for ${owed} ${when}. You can view and download it here:\n${shareUrl(inv.share_token)}\n\nIf you've already paid, thank you, and please ignore this email.\n\n${signOff(profile)}`,
  )
}
