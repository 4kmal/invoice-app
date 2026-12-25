import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import {
  ArrowLeft, CheckCheck, CheckCircle2, CircleX, Copy, Download, FilePlus2, FileText, Link2, Mail, Pencil, Printer, RotateCcw, Send, Trash2,
} from 'lucide-react'
import {
  convertQuote, deleteQuote, duplicateQuote, getQuote, listQuoteEmails, quoteUrl, resetQuoteLink, setQuoteStatus,
} from '../lib/api'
import { messageText } from '../lib/emails'
import { formatDate, formatMoney, toISODate } from '../lib/format'
import { docFileName, downloadPdf } from '../lib/pdf'
import { docDataFromQuote, emailableQuote, quoteDateLabel, quoteStatus } from '../lib/quotes'
import { errorMessage } from '../lib/supabase'
import { useAsync } from '../lib/useAsync'
import { useMediaQuery } from '../lib/useMediaQuery'
import { useUndoableDelete } from '../lib/useUndoableDelete'
import { whatsappUrl } from '../lib/whatsapp'
import type { Quote } from '../lib/types'
import { useLoadedProfile } from '../context/ProfileProvider'
import { useToast } from '../context/ToastProvider'
import { InvoiceDocument, PaperPreview } from '../components/InvoiceDocument'
import { LastEmail } from '../components/LastEmail'
import { SendEmailModal } from '../components/SendEmailModal'
import { ShareModal } from '../components/ShareModal'
import { Button, buttonClass, cx, DocSkeleton, ErrorBox, Menu, StatusBadge } from '../components/ui'

