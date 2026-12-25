import { Mail } from 'lucide-react'
import { formatDate, toISODate } from '../lib/format'
import type { ClientEmail } from '../lib/types'
import { cx } from './ui'

const LABELS: Record<ClientEmail['kind'], string> = {
  invoice_email: 'Emailed',
  receipt_email: 'Receipt emailed',
  reminder_email: 'Reminder emailed',
  client_reminder_before: 'Reminder emailed automatically',
  client_reminder_after: 'Reminder emailed automatically',
  quote_email: 'Emailed',
}

/** "Emailed to daniel@… on 26 Dec 2026", or that the last email is queued or failed. */
export function LastEmail({ emails }: { emails: ClientEmail[] }) {
  const last = emails[0]
  if (!last) return null
  const to = last.recipient ?? 'the client'
  const on = formatDate(toISODate(new Date(last.sent_at ?? last.created_at)))
  const failed = last.status === 'failed'
  const sent = emails.filter((e) => e.status === 'sent').length
  return (
    <p className={cx('mt-1 flex items-center gap-1.5 text-xs', failed ? 'text-red-600' : 'text-zinc-500')}>
      <Mail className="size-3.5 shrink-0" />
      <span className="min-w-0 truncate">
        {failed
          ? `The email to ${to} on ${on} couldn’t be sent`
          : last.status === 'sent'
            ? `${LABELS[last.kind]} to ${to} on ${on}${sent > 1 ? ` · ${sent} emails in total` : ''}`
            : `Email to ${to} is on its way`}
      </span>
    </p>
  )
}
