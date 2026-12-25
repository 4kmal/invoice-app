import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { addPayment, markInvoicesSent } from '../lib/api'
import { balanceDue, formatMoney, todayISO } from '../lib/format'
import { errorMessage } from '../lib/supabase'
import { round2 } from '../lib/totals'
import type { Invoice } from '../lib/types'
import { useToast, type ToastOptions } from '../context/ToastProvider'
import { Button, Field, inputClass, Modal } from './ui'

const PAYMENT_METHODS = ['Bank transfer', 'Cash', 'Card', 'PayPal', 'Stripe', 'Wise', 'E-wallet', 'Cheque', 'Crypto']

export type PayableInvoice = Pick<Invoice, 'id' | 'number' | 'status' | 'currency' | 'total' | 'amount_paid' | 'payment_claim_note'>

/**
 * Record a payment: the full balance by default, or part of it (deposit / instalment).
 * The database works out the new status; `onSaved` gets whether it is now paid in full.
 * The confirmation toast links to the invoice, unless `successAction` gives it another action
 * (or `undefined` for none), e.g. when the invoice is already open.
 */
export function PaymentModal({
  invoice,
  onClose,
  onSaved,
  successAction,
}: {
  invoice: PayableInvoice | null
  onClose: () => void
  onSaved: (paidInFull: boolean) => void
  successAction?: (paidInFull: boolean) => ToastOptions['action']
}) {
  const toast = useToast()
  const navigate = useNavigate()
  const balance = invoice ? balanceDue(invoice) : 0
  const [amount, setAmount] = useState('')
  const [paidOn, setPaidOn] = useState(todayISO())
  const [method, setMethod] = useState('Bank transfer')
  const [reference, setReference] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Fresh form each time it opens.
  useEffect(() => {
    if (!invoice) return
    setAmount(balance.toFixed(2))
    setPaidOn(todayISO())
    setReference(invoice.payment_claim_note ?? '') // what the client gave with "I've paid"
    setError(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoice?.id])

  if (!invoice) return null
  const money = (n: number) => formatMoney(n, invoice.currency)
  const value = round2(Number(amount.replace(/,/g, '')) || 0)
  const full = value >= balance - 0.004
  const alreadyPaid = Number(invoice.amount_paid) || 0

  async function save() {
    if (!invoice) return
    if (value <= 0) return setError('Enter the amount received.')
    if (value > balance + 0.004) return setError(`That's more than the ${money(balance)} still owed.`)
    if (!paidOn) return setError('Pick the date it was paid.')
    setSaving(true)
    setError(null)
    try {
      // A payment on a draft means it was sent.
      if (invoice.status === 'draft') await markInvoicesSent([invoice.id])
      await addPayment({ invoice_id: invoice.id, amount: value, paid_on: paidOn, method, reference })
      const id = invoice.id
      const action = successAction
        ? successAction(full)
        : { label: full ? 'View receipt' : 'View', onClick: () => navigate(`/invoices/${id}`) }
      toast.success(
        full ? 'Payment recorded. Your receipt is ready.' : `${money(value)} recorded. ${money(round2(balance - value))} still owed.`,
        { action },
      )
      onSaved(full)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Record payment · ${invoice.number}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="success" loading={saving} onClick={save}>
            {full ? 'Mark as paid' : 'Record part-payment'}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
        className="space-y-4"
      >
        <p className="text-sm text-zinc-600">
          {alreadyPaid > 0 ? (
            <>
              {money(alreadyPaid)} of {money(invoice.total)} received so far.{' '}
              <strong className="text-zinc-900">{money(balance)}</strong> still owed.
            </>
          ) : (
            <>
              Total <strong className="text-zinc-900">{money(invoice.total)}</strong>. Enter less for a deposit or instalment;
              the rest stays owed.
            </>
          )}
        </p>
        <Field label={`Amount (${invoice.currency})`}>
          {(id) => (
            <div className="flex gap-2">
              <input id={id} inputMode="decimal" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)}
                onFocus={(e) => e.target.select()} className={inputClass} />
              {!full && (
                <Button variant="secondary" onClick={() => setAmount(balance.toFixed(2))}>Full balance</Button>
              )}
            </div>
          )}
        </Field>
        <Field label="Payment date">
          {(id) => <input id={id} type="date" value={paidOn} onChange={(e) => setPaidOn(e.target.value)} className={inputClass} />}
        </Field>
        <Field label="Payment method">
          {(id) => (
            <>
              <input id={id} list="payment-methods" value={method} onChange={(e) => setMethod(e.target.value)} className={inputClass} />
              <datalist id="payment-methods">
                {PAYMENT_METHODS.map((m) => <option key={m} value={m} />)}
              </datalist>
            </>
          )}
        </Field>
        <Field label="Reference" hint="Optional, e.g. a bank transaction ID.">
          {(id) => <input id={id} value={reference} onChange={(e) => setReference(e.target.value)} className={inputClass} />}
        </Field>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}
