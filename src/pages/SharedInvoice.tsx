import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { Download, FileX2, Printer } from 'lucide-react'
import { getSharedInvoice } from '../lib/api'
import { formatDate, formatMoney } from '../lib/format'
import { downloadPdf, docFileName } from '../lib/pdf'
import { errorMessage } from '../lib/supabase'
import { computeTotals } from '../lib/totals'
import { useAsync } from '../lib/useAsync'
import type { BusinessProfile, DocData, DocMode, SharedInvoice as Shared } from '../lib/types'
import { useToast } from '../context/ToastProvider'
import { InvoiceDocument, PaperPreview } from '../components/InvoiceDocument'
import { Button, PageLoader } from '../components/ui'

/** Public, read-only invoice/receipt for clients: /i/<share_token>. No sign-in needed. */
export default function SharedInvoice() {
  const { token = '' } = useParams()
  const { data, error, loading } = useAsync(() => getSharedInvoice(token), [token])

  if (loading && data === null) return <PageLoader />
  if (error || !data) return <NotFound message={error ? 'This invoice could not be loaded. Please try again later.' : undefined} />
  return <SharedView shared={data} />
}

function SharedView({ shared }: { shared: Shared }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const data: DocData = { ...shared.invoice, items: shared.items }
  const paid = data.status === 'paid'
  const mode: DocMode = paid ? 'receipt' : 'invoice'
  const profile = toProfile(shared)
  const total = computeTotals(data.items, data.discount_type, Number(data.discount_value), Number(data.tax_rate)).total
  const from = profile.business_name || 'your supplier'

  useEffect(() => {
    const previous = document.title
    document.title = docFileName(data, mode)
    return () => {
      document.title = previous
    }
  }, [data.number, mode]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="min-h-dvh bg-zinc-100 print:bg-white">
      <header className="border-b border-zinc-200 bg-surface print:hidden">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-zinc-900">
              {paid ? 'Receipt' : 'Invoice'} {data.number} from {from}
            </p>
            <p className="text-xs text-zinc-500">
              {!paid && Number(data.amount_paid) > 0
                ? `${formatMoney(Math.max(total - Number(data.amount_paid), 0), data.currency)} still owed of ${formatMoney(total, data.currency)}`
                : formatMoney(total, data.currency)}{' '}
              · {paid ? 'Paid. Thank you!' : data.due_date ? `Due ${formatDate(data.due_date)}` : 'Due on receipt'}
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => window.print()}>
              <Printer className="size-4" /> Print
            </Button>
            <Button
              size="sm"
              loading={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  await downloadPdf(data, profile, mode)
                } catch (err) {
                  toast.error(errorMessage(err))
                } finally {
                  setBusy(false)
                }
              }}
            >
              <Download className="size-4" /> Download PDF
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-6 print:m-0 print:max-w-none print:p-0">
        <PaperPreview>
          <InvoiceDocument data={data} profile={profile} mode={mode} />
        </PaperPreview>
      </main>
    </div>
  )
}

function toProfile(s: Shared): BusinessProfile {
  return {
    user_id: '',
    default_currency: s.invoice.currency,
    default_tax_label: 'Tax',
    default_tax_rate: 0,
    default_due_days: 14,
    default_notes: null,
    default_terms: null,
    invoice_prefix: '',
    next_invoice_number: 1,
    monthly_goal: null,
    tax_reserve_pct: 0,
    billable_hours: null,
    timezone: 'UTC',
    ...s.profile,
    payment_logos: s.profile.payment_logos ?? [],
  }
}

function NotFound({ message }: { message?: string }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-zinc-100 px-4">
      <div className="max-w-sm rounded-xl bg-surface p-8 text-center shadow-sm ring-1 ring-zinc-200">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-zinc-100 text-zinc-500">
          <FileX2 className="size-5" />
        </div>
        <h1 className="text-base font-semibold text-zinc-900">Invoice not available</h1>
        <p className="mt-1 text-sm text-zinc-500">
          {message ?? 'This link is invalid or has been replaced. Please ask the sender for a new link.'}
        </p>
      </div>
    </div>
  )
}
