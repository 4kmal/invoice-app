import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import {
  ArrowLeft, CheckCircle2, Copy, Download, Link2, Mail, Pencil, Printer, Repeat, RotateCcw, Send, Trash2,
} from 'lucide-react'
import {
  clearPayments, deleteInvoice, deletePayment, docDataFromInvoice, duplicateInvoice, getInvoice, listPayments, resetShareLink,
  shareUrl, updateInvoice,
} from '../lib/api'
import { balanceDue, displayStatus, dueLabel, formatDate, formatMoney, todayISO } from '../lib/format'
import { useUndoableDelete } from '../lib/useUndoableDelete'
import { PaymentModal } from '../components/PaymentModal'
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
  Button, buttonClass, Card, ConfirmDialog, cx, ErrorBox, inputClass, DocSkeleton, Modal, StatusBadge,
} from '../components/ui'

export default function InvoiceView({ id }: { id: string }) {
  const profile = useLoadedProfile()
  const navigate = useNavigate()
  const toast = useToast()
  const { data: invoice, setData, error, loading, reload } = useAsync(() => getInvoice(id), [id])
  const [mode, setMode] = useState<DocMode>('invoice')
  const [busy, setBusy] = useState<string | null>(null)
  const [payOpen, setPayOpen] = useState(false)
  const [unpaidOpen, setUnpaidOpen] = useState(false)
  const paymentsQ = useAsync(() => listPayments(id), [id])
  const undoableDelete = useUndoableDelete()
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

  if (loading && !invoice) return <DocSkeleton />
  if (error || !invoice) return <ErrorBox message={error ?? 'Invoice not found.'} onRetry={reload} />

  const inv = invoice
  const data = docDataFromInvoice(inv)
  const status = displayStatus(inv)
  const paid = inv.status === 'paid'
  const owed = balanceDue(inv)
  const partial = inv.status !== 'paid' && Number(inv.amount_paid) > 0
  const payments = paymentsQ.data ?? []
  const money = (n: number) => formatMoney(n, inv.currency)
  const reloadAll = () => {
    reload()
    paymentsQ.reload()
  }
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
  // An email to the client with the share link, as an invoice or as a receipt.
  const emailTo = (docMode: DocMode) => {
    if (!inv.client_email) return null
    const kind = docMode === 'receipt' ? 'Receipt' : 'Invoice'
    const from = profile.business_name ? ` from ${profile.business_name}` : ''
    const amount = formatMoney(inv.total, inv.currency)
    const body =
      docMode === 'receipt'
        ? `Hi ${inv.client_name ?? ''},\n\nThank you for your payment of ${amount}. You can view and download the receipt for invoice ${inv.number} here:\n${link}\n\nBest regards,\n${profile.business_name ?? ''}`
        : `Hi ${inv.client_name ?? ''},\n\nPlease find invoice ${inv.number} for ${amount}${inv.due_date ? `, due ${formatDate(inv.due_date)}` : ''}. You can view and download it here:\n${link}\n\nBest regards,\n${profile.business_name ?? ''}`
    return `mailto:${encodeURIComponent(inv.client_email)}?subject=${encodeURIComponent(`${kind} ${inv.number}${from}`)}&body=${encodeURIComponent(body)}`
  }
  const mailto = inv.status === 'draft' ? null : emailTo(effectiveMode)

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
              {inv.client_name || 'No client'} · {money(inv.total)}
              {partial && <> · <span className="font-medium text-zinc-700">{money(owed)} owed</span></>} · {dueLabel(inv)}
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
            <Button
              variant="ghost"
              className="text-red-600 hover:bg-red-50 hover:text-red-700"
              onClick={() => {
                undoableDelete({ ids: [inv.id], message: `${inv.number} deleted.`, run: () => deleteInvoice(inv.id) })
                navigate('/invoices', { replace: true })
              }}
            >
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
              <Button variant="ghost" size="sm" title="Mark as unpaid" onClick={() => setUnpaidOpen(true)}>
                <RotateCcw className="size-4" /> Undo
              </Button>
            </div>
          </div>
        )}

        {partial && (
          <div className="mb-5 rounded-xl bg-sky-50 p-4 text-sm text-sky-800 ring-1 ring-sky-200">
            Part-paid: <strong>{money(Number(inv.amount_paid))}</strong> received of {money(inv.total)}.{' '}
            <strong>{money(owed)}</strong> still owed. The invoice and share link show the balance due.
          </div>
        )}

        {payments.length > 0 && (payments.length > 1 || partial) && (
          <Card className="mb-5 overflow-hidden">
            <h2 className="border-b border-zinc-100 px-5 py-3 text-sm font-semibold text-zinc-900">Payments</h2>
            <ul className="divide-y divide-zinc-100 text-sm">
              {payments.map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-5 py-2.5">
                  <span className="w-28 shrink-0 text-zinc-600">{formatDate(p.paid_on)}</span>
                  <span className="min-w-0 flex-1 truncate text-zinc-500">
                    {[p.method, p.reference].filter(Boolean).join(' · ') || '—'}
                  </span>
                  <span className="font-medium text-zinc-900 tabular-nums">{money(p.amount)}</span>
                  <button
                    onClick={() =>
                      run(`pay-${p.id}`, async () => {
                        await deletePayment(p.id)
                        reloadAll()
                        toast.success('Payment removed.')
                      })
                    }
                    disabled={busy === `pay-${p.id}`}
                    className="rounded-md p-1 text-zinc-400 hover:bg-red-50 hover:text-red-600"
                    aria-label={`Remove payment of ${money(p.amount)}`}
                    title="Remove this payment"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      <PaperPreview>
        <InvoiceDocument data={data} profile={profile} mode={effectiveMode} />
      </PaperPreview>

      <PaymentModal
        invoice={payOpen ? inv : null}
        onClose={() => setPayOpen(false)}
        onSaved={() => {
          setPayOpen(false)
          reloadAll()
        }}
        // Already on the invoice: offer to email the receipt instead of a link back here.
        successAction={(paidInFull) => {
          const receiptMail = paidInFull ? emailTo('receipt') : null
          return receiptMail ? { label: 'Send receipt', onClick: () => window.location.assign(receiptMail) } : undefined
        }}
      />

      <ConfirmDialog
        open={unpaidOpen}
        onClose={() => setUnpaidOpen(false)}
        title="Mark as unpaid?"
        message={<>This removes the recorded payment{payments.length === 1 ? '' : 's'} for <strong>{inv.number}</strong> and turns it back into an unpaid invoice.</>}
        confirmLabel="Mark as unpaid"
        busy={busy === 'unpaid'}
        onConfirm={() =>
          run('unpaid', async () => {
            await clearPayments(inv.id)
            setUnpaidOpen(false)
            reloadAll()
            toast.success('Marked as unpaid.')
          })
        }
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
                toast.warning('Copy failed. Select the link and copy it manually.')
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

    </>
  )
}