export default function QuoteView({ id }: { id: string }) {
  const profile = useLoadedProfile()
  const navigate = useNavigate()
  const toast = useToast()
  const { data, setData, error, loading, reload } = useAsync(() => getQuote(id), [id])
  const emailsQ = useAsync(() => listQuoteEmails(id), [id])
  const undoableDelete = useUndoableDelete()
  const wide = useMediaQuery('(min-width: 640px)')
  const [busy, setBusy] = useState<string | null>(null)
  const [shareOpen, setShareOpen] = useState(false)
  // "Save & send…" in the editor lands here with ?send=1.
  const [params, setParams] = useSearchParams()
  const [sending, setSending] = useState(params.has('send'))
  const closeSend = () => {
    setSending(false)
    if (params.has('send')) setParams({}, { replace: true })
  }

  // The page title becomes the file name when using "Save as PDF" in the print dialog.
  useEffect(() => {
    if (!data) return
    const previous = document.title
    document.title = docFileName(data, 'quote')
    return () => {
      document.title = previous
    }
  }, [data])

  if (loading && !data) return <DocSkeleton />
  if (error || !data) return <ErrorBox message={error ?? 'Quote not found.'} onRetry={reload} />

  const q = data
  const status = quoteStatus(q)
  const doc = docDataFromQuote(q)
  const locked = q.status === 'accepted'
  const canSend = status === 'draft' || status === 'sent'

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

  const setStatus = (next: Quote['status'], message: string) =>
    run('status', async () => {
      setData(await setQuoteStatus(q.id, next))
      toast.success(message)
    })
  const convert = () => run('convert', async () => navigate(`/invoices/${await convertQuote(q.id)}/edit`))
  const pdf = () => run('pdf', () => downloadPdf(doc, profile, 'quote'))
  const duplicate = () =>
    run('dup', async () => {
      const newId = await duplicateQuote(q)
      toast.success('Copied as a new draft.')
      navigate(`/quotes/${newId}/edit`)
    })
  const remove = () => {
    undoableDelete({ ids: [q.id], message: `${q.number} deleted.`, run: () => deleteQuote(q.id) })
    navigate('/quotes', { replace: true })
  }
  const edit = () => navigate(`/quotes/${q.id}/edit`)

  return (
    <>
      <div className="print:hidden">
        <Link to="/quotes" className="mb-3 inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-900">
          <ArrowLeft className="size-4" /> Quotes
        </Link>

        <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">{q.number}</h1>
              <StatusBadge status={status} />
            </div>
            <p className="mt-1 truncate text-sm text-zinc-500">
              {q.client_name} · {formatMoney(q.total, q.currency)} · {quoteDateLabel(q)}
            </p>
            <LastEmail emails={emailsQ.data ?? []} />
          </div>

          <div className="flex flex-wrap items-center gap-2 lg:shrink-0 lg:flex-nowrap">
            {/* One main action, for where this quote is in its life. */}
            {status === 'draft' && (
              <Button onClick={() => setSending(true)}>
                <Send className="size-4" /> Send quote
              </Button>
            )}
            {status === 'accepted' && (
              <Button variant="success" loading={busy === 'convert'} onClick={convert}>
                <FilePlus2 className="size-4" /> Create invoice
              </Button>
            )}
            {status === 'invoiced' && (
              <Link to={`/invoices/${q.invoice_id}`} className={buttonClass('primary')}>
                <FileText className="size-4" /> Open invoice
              </Link>
            )}
            {(status === 'declined' || status === 'expired') && (
              <Button onClick={edit}>
                <Pencil className="size-4" /> {status === 'declined' ? 'Revise quote' : 'Extend or edit'}
              </Button>
            )}
            {status === 'sent' && (
              <Button variant="secondary" onClick={() => setSending(true)}>
                <Mail className="size-4" /> Email
              </Button>
            )}

            <Button variant="secondary" className="max-sm:hidden" loading={busy === 'pdf'} onClick={pdf}>
              <Download className="size-4" /> PDF
            </Button>
            {q.status !== 'draft' && (
              <Button variant="secondary" className="max-sm:hidden" title="Get a link your client can open" onClick={() => setShareOpen(true)}>
                <Link2 className="size-4" /> Share
              </Button>
            )}
            {canSend && (
              <Button variant="secondary" className="max-sm:hidden" onClick={edit}>
                <Pencil className="size-4" /> Edit
              </Button>
            )}
            <Menu
              asButton
              label="More actions"
              items={[
                {
                  label: 'Mark as sent',
                  icon: <CheckCheck className="size-4" />,
                  onClick: () => void setStatus('sent', 'Marked as sent.'),
                  hidden: status !== 'draft',
                },
                {
                  label: 'Mark as accepted',
                  icon: <CheckCircle2 className="size-4" />,
                  onClick: () => void setStatus('accepted', 'Marked as accepted. You can invoice it now.'),
                  hidden: q.status === 'draft' || locked,
                },
                {
                  label: 'Mark as declined',
                  icon: <CircleX className="size-4" />,
                  onClick: () => void setStatus('declined', 'Marked as declined.'),
                  hidden: q.status !== 'sent',
                },
                {
                  // What the client accepted themselves stays accepted.
                  label: 'Undo “accepted”',
                  icon: <RotateCcw className="size-4" />,
                  onClick: () => void setStatus('sent', 'Back to sent.'),
                  hidden: status !== 'accepted' || !!q.responded_name,
                },
                { label: 'Download PDF', icon: <Download className="size-4" />, onClick: pdf, hidden: wide },
                { label: 'Share link', icon: <Link2 className="size-4" />, onClick: () => setShareOpen(true), hidden: wide || q.status === 'draft' },
                { label: 'Edit', icon: <Pencil className="size-4" />, onClick: edit, hidden: wide || !canSend },
                { label: 'Print', icon: <Printer className="size-4" />, onClick: () => window.print() },
                { label: 'Duplicate as draft', icon: <Copy className="size-4" />, onClick: duplicate },
                { label: 'Delete', icon: <Trash2 className="size-4" />, onClick: remove, danger: true },
              ]}
            />
          </div>
        </div>

        {q.status === 'accepted' && (
          <Banner tone="emerald" icon={<CheckCircle2 className="mr-1.5 inline size-4 -translate-y-px" />}>
            <strong className="font-semibold">{q.responded_name ? `Accepted by ${q.responded_name}` : 'You marked this as accepted'}</strong>
            {q.responded_at && ` on ${formatDate(toISODate(new Date(q.responded_at)))}`}. It can’t be changed now, only copied.
            {q.response_note && <span className="mt-1 block whitespace-pre-line">“{q.response_note}”</span>}
          </Banner>
        )}
        {q.status === 'declined' && (
          <Banner tone="red" icon={<CircleX className="mr-1.5 inline size-4 -translate-y-px" />}>
            <strong className="font-semibold">Declined</strong>
            {q.responded_at && ` on ${formatDate(toISODate(new Date(q.responded_at)))}`}. Revise it and send it again, or leave it here.
            {q.response_note && <span className="mt-1 block whitespace-pre-line">“{q.response_note}”</span>}
          </Banner>
        )}
        {status === 'expired' && (
          <Banner tone="amber">Your client can’t accept this quote any more. Give it a later “valid until” date to open it again.</Banner>
        )}
      </div>

      <PaperPreview>
        <InvoiceDocument data={doc} profile={profile} mode="quote" />
      </PaperPreview>

      <SendEmailModal
        target={sending && canSend ? { kind: 'quote', doc: emailableQuote(q) } : null}
        onClose={closeSend}
        onSent={() => {
          closeSend()
          reload()
          emailsQ.reload()
        }}
      />
      <ShareModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        link={quoteUrl(q.share_token)}
        whatsapp={whatsappUrl(q.client_phone, messageText('quote', emailableQuote(q), profile).body, profile.default_currency)}
        text={`Anyone with this link can view ${q.number}, download it as a PDF, and accept or decline it. No sign-in needed.`}
        onReset={async () => setData({ ...q, share_token: await resetQuoteLink(q.id) })}
      />
    </>
  )
}

const TONES = {
  emerald: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  red: 'bg-red-50 text-red-800 ring-red-200',
  amber: 'bg-amber-50 text-amber-900 ring-amber-200',
}

function Banner({ tone, icon, children }: { tone: keyof typeof TONES; icon?: ReactNode; children: ReactNode }) {
  return (
    <div role="status" className={cx('mb-5 rounded-xl p-4 text-sm break-words ring-1', TONES[tone])}>
      {icon}
      {children}
    </div>
  )
}
