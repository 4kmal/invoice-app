import { formatDate, todayISO, toISODate } from './format'
import type { EmailableDoc } from './emails'
import type { DocData, Quote, QuoteDisplayStatus, SharedQuote } from './types'

export function quoteStatus(q: Pick<Quote, 'status' | 'valid_until' | 'invoice_id'>): QuoteDisplayStatus {
  if (q.status === 'sent' && q.valid_until && q.valid_until < todayISO()) return 'expired'
  if (q.status === 'accepted' && q.invoice_id) return 'invoiced'
  return q.status
}

/** The date that matters now: "Valid until 10 Jan 2027", "Accepted 26 Dec 2026"… */
export function quoteDateLabel(q: Pick<Quote, 'status' | 'valid_until' | 'responded_at'>): string {
  if (q.status === 'accepted' || q.status === 'declined') {
    const verb = q.status === 'accepted' ? 'Accepted' : 'Declined'
    return q.responded_at ? `${verb} ${formatDate(toISODate(new Date(q.responded_at)))}` : verb
  }
  if (!q.valid_until) return 'No end date'
  return `${q.status === 'sent' && q.valid_until < todayISO() ? 'Expired' : 'Valid until'} ${formatDate(q.valid_until)}`
}

type Printed = Omit<SharedQuote['quote'], 'status' | 'total' | 'responded_at' | 'responded_name'>

/** A quote as the invoice/PDF renderers take it (mode 'quote'); its last valid day travels as due_date. */
export function docDataFromQuote(q: Printed): DocData {
  return {
    client_name: q.client_name,
    client_company: q.client_company,
    client_email: q.client_email,
    client_phone: q.client_phone,
    client_address: q.client_address,
    number: q.number,
    status: 'draft',
    issue_date: q.issue_date,
    due_date: q.valid_until,
    currency: q.currency,
    tax_label: q.tax_label,
    tax_rate: Number(q.tax_rate),
    discount_type: q.discount_type,
    discount_value: Number(q.discount_value),
    notes: q.notes,
    terms: q.terms,
    paid_at: null,
    payment_method: null,
    payment_reference: null,
    items: q.items.map((i) => ({ description: i.description, quantity: Number(i.quantity), unit_price: Number(i.unit_price) })),
  }
}

/** A quote for the send dialog and WhatsApp. */
export const emailableQuote = (
  q: Pick<Quote, 'id' | 'status' | 'number' | 'client_name' | 'client_email' | 'client_phone' | 'currency' | 'total' | 'valid_until' | 'share_token'>,
): EmailableDoc => ({
  id: q.id, status: q.status, number: q.number, client_name: q.client_name, client_email: q.client_email, client_phone: q.client_phone,
  currency: q.currency, total: Number(q.total), due_date: q.valid_until, share_token: q.share_token,
})
