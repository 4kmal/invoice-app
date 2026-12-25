import { useState } from 'react'
import { useParams } from 'react-router'
import { CheckCircle2, ImageDown } from 'lucide-react'
import { claimPayment, getSharedInvoice } from '../lib/api'
import { paymentQr } from '../lib/branding'
import { balanceDue, formatDate, formatMoney } from '../lib/format'
import { errorMessage } from '../lib/supabase'
import { computeTotals } from '../lib/totals'
import { useAsync } from '../lib/useAsync'
import type { DocData, SharedInvoice as Shared } from '../lib/types'
import { SharedNotFound, SharedPage, sharedProfile } from '../components/SharedPage'
import { Button, buttonClass, Card, Field, inputClass, PageLoader } from '../components/ui'

/** Public invoice/receipt for clients: /i/<share_token>. No sign-in needed. */
export default function SharedInvoice() {
  const { token = '' } = useParams()
  const { data, error, loading } = useAsync(() => getSharedInvoice(token), [token])

  if (loading && data === null) return <PageLoader />
  if (error || !data) return <SharedNotFound word="Invoice" message={error ? 'This invoice could not be loaded. Please try again later.' : undefined} />
  return <SharedView shared={data} token={token} />
}

function SharedView({ shared, token }: { shared: Shared; token: string }) {
  const data: DocData = { ...shared.invoice, items: shared.items }
  const paid = data.status === 'paid'
  const profile = sharedProfile(shared.profile, data.currency)
  const total = computeTotals(data.items, data.discount_type, Number(data.discount_value), Number(data.tax_rate)).total
  const owed = balanceDue({ total, amount_paid: data.amount_paid })
  const from = profile.business_name || 'your supplier'
  const money = (n: number) => formatMoney(n, data.currency)
  const amount = !paid && Number(data.amount_paid) > 0 ? `${money(owed)} still owed of ${money(total)}` : money(total)
  const when = paid ? 'Paid. Thank you!' : data.due_date ? `Due ${formatDate(data.due_date)}` : 'Due on receipt'

  return (
    <SharedPage
      title={`${paid ? 'Receipt' : 'Invoice'} ${data.number} from ${from}`}
      subtitle={`${amount} · ${when}`}
      data={data}
      profile={profile}
      mode={paid ? 'receipt' : 'invoice'}
    >
      {!paid && owed > 0 && (
        <PayPanel
          token={token}
          from={from}
          number={data.number}
          amount={money(owed)}
          qr={paymentQr(profile, data, owed)}
          hasDetails={!!profile.payment_details || profile.payment_logos.length > 0}
          alreadyClaimed={shared.payment_claimed}
        />
      )}
    </SharedPage>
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
      <Card className="flex items-start gap-3 p-5">
        <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" />
        <p className="text-sm text-zinc-700" role="status">
          <strong className="font-semibold text-zinc-900">Thank you. We’ve told {from} that you’ve paid.</strong>{' '}
          Once they confirm it, this page turns into your receipt.
        </p>
      </Card>
    )
  }

  return (
    <Card className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center">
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
