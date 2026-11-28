import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import {
  ArrowLeft, CheckCircle2, Copy, Download, Link2, Mail, Pencil, Printer, Repeat, RotateCcw, Send, Trash2,
} from 'lucide-react'
import { deleteInvoice, docDataFromInvoice, duplicateInvoice, getInvoice, resetShareLink, shareUrl, updateInvoice } from '../lib/api'
import { displayStatus, dueLabel, formatDate, formatMoney, todayISO } from '../lib/format'
import { downloadPdf, docFileName } from '../lib/pdf'
import { errorMessage } from '../lib/supabase'
import { useAsync } from '../lib/useAsync'
import type { DocMode, InvoiceWithItems } from '../lib/types'
import { useLoadedProfile } from '../context/ProfileProvider'
import { useToast } from '../context/ToastProvider'
import { InvoiceDocument, PaperPreview } from '../components/InvoiceDocument'
import { RecurringEditor } from '../components/RecurringEditor'
import { templateFromInvoice } from '../lib/recurring'
import type { RecurringInput } from '../lib/types'
import {
  Button, buttonClass, ConfirmDialog, cx, ErrorBox, Field, inputClass, Modal, PageLoader, StatusBadge,
} from '../components/ui'

const PAYMENT_METHODS = ['Bank transfer', 'Cash', 'Card', 'PayPal', 'Stripe', 'Wise', 'E-wallet', 'Cheque', 'Crypto']

