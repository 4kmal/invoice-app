import { useEffect, useState } from 'react'
import { Mail, MessageCircle, Send, TriangleAlert } from 'lucide-react'
import { emailConfigured, markInvoicesSent, markQuoteSent, sendClientEmail } from '../lib/api'
import type { ClientMessageKind } from '../lib/clientMessages'
import { mailtoUrl, messageText, type EmailableDoc } from '../lib/emails'
import { errorMessage } from '../lib/supabase'
import { whatsappUrl } from '../lib/whatsapp'
import { useAuth } from '../context/AuthProvider'
import { useLoadedProfile } from '../context/ProfileProvider'
import { useToast } from '../context/ToastProvider'
import { Button, buttonClass, Field, inputClass, Modal } from './ui'

export interface SendTarget {
  kind: ClientMessageKind
  doc: EmailableDoc
}

const TITLES: Record<ClientMessageKind, string> = {
  invoice: 'Send invoice',
  receipt: 'Send receipt',
  reminder: 'Send reminder',
  quote: 'Send quote',
}

/**
 * Emails the client an invoice, receipt, reminder or quote with a link to view it. Sending a draft marks it as sent.
 * `onSent` runs after anything that changed the document (emailed, or marked as sent).
 */
export function SendEmailModal({ target, onClose, onSent }: { target: SendTarget | null; onClose: () => void; onSent: () => void }) {
  if (!target) return null
  return <SendForm key={`${target.kind}:${target.doc.id}`} {...target} onClose={onClose} onSent={onSent} />
}

function SendForm({ kind, doc, onClose, onSent }: SendTarget & { onClose: () => void; onSent: () => void }) {
  const profile = useLoadedProfile()
  const { user } = useAuth()
  const toast = useToast()
  const [to, setTo] = useState(doc.client_email ?? '')
  const [note, setNote] = useState('')
  const [configured, setConfigured] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'send' | 'mark' | null>(null)

  useEffect(() => {
    emailConfigured().then(setConfigured).catch(() => {}) // the send itself reports real problems
  }, [])

  const quote = kind === 'quote'
  const draft = doc.status === 'draft'
  const message = messageText(kind, doc, profile, note)
  const replyTo = profile.email?.trim() || user?.email

  async function act(what: 'send' | 'mark', fn: () => Promise<void>) {
    setBusy(what)
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  const send = () => {
    if (!to.trim()) return setError('Enter your client’s email address.')
    void act('send', async () => {
      await sendClientEmail({ kind, id: doc.id, to: to.trim(), message: note.trim() })
      toast.success(`Emailed to ${to.trim()}.`)
      onSent()
    })
  }

  // The link only opens once the document is marked as sent, so do that before leaving for another app.
  const markSent = async () => {
    if (!draft) return
    await (quote ? markQuoteSent(doc.id) : markInvoicesSent([doc.id]))
    onSent()
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`${TITLES[kind]} · ${doc.number}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={busy === 'send'} disabled={!configured || !!busy} onClick={send}>
            <Send className="size-4" /> Send
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (configured && !busy) send()
        }}
      >
        {!configured && (
          <p className="flex gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" />
            Email sending isn’t set up on this server yet. Use WhatsApp or your own mail app below.
          </p>
        )}
        <Field label="To">
          {(id) => (
            <input id={id} type="email" autoFocus={!doc.client_email} value={to} onChange={(e) => setTo(e.target.value)}
              className={inputClass} placeholder="client@example.com" />
          )}
        </Field>
        <Field label="Add a message (optional)">
          {(id) => (
            <textarea id={id} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass}
              placeholder="e.g. Great working with you on this one!" />
          )}
        </Field>
        <div>
          <p className="mb-1.5 text-sm font-medium text-zinc-700">Preview</p>
          <div className="rounded-lg bg-zinc-50 p-3 text-sm ring-1 ring-zinc-200">
            <p className="font-medium text-zinc-900">{message.subject}</p>
            <p className="mt-2 break-words whitespace-pre-line text-zinc-600">{message.body}</p>
          </div>
          <p className="mt-1.5 text-xs text-zinc-500">
            {replyTo && <>Replies go to {replyTo}. </>}
            {kind !== 'receipt' && !quote && profile.payment_details && 'Your payment details are included. '}
            {draft && `Sending also marks the ${quote ? 'quote' : 'invoice'} as sent.`}
          </p>
        </div>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex flex-wrap items-center gap-1 border-t border-zinc-100 pt-3">
          <a
            href={whatsappUrl(doc.client_phone, message.body, profile.default_currency)}
            target="_blank"
            rel="noreferrer"
            className={buttonClass('ghost', 'sm')}
            onClick={() => {
              markSent().catch((err) => toast.error(errorMessage(err)))
            }}
          >
            <MessageCircle className="size-4" /> WhatsApp
          </a>
          <a
            href={mailtoUrl(to.trim(), message)}
            className={buttonClass('ghost', 'sm')}
            onClick={() => {
              markSent().catch((err) => toast.error(errorMessage(err)))
            }}
          >
            <Mail className="size-4" /> My mail app
          </a>
          {draft && (
            <Button variant="ghost" size="sm" loading={busy === 'mark'} disabled={!!busy}
              onClick={() => act('mark', async () => {
                await markSent()
                toast.success(quote ? 'Marked as sent.' : 'Marked as sent. Now awaiting payment.')
              })}>
              Just mark as sent
            </Button>
          )}
        </div>
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}
