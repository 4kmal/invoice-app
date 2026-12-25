// What we say to clients: one wording for the emails the Worker sends (worker/clientEmail.ts), the preview in
// the send dialog, and the mail-app and WhatsApp messages. Runs in the browser and in the Worker: no DOM here.
import { balanceDue, daysBetween, formatDate, formatMoney } from './format'

export type ClientMessageKind = 'invoice' | 'receipt' | 'reminder' | 'quote'

export interface MessageDoc {
  number: string
  client_name: string | null
  currency: string
  total: number
  amount_paid?: number | null
  /** An invoice's due date, or the last day a quote is valid. */
  due_date: string | null
}

export interface ClientMessage {
  subject: string
  /** One or two sentences; **bold** markers as in lib/richtext.ts. */
  lead: string
  /** Button text, and the sentence before a plain link. */
  cta: string
  linkIntro: string
  footnote: string | null
}

const from = (business: string | null | undefined) => (business ? ` from ${business}` : '')

/** What's still owed, plus "(of RM 5,000.00)" when part of it has been paid. */
function owedText(doc: MessageDoc): string {
  const owed = balanceDue(doc)
  const partPaid = Number(doc.amount_paid) > 0 && owed > 0
  return `**${formatMoney(partPaid ? owed : doc.total, doc.currency)}**${partPaid ? ` (of ${formatMoney(doc.total, doc.currency)})` : ''}`
}

/** `today` is the sender's date (YYYY-MM-DD), which decides whether a reminder says "is due" or "was due". */
export function clientMessage(kind: ClientMessageKind, doc: MessageDoc, business: string | null | undefined, today: string): ClientMessage {
  const linkIntro = 'You can view and download it here:'
  if (kind === 'receipt') {
    return {
      subject: `Receipt ${doc.number}${from(business)}`,
      lead: `Thank you for your payment of **${formatMoney(doc.total, doc.currency)}** for invoice **${doc.number}**. Your receipt is ready.`,
      cta: 'View receipt',
      linkIntro,
      footnote: null,
    }
  }
  if (kind === 'quote') {
    return {
      subject: `Quote ${doc.number}${from(business)}`,
      lead: `Here is quote **${doc.number}** for **${formatMoney(doc.total, doc.currency)}**${doc.due_date ? `, valid until ${formatDate(doc.due_date)}` : ''}.`,
      cta: 'View quote',
      linkIntro: 'You can view it and accept it here:',
      footnote: null,
    }
  }
  if (kind === 'reminder') {
    const late = doc.due_date ? daysBetween(doc.due_date, today) : 0
    const when = !doc.due_date
      ? 'is still unpaid'
      : late > 0
        ? `was due on ${formatDate(doc.due_date)} (${late} day${late === 1 ? '' : 's'} ago) and is still unpaid`
        : late === 0
          ? 'is due today'
          : `is due on ${formatDate(doc.due_date)}`
    return {
      subject: late > 0 ? `Overdue: invoice ${doc.number}${from(business)}` : `Reminder: invoice ${doc.number}${from(business)}`,
      lead: `A friendly reminder that invoice **${doc.number}** for ${owedText(doc)} ${when}.`,
      cta: 'View invoice',
      linkIntro,
      footnote: 'If you’ve already paid, thank you, and please ignore this message.',
    }
  }
  return {
    subject: `Invoice ${doc.number}${from(business)}`,
    lead: `Here is invoice **${doc.number}** for ${owedText(doc)}${doc.due_date ? `, due ${formatDate(doc.due_date)}` : ''}.`,
    cta: 'View invoice',
    linkIntro,
    footnote: null,
  }
}