export default function InvoiceView({ id }: { id: string }) {
  const profile = useLoadedProfile()
  const navigate = useNavigate()
  const toast = useToast()
  const { data: invoice, setData, error, loading, reload } = useAsync(() => getInvoice(id), [id])
  const [mode, setMode] = useState<DocMode>('invoice')
  const [busy, setBusy] = useState<string | null>(null)
  const [payOpen, setPayOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [recurringDraft, setRecurringDraft] = useState<RecurringInput | null>(null)
  const [shareOpen, setShareOpen] = useState(false)

  // Paid invoices open as receipts.
  useEffect(() => {
    if (invoice) setMode(invoice.status === 'paid' ? 'receipt' : 'invoice')
  }, [invoice?.id, invoice?.status])

  // The page title becomes the default file name when using "Save as PDF" in the print dialog.
  useEffect(() => {
    if (!invoice) return
    const previous = document.title
    document.title = docFileName(invoice, mode)
    return () => {
      document.title = previous
    }
  }, [invoice, mode])

  if (loading && !invoice) return <PageLoader />
  if (error || !invoice) return <ErrorBox message={error ?? 'Invoice not found.'} onRetry={reload} />

  const inv = invoice
  const data = docDataFromInvoice(inv)
  const status = displayStatus(inv)
  const paid = inv.status === 'paid'
  const effectiveMode: DocMode = paid ? mode : 'invoice'

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key)
    try {
      await fn()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  const patchStatus = (patch: Partial<InvoiceWithItems>, message: string) =>
    run('status', async () => {
      await updateInvoice(inv.id, patch)
      setData({ ...inv, ...patch })
      toast.success(message)
    })

  const link = shareUrl(inv.share_token)
  const mailto = (() => {
    if (!inv.client_email || inv.status === 'draft') return null
    const kind = effectiveMode === 'receipt' ? 'Receipt' : 'Invoice'
    const from = profile.business_name ? ` from ${profile.business_name}` : ''
    const amount = formatMoney(inv.total, inv.currency)
    const body =
      effectiveMode === 'receipt'
        ? `Hi ${inv.client_name ?? ''},\n\nThank you for your payment of ${amount}. You can view and download the receipt for invoice ${inv.number} here:\n${link}\n\nBest regards,\n${profile.business_name ?? ''}`
        : `Hi ${inv.client_name ?? ''},\n\nPlease find invoice ${inv.number} for ${amount}${inv.due_date ? `, due ${formatDate(inv.due_date)}` : ''}. You can view and download it here:\n${link}\n\nBest regards,\n${profile.business_name ?? ''}`
    return `mailto:${encodeURIComponent(inv.client_email)}?subject=${encodeURIComponent(`${kind} ${inv.number}${from}`)}&body=${encodeURIComponent(body)}`
  })()

  return (
    <>
      <div className="print:hidden">
        <Link to="/invoices" className="mb-3 inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-900">
          <ArrowLeft className="size-4" /> Invoices
        </Link>

        <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">{inv.number}</h1>
              <StatusBadge status={status} />
              {inv.recurring_id && (
                <Link to="/recurring" className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 ring-1 ring-indigo-600/20 ring-inset hover:bg-indigo-100">
                  <Repeat className="size-3" /> Recurring
                </Link>
              )}
            </div>
            <p className="mt-1 text-sm text-zinc-500">
              {inv.client_name || 'No client'} · {formatMoney(inv.total, inv.currency)} · {dueLabel(inv)}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {inv.status === 'draft' && (
              <Button variant="primary" loading={busy === 'status'}
                onClick={() => patchStatus({ status: 'unpaid' }, 'Marked as sent. Now awaiting payment.')}>
                <Send className="size-4" /> Mark as sent
              </Button>
            )}
            {inv.status !== 'paid' && (
              <Button variant="success" onClick={() => setPayOpen(true)}>
                <CheckCircle2 className="size-4" /> Record payment
              </Button>
            )}
            <Button variant="secondary" loading={busy === 'pdf'}
              onClick={() => run('pdf', () => downloadPdf(data, profile, effectiveMode))}>
              <Download className="size-4" /> PDF
            </Button>
            <Button variant="secondary" onClick={() => window.print()}>
              <Printer className="size-4" /> Print
            </Button>
            {mailto && (
              <a href={mailto} className={buttonClass('secondary')}>
                <Mail className="size-4" /> Email
              </a>
            )}
            <Button
              variant="secondary"
              disabled={inv.status === 'draft'}
              title={inv.status === 'draft' ? 'Mark as sent first to share a link' : 'Get a link your client can open'}
              onClick={() => setShareOpen(true)}
            >
              <Link2 className="size-4" /> Share
            </Button>
            <Link to={`/invoices/${inv.id}/edit`} className={buttonClass('secondary')}>
              <Pencil className="size-4" /> Edit
            </Link>
            <Button variant="secondary" loading={busy === 'dup'} title="Duplicate as a new draft"
              onClick={() =>
                run('dup', async () => {
                  const newId = await duplicateInvoice(inv)
                  toast.success('Copied as a new draft.')
                  navigate(`/invoices/${newId}/edit`)
                })
              }>
              <Copy className="size-4" /> Duplicate
            </Button>
            {!inv.recurring_id && (
              <Button variant="secondary" title="Create this invoice automatically every month"
                onClick={() => setRecurringDraft(templateFromInvoice(inv, todayISO()))}>
                <Repeat className="size-4" /> Make recurring
              </Button>
            )}
            <Button variant="ghost" className="text-red-600 hover:bg-red-50 hover:text-red-700" onClick={() => setDeleteOpen(true)}>
              <Trash2 className="size-4" /> Delete
            </Button>
          </div>
        </div>

        {paid && (
          <div className="mb-5 flex flex-col gap-3 rounded-xl bg-emerald-50 p-4 ring-1 ring-emerald-200 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-emerald-800">
              <CheckCircle2 className="mr-1.5 inline size-4 -translate-y-px" />
              Paid{inv.payment_method ? ` by ${inv.payment_method}` : ''}. Switch to the receipt to send proof of payment.
            </p>
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-lg bg-surface p-1 ring-1 ring-emerald-200">
                {(['invoice', 'receipt'] as DocMode[]).map((m) => (
                  <button key={m} onClick={() => setMode(m)}
                    className={cx('rounded-md px-3 py-1 text-sm font-medium capitalize',
                      mode === m ? 'bg-emerald-600 text-white' : 'text-emerald-800 hover:bg-emerald-50')}>
                    {m}
                  </button>
                ))}
              </div>
              <Button variant="ghost" size="sm" loading={busy === 'status'} title="Mark as unpaid"
                onClick={() =>
                  patchStatus({ status: 'unpaid', paid_at: null, payment_method: null, payment_reference: null }, 'Marked as unpaid.')
                }>
                <RotateCcw className="size-4" /> Undo
              </Button>
            </div>
          </div>
        )}
      </div>

      <PaperPreview>
        <InvoiceDocument data={data} profile={profile} mode={effectiveMode} />
      </PaperPreview>

      <PaymentModal
        open={payOpen}
        onClose={() => setPayOpen(false)}
        total={formatMoney(inv.total, inv.currency)}
        onSave={(p) =>
          run('status', async () => {
            const patch = { status: 'paid' as const, ...p }
            await updateInvoice(inv.id, patch)
            setData({ ...inv, ...patch })
            setPayOpen(false)
            toast.success('Payment recorded. Your receipt is ready.')
          })
        }
        saving={busy === 'status'}
      />

      <Modal open={shareOpen} onClose={() => setShareOpen(false)} title="Share with your client">
        <p className="text-sm text-zinc-600">
          Anyone with this link can view and download {inv.number} as a PDF, no sign-in needed. Once it's paid, the link shows the receipt.
        </p>
        <div className="mt-4 flex gap-2">
          <input readOnly value={link} onFocus={(e) => e.target.select()} className={inputClass} aria-label="Share link" />
          <Button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link)
                toast.success('Link copied.')
              } catch {
                toast.error('Copy failed. Select the link and copy it manually.')
              }
            }}
          >
            <Copy className="size-4" /> Copy
          </Button>
        </div>
        <div className="mt-5 flex items-center justify-between gap-3 border-t border-zinc-100 pt-4">
          <a href={link} target="_blank" rel="noreferrer" className="text-sm font-medium text-indigo-600 hover:text-indigo-500">
            Preview what your client sees
          </a>
          <Button
            variant="ghost"
            size="sm"
            loading={busy === 'reset'}
            title="The current link stops working"
            onClick={() =>
              run('reset', async () => {
                const token = await resetShareLink(inv.id)
                setData({ ...inv, share_token: token })
                toast.success('New link created. The old one no longer works.')
              })
            }
          >
            <RotateCcw className="size-3.5" /> Reset link
          </Button>
        </div>
      </Modal>

      <RecurringEditor
        open={!!recurringDraft}
        initial={recurringDraft}
        onClose={() => setRecurringDraft(null)}
        onSaved={() => {
          setRecurringDraft(null)
          navigate('/recurring')
        }}
      />

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Delete invoice?"
        message={<>This permanently deletes <strong>{inv.number}</strong> and its line items. This can't be undone.</>}
        confirmLabel="Delete invoice"
        busy={busy === 'delete'}
        onConfirm={() =>
          run('delete', async () => {
            await deleteInvoice(inv.id)
            toast.success(`${inv.number} deleted.`)
            navigate('/invoices', { replace: true })
          })
        }
      />
    </>
  )
}

function PaymentModal({
  open,
  onClose,
  onSave,
  saving,
  total,
}: {
  open: boolean
  onClose: () => void
  onSave: (p: { paid_at: string; payment_method: string | null; payment_reference: string | null }) => void
  saving: boolean
  total: string
}) {
  const [paidAt, setPaidAt] = useState(todayISO())
  const [method, setMethod] = useState('Bank transfer')
  const [reference, setReference] = useState('')

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record payment"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="success" loading={saving}
            onClick={() => onSave({ paid_at: paidAt || todayISO(), payment_method: method.trim() || null, payment_reference: reference.trim() || null })}>
            Mark as paid
          </Button>
        </>
      }
    >
      <p className="mb-4 text-sm text-zinc-600">
        Record the full payment of <strong className="text-zinc-900">{total}</strong>. You can then download or print a receipt.
      </p>
      <div className="space-y-4">
        <Field label="Payment date">
          {(id) => <input id={id} type="date" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} className={inputClass} />}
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
      </div>
    </Modal>
  )
}
