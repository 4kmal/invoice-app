import { useState } from 'react'
import { useParams } from 'react-router'
import { CheckCircle2, CircleX, Clock } from 'lucide-react'
import { getSharedQuote, respondToQuote } from '../lib/api'
import { formatDate, formatMoney, toISODate } from '../lib/format'
import { docDataFromQuote } from '../lib/quotes'
import { errorMessage } from '../lib/supabase'
import { useAsync } from '../lib/useAsync'
import type { SharedQuote as Shared } from '../lib/types'
import { SharedNotFound, SharedPage, sharedProfile } from '../components/SharedPage'
import { Button, Card, cx, Field, inputClass, PageLoader } from '../components/ui'

/** Public quote for clients: /q/<share_token>. They read it, download it, and accept or decline. */
export default function SharedQuote() {
  const { token = '' } = useParams()
  const { data, error, loading, reload } = useAsync(() => getSharedQuote(token), [token])

  if (loading && data === null) return <PageLoader />
  if (!data) return <SharedNotFound word="Quote" message={error ? 'This quote could not be loaded. Please try again later.' : undefined} />

  const q = data.quote
  const profile = sharedProfile(data.profile, q.currency)
  const from = profile.business_name || 'your supplier'
  const until = q.status === 'sent' && q.valid_until ? ` · ${data.expired ? 'Expired' : 'Valid until'} ${formatDate(q.valid_until)}` : ''
  return (
    <SharedPage
      title={`Quote ${q.number} from ${from}`}
      subtitle={`${formatMoney(q.total, q.currency)}${until}`}
      data={docDataFromQuote(q)}
      profile={profile}
      mode="quote"
    >
      {q.status === 'sent' && !data.expired ? (
        // A new version (the owner edited it) starts the form again.
        <AnswerPanel key={data.version} token={token} shared={data} from={from} onAnswered={reload} />
      ) : (
        <Outcome shared={data} from={from} />
      )}
    </SharedPage>
  )
}

/** Answered or expired: what happened, and what's next. */
function Outcome({ shared, from }: { shared: Shared; from: string }) {
  const q = shared.quote
  const on = q.responded_at ? ` on ${formatDate(toISODate(new Date(q.responded_at)))}` : ''
  const [Icon, tone, title, text] =
    q.status === 'accepted'
      ? [CheckCircle2, 'text-emerald-600', `Accepted${q.responded_name ? ` by ${q.responded_name}` : ''}${on}.`, `Thank you. ${from} will be in touch about the next step.`]
      : q.status === 'declined'
        ? [CircleX, 'text-red-600', `Declined${on}.`, `If you’ve changed your mind, ask ${from} to send it again.`]
        : [Clock, 'text-amber-600', 'This quote has expired.', `Ask ${from} for an up-to-date one.`]
  return (
    <Card className="flex items-start gap-3 p-5">
      <Icon className={cx('mt-0.5 size-5 shrink-0', tone)} />
      <p className="min-w-0 text-sm break-words text-zinc-700" role="status">
        <strong className="font-semibold text-zinc-900">{title}</strong> {text}
      </p>
    </Card>
  )
}

function AnswerPanel({ token, shared, from, onAnswered }: { token: string; shared: Shared; from: string; onAnswered: () => void }) {
  const q = shared.quote
  const [step, setStep] = useState<'choose' | 'accept' | 'decline'>('choose')
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [changed, setChanged] = useState(false)
  const accept = step === 'accept'

  async function send() {
    if (accept && !name.trim()) return setError('Type your name to accept.')
    setBusy(true)
    setError(null)
    try {
      const result = await respondToQuote(token, { accept, version: shared.version, name: accept ? name : '', note })
      if (result === 'changed') setChanged(true)
      else onAnswered() // accepted, declined, expired or already answered: the page shows which
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (changed) {
    return (
      <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
        <p className="text-sm text-zinc-700" role="alert">
          <strong className="font-semibold text-zinc-900">{from} changed this quote after you opened it.</strong> Nothing was sent. Check the new
          version first.
        </p>
        <Button onClick={onAnswered}>Show the new version</Button>
      </Card>
    )
  }

  if (step === 'choose') {
    return (
      <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-zinc-900">Happy with this quote?</h2>
          <p className="mt-1 text-sm text-zinc-600">Read it below, then let {from} know.</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button variant="success" onClick={() => setStep('accept')}>
            <CheckCircle2 className="size-4" /> Accept
          </Button>
          <Button variant="secondary" onClick={() => setStep('decline')}>Decline</Button>
        </div>
      </Card>
    )
  }

  return (
    <Card className="p-5">
      <form
        className="max-w-md space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
      >
        <div>
          <h2 className="text-base font-semibold text-zinc-900">{accept ? 'Accept' : 'Decline'} quote {q.number}</h2>
          <p className="mt-1 text-sm text-zinc-600">
            {accept ? <>You agree to {from}’s quote for <strong className="text-zinc-900">{formatMoney(q.total, q.currency)}</strong>, as shown below.</> : `${from} will be told.`}
          </p>
        </div>
        {accept && (
          <Field label="Your name">
            {(id) => <input id={id} autoFocus autoComplete="name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />}
          </Field>
        )}
        <Field label={accept ? 'Message (optional)' : 'Reason (optional)'}>
          {(id) => (
            <textarea id={id} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass}
              autoFocus={!accept} placeholder={accept ? 'e.g. Can we start on Monday?' : 'e.g. Over our budget for now'} />
          )}
        </Field>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant={accept ? 'success' : 'danger'} loading={busy}>{accept ? 'Accept quote' : 'Decline quote'}</Button>
          <Button variant="ghost" onClick={() => { setStep('choose'); setError(null) }}>Cancel</Button>
        </div>
      </form>
    </Card>
  )
}
