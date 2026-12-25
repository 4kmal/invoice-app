import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import {
  AlertTriangle, ArrowLeft, BellRing, CheckCheck, CheckCircle2, Copy, Download, HandCoins, Link2, Mail, MessageCircle, Pencil, Printer, Repeat,
  RotateCcw, Send, Trash2,
} from 'lucide-react'
import {
  clearPayments, deleteInvoice, deletePayment, dismissPaymentClaim, docDataFromInvoice, duplicateInvoice, getInvoice, listInvoiceEmails,
  listPayments, resetShareLink, shareUrl, updateInvoice,
} from '../lib/api'
import { balanceDue, displayStatus, dueLabel, formatDate, formatMoney, todayISO, toISODate } from '../lib/format'
import { useUndoableDelete } from '../lib/useUndoableDelete'
import { useMediaQuery } from '../lib/useMediaQuery'
import type { ClientMessageKind } from '../lib/clientMessages'
import { PaymentModal } from '../components/PaymentModal'
import { SendEmailModal } from '../components/SendEmailModal'
import { messageText } from '../lib/emails'
import { whatsappUrl } from '../lib/whatsapp'
import { downloadPdf, docFileName } from '../lib/pdf'
import { errorMessage } from '../lib/supabase'
import { useAsync } from '../lib/useAsync'
import type { DocMode, InvoiceEmail, InvoiceWithItems } from '../lib/types'
import { useLoadedProfile } from '../context/ProfileProvider'
import { useToast } from '../context/ToastProvider'
import { InvoiceDocument, PaperPreview } from '../components/InvoiceDocument'
import { RecurringEditor } from '../components/RecurringEditor'
import { templateFromInvoice } from '../lib/recurring'
import type { RecurringInput } from '../lib/types'
import {
  Button, buttonClass, Card, ConfirmDialog, cx, ErrorBox, inputClass, DocSkeleton, Menu, Modal, StatusBadge,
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
  const wide = useMediaQuery('(min-width: 640px)')
  const emailsQ = useAsync(() => listInvoiceEmails(id), [id])
  // "Save & send…" in the editor lands here with ?send=1.
  const [params, setParams] = useSearchParams()
  const [sending, setSending] = useState<ClientMessageKind | null>(params.has('send') ? 'invoice' : null)
  const closeSend = () => {
    setSending(null)
    if (params.has('send')) setParams({}, { replace: true })
  }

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
  const overdue = status === 'overdue'
  const claimed = inv.status === 'unpaid' && !!inv.payment_claimed_at
  const whatsapp = (kind: ClientMessageKind) =>
    whatsappUrl(inv.client_phone, messageText(kind, inv, profile).body, profile.default_currency)

  const downloadThisPdf = () => run('pdf', () => downloadPdf(data, profile, effectiveMode))
  const duplicate = () =>
    run('dup', async () => {
      const newId = await duplicateInvoice(inv)
      toast.success('Copied as a new draft.')
      navigate(`/invoices/${newId}/edit`)
    })
  const remove = () => {
    undoableDelete({ ids: [inv.id], message: `${inv.number} deleted.`, run: () => deleteInvoice(inv.id) })
    navigate('/invoices', { replace: true })
  }

  return (
    <>
      <div className="print:hidden">
        <Link to="/invoices" className="mb-3 inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-900">
          <ArrowLeft className="size-4" /> Invoices
        </Link>

        <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">{inv.number}</h1>
              <StatusBadge status={status} />
              {inv.recurring_id && (
                <Link to="/recurring" className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 ring-1 ring-indigo-600/20 ring-inset hover:bg-indigo-100">
                  <Repeat className="size-3" /> Recurring
                </Link>
              )}
            </div>
            <p className="mt-1 truncate text-sm text-zinc-500">
              {inv.client_name || 'No client'} · {money(inv.total)}
              {partial && <> · <span className="font-medium text-zinc-700">{money(owed)} owed</span></>} · {dueLabel(inv)}
            </p>
            <LastEmail emails={emailsQ.data ?? []} />
          </div>

          <div className="flex flex-wrap items-center gap-2 lg:shrink-0 lg:flex-nowrap">
            {/* One main action, for where this invoice is in its life. */}
            {inv.status === 'draft' && (
              <Button variant="primary" loading={busy === 'status'} onClick={() => setSending('invoice')}>
                <Send className="size-4" /> Send invoice
              </Button>
            )}
            {inv.status === 'unpaid' && (
              <Button variant="success" onClick={() => setPayOpen(true)}>
                <CheckCircle2 className="size-4" /> Record payment
              </Button>
            )}
            {paid && (
              <Button variant="primary" onClick={() => setSending('receipt')}>
                <Send className="size-4" /> Send receipt
              </Button>
            )}

            {/* Then the everyday actions; PDF, Share and Edit move into the menu on phones. */}
            {/* Overdue: the reminder lives in the banner below. */}
            {inv.status === 'unpaid' && !overdue && (
              <Button variant="secondary" onClick={() => setSending('invoice')}>
                <Mail className="size-4" /> Email
              </Button>
            )}
            <Button variant="secondary" className="max-sm:hidden" loading={busy === 'pdf'} onClick={downloadThisPdf}>
              <Download className="size-4" /> PDF
            </Button>
            {inv.status !== 'draft' && (
              <Button variant="secondary" className="max-sm:hidden" title="Get a link your client can open"
                onClick={() => setShareOpen(true)}>
                <Link2 className="size-4" /> Share
              </Button>
            )}
            <Link to={`/invoices/${inv.id}/edit`} className={buttonClass('secondary', 'md', 'max-sm:hidden')}>
              <Pencil className="size-4" /> Edit
            </Link>
            <Menu
              asButton
              label="More actions"
              items={[
                {
                  label: 'Mark as sent',
                  icon: <CheckCheck className="size-4" />,
                  onClick: () => void patchStatus({ status: 'unpaid' }, 'Marked as sent. Now awaiting payment.'),
                  hidden: inv.status !== 'draft',
                },
                {
                  label: 'Email a reminder',
                  icon: <BellRing className="size-4" />,
                  onClick: () => setSending('reminder'),
                  hidden: inv.status !== 'unpaid' || (overdue && !claimed),
                },
                { label: 'Download PDF', icon: <Download className="size-4" />, onClick: downloadThisPdf, hidden: wide },
                {
                  label: 'Share link',
                  icon: <Link2 className="size-4" />,
                  onClick: () => setShareOpen(true),
                  hidden: wide || inv.status === 'draft',
                },
                { label: 'Edit', icon: <Pencil className="size-4" />, onClick: () => navigate(`/invoices/${inv.id}/edit`), hidden: wide },
                { label: 'Print', icon: <Printer className="size-4" />, onClick: () => window.print() },
                { label: 'Duplicate as draft', icon: <Copy className="size-4" />, onClick: duplicate },
                {
                  label: 'Make recurring',
                  icon: <Repeat className="size-4" />,
                  onClick: () => setRecurringDraft(templateFromInvoice(inv, todayISO())),
                  hidden: !!inv.recurring_id,
                },
                { label: 'Delete', icon: <Trash2 className="size-4" />, onClick: remove, danger: true },
              ]}
            />
          </div>
        </div>

        {claimed && (
          <div role="status" className="mb-5 flex flex-col gap-3 rounded-xl bg-sky-50 p-4 ring-1 ring-sky-200 sm:flex-row sm:items-center sm:justify-between">
            <p className="min-w-0 text-sm break-words text-sky-800">
              <HandCoins className="mr-1.5 inline size-4 -translate-y-px" />
              <strong className="font-semibold">{inv.client_name || 'Your client'} says they’ve paid</strong> (
              {formatDate(toISODate(new Date(inv.payment_claimed_at!)))}
              {inv.payment_claim_note && <>, reference {inv.payment_claim_note}</>}). Check that the money has arrived. Automatic
              reminders are paused until you answer.
            </p>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button variant="success" size="sm" onClick={() => setPayOpen(true)}>
                <CheckCircle2 className="size-4" /> Record payment
              </Button>
              <Button
                variant="secondary"
                size="sm"
                loading={busy === 'claim'}
                onClick={() =>
                  run('claim', async () => {
                    await dismissPaymentClaim(inv.id)
                    setData({ ...inv, payment_claimed_at: null, payment_claim_note: null })
                    toast.success('Noted. The invoice stays unpaid, and your client can tell you again.')
                  })
                }
              >
                Not received
              </Button>
            </div>
          </div>
        )}

        {overdue && !claimed && (
          <div role="status" className="mb-5 flex flex-col gap-3 rounded-xl bg-red-50 p-4 ring-1 ring-red-200 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-red-800">
              <AlertTriangle className="mr-1.5 inline size-4 -translate-y-px" />
              <strong className="font-semibold">{dueLabel(inv)}</strong> · {money(owed)} owed. A friendly reminder usually does it.
            </p>
            <div className="flex shrink-0 items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => setSending('reminder')}>
                <BellRing className="size-4" /> Send reminder
              </Button>
              <a href={whatsapp('reminder')} target="_blank" rel="noreferrer" className={buttonClass('secondary', 'sm')}>
                <MessageCircle className="size-4" /> WhatsApp
              </a>
            </div>
          </div>
        )}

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
        successAction={(paidInFull) => (paidInFull ? { label: 'Send receipt', onClick: () => setSending('receipt') } : undefined)}
      />

      <SendEmailModal
        target={sending && { kind: sending, doc: inv }}
        onClose={closeSend}
        onSent={() => {
          closeSend()
          reload()
          emailsQ.reload()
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
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <a href={whatsapp(paid ? 'receipt' : 'invoice')} target="_blank" rel="noreferrer" className={buttonClass('secondary', 'sm')}>
              <MessageCircle className="size-4" /> Send on WhatsApp
            </a>
            <a href={link} target="_blank" rel="noreferrer" className="text-sm font-medium text-indigo-600 hover:text-indigo-500">
              Preview what your client sees
            </a>
          </div>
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

const EMAIL_LABELS: Record<InvoiceEmail['kind'], string> = {
  invoice_email: 'Emailed',
  receipt_email: 'Receipt emailed',
  reminder_email: 'Reminder emailed',
  client_reminder_before: 'Reminder emailed automatically',
  client_reminder_after: 'Reminder emailed automatically',
}

/** "Emailed to daniel@… on 26 Dec 2026", or that the last email is queued or failed. */
function LastEmail({ emails }: { emails: InvoiceEmail[] }) {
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
            ? `${EMAIL_LABELS[last.kind]} to ${to} on ${on}${sent > 1 ? ` · ${sent} emails in total` : ''}`
            : `Email to ${to} is on its way`}
      </span>
    </p>
  )
}
