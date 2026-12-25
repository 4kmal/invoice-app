import { shareUrl } from './api'
import { clientMessage, type ClientMessageKind } from './clientMessages'
import { todayISO } from './format'
import { stripBold } from './richtext'
import type { BusinessProfile, Invoice } from './types'

/** The invoice fields a message to the client needs. */
export type EmailableInvoice = Pick<
  Invoice,
  'id' | 'status' | 'number' | 'client_name' | 'client_email' | 'client_phone' | 'currency' | 'total' | 'due_date' | 'share_token'
> & { amount_paid?: number | null }

type Sender = Pick<BusinessProfile, 'business_name'>

/** The message as plain text, with the share link: for the preview, the user's own mail app, and chat. */
export function messageText(
  kind: ClientMessageKind,
  inv: EmailableInvoice,
  profile: Sender,
  note = '',
): { subject: string; body: string } {
  const m = clientMessage(kind, inv, profile.business_name, todayISO())
  const body = [
    `Hi ${inv.client_name?.trim() || 'there'},`,
    note.trim(),
    stripBold(m.lead),
    `${m.linkIntro}\n${shareUrl(inv.share_token)}`,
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
