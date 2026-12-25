import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { CheckCircle2, Download, FileX2, ImageDown, Printer } from 'lucide-react'
import { claimPayment, getSharedInvoice } from '../lib/api'
import { paymentQr } from '../lib/branding'
import { balanceDue, formatDate, formatMoney } from '../lib/format'
import { downloadPdf, docFileName } from '../lib/pdf'
import { errorMessage } from '../lib/supabase'
import { computeTotals } from '../lib/totals'
import { useAsync } from '../lib/useAsync'
import type { BusinessProfile, DocData, DocMode, SharedInvoice as Shared } from '../lib/types'
import { useToast } from '../context/ToastProvider'
import { InvoiceDocument, PaperPreview } from '../components/InvoiceDocument'
import { Button, buttonClass, Card, Field, inputClass, PageLoader } from '../components/ui'

/** Public invoice/receipt for clients: /i/<share_token>. No sign-in needed. */
export default function SharedInvoice() {
  const { token = '' } = useParams()
  const { data, error, loading } = useAsync(() => getSharedInvoice(token), [token])

  if (loading && data === null) return <PageLoader />
  if (error || !data) return <NotFound message={error ? 'This invoice could not be loaded. Please try again later.' : undefined} />
  return <SharedView shared={data} token={token} />
}

function SharedView({ shared, token }: { shared: Shared; token: string }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const data: DocData = { ...shared.invoice, items: shared.items }
  const paid = data.status === 'paid'
  const mode: DocMode = paid ? 'receipt' : 'invoice'
  const profile = toProfile(shared)
  const total = computeTotals(data.items, data.discount_type, Number(data.discount_value), Number(data.tax_rate)).total
  const owed = balanceDue({ total, amount_paid: data.amount_paid })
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
                ? `${formatMoney(owed, data.currency)} still owed of ${formatMoney(total, data.currency)}`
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
        {!paid && owed > 0 && (
          <PayPanel
            token={token}
            from={from}
            number={data.number}
            amount={formatMoney(owed, data.currency)}
            qr={paymentQr(profile, data, owed)}
            hasDetails={!!profile.payment_details || profile.payment_logos.length > 0}
            alreadyClaimed={shared.payment_claimed}
          />
        )}
        <PaperPreview>
          <InvoiceDocument data={data} profile={profile} mode={mode} />
        </PaperPreview>
      </main>
    </div>
  )
}

/** How to pay, at a size a phone can use, and "I've paid". Never marks the invoice paid: the owner checks first. */
function PayPanel({
  token,
  from,
  number,
  amount,
  qr,
  hasDetails,
  alreadyClaimed,
}: {
  token: string
  from: string
  number: string
  amount: string
  qr: string | null
  hasDetails: boolean
  alreadyClaimed: boolean
}) {
  const [step, setStep] = useState<'pay' | 'confirm' | 'done'>(alreadyClaimed ? 'done' : 'pay')
  const [reference, setReference] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function claim() {
    setBusy(true)
    setError(null)
    try {
      if (await claimPayment(token, reference)) setStep('done')
      else setError('This invoice has changed. Refresh the page to see the latest.')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (step === 'done') {
    return (
      <Card className="mb-6 flex items-start gap-3 p-5 print:hidden">
        <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" />
        <p className="text-sm text-zinc-700" role="status">
          <strong className="font-semibold text-zinc-900">Thank you. We’ve told {from} that you’ve paid.</strong>{' '}
          Once they confirm it, this page turns into your receipt.
        </p>
      </Card>
    )
  }

  return (
    <Card className="mb-6 flex flex-col gap-5 p-5 sm:flex-row sm:items-center print:hidden">
      {qr && <img src={qr} alt="Payment QR code" className="max-h-72 w-52 self-center rounded-lg bg-white object-contain p-2 ring-1 ring-zinc-200 sm:w-40" />}
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-semibold text-zinc-900">Pay {amount}</h2>
        <p className="mt-1 text-sm text-zinc-600">
          {qr
            ? 'Scan the QR with your banking app. On this phone, save it first, then upload it in the app. '
            : hasDetails
              ? 'The payment details are on the invoice below. '
              : `Ask ${from} how they’d like to be paid. `}
          Use <strong className="font-medium text-zinc-900">{number}</strong> as the reference{qr && ', and type in the amount'}.
        </p>
        {step === 'pay' ? (
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="success" onClick={() => setStep('confirm')}>
              <CheckCircle2 className="size-4" /> I’ve paid
            </Button>
            {qr && (
              <a href={qr} download={`Payment QR - ${from}.${qr.startsWith('data:image/jpeg') ? 'jpg' : 'png'}`} className={buttonClass('secondary')}>
                <ImageDown className="size-4" /> Save QR
              </a>
            )}
          </div>
        ) : (
          <form
            className="mt-4 max-w-md space-y-3"
            onSubmit={(e) => {
              e.preventDefault()
              void claim()
            }}
          >
            <Field label="Payment reference (optional)" hint={`Helps ${from} find your payment, e.g. the transaction number.`}>
              {(id) => (
                <input id={id} autoFocus maxLength={120} value={reference} onChange={(e) => setReference(e.target.value)} className={inputClass} />
              )}
            </Field>
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="success" loading={busy}>Yes, I’ve paid</Button>
              <Button variant="ghost" onClick={() => setStep('pay')}>Cancel</Button>
            </div>
          </form>
        )}
      </div>
    </Card>
  )
}

function toProfile(s: Shared): BusinessProfile {
  return {
    user_id: '',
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
    default_currency: s.profile.default_currency ?? s.invoice.currency,
    payment_logos: s.profile.payment_logos ?? [],
    payment_qr: s.profile.payment_qr ?? null,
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
