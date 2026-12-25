import { quoteUrl, shareUrl } from './api'
import { clientMessage, type ClientMessageKind } from './clientMessages'
import { todayISO } from './format'
import { stripBold } from './richtext'
import type { BusinessProfile, Invoice, InvoiceStatus, QuoteStatus } from './types'

/** What a message to the client needs from an invoice, or from a quote (see emailableQuote). */
export type EmailableDoc = Pick<
  Invoice,
  'id' | 'number' | 'client_name' | 'client_email' | 'client_phone' | 'currency' | 'total' | 'due_date' | 'share_token'
> & { status: InvoiceStatus | QuoteStatus; amount_paid?: number | null }

type Sender = Pick<BusinessProfile, 'business_name'>

/** The message as plain text, with the share link: for the preview, the user's own mail app, and chat. */
export function messageText(
  kind: ClientMessageKind,
  doc: EmailableDoc,
  profile: Sender,
  note = '',
): { subject: string; body: string } {
  const m = clientMessage(kind, doc, profile.business_name, todayISO())
  const body = [
    `Hi ${doc.client_name?.trim() || 'there'},`,
    note.trim(),
    stripBold(m.lead),
    `${m.linkIntro}\n${kind === 'quote' ? quoteUrl(doc.share_token) : shareUrl(doc.share_token)}`,
    m.footnote,
    `Thank you,\n${profile.business_name ?? ''}`.trim(),
  ]
    .filter(Boolean)
    .join('\n\n')
  return { subject: m.subject, body }
}

/** Opens the message in the user's own mail app, ready to send. */
export function mailtoUrl(to: string, { subject, body }: { subject: string; body: string }): string {
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}
