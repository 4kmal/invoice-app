import { Link, useNavigate } from 'react-router'
import {
  AlertTriangle, ArrowRight, BellRing, Building2, CheckCircle2, CircleCheck, CircleDollarSign, Clock, FilePlus2, FileText, Lightbulb, PiggyBank, Target, TrendingUp,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { convertQuote, listExpenses, listInvoices, listQuotesToInvoice } from '../lib/api'
import { goalProgress, receiptsBetween, taxReserve } from '../lib/analytics'
import { displayStatus, formatMoney, formatMoneyWhole, parseISODate, sumByCurrency, sumOwedByCurrency, todayISO } from '../lib/format'
import { partMissing } from '../lib/loadPart'
import { VIZ } from '../lib/viz'
import { errorMessage } from '../lib/supabase'
import type { DueIdea } from '../lib/ideas'
import type { BusinessProfile, Expense, InvoiceSummary, QuoteSummary } from '../lib/types'
import { useAsync } from '../lib/useAsync'
import { useIdeaBank } from '../lib/useIdeaBank'
import { useLoadedProfile } from '../context/ProfileProvider'
import { useToast } from '../context/ToastProvider'
import { InvoiceRows } from '../components/InvoiceRows'
import { useHiddenIds } from '../lib/useUndoableDelete'
import { PaymentModal } from '../components/PaymentModal'
import { SendEmailModal } from '../components/SendEmailModal'
import { Button, buttonClass, Card, cx, EmptyState, ErrorBox, PageHeader, StatSkeleton, StatusBadge, Tick } from '../components/ui'

function greeting(): string {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

export default function Dashboard() {
  const profile = useLoadedProfile()
  const { data: invoices, error, loading, reload } = useAsync(listInvoices, [])
  // Extras: if one fails, the rest still shows.
  const quotesQ = useAsync(listQuotesToInvoice, [])
  const expensesQ = useAsync(() => listExpenses(`${todayISO().slice(0, 4)}-01-01`), [])
  const hasIdeas = useIdeaBank()
  const ideasQ = useAsync(async () => (hasIdeas ? (await import('../lib/ideas')).listDueIdeas(todayISO()) : []), [hasIdeas])
  const hidden = useHiddenIds()
  const [paying, setPaying] = useState<InvoiceSummary | null>(null)
  const [reminding, setReminding] = useState<InvoiceSummary | null>(null)

  if (loading && !invoices) return <StatSkeleton />
  if (error) return <ErrorBox message={error} onRetry={reload} />
  const all = (invoices ?? []).filter((i) => !hidden.has(i.id))

  const today = todayISO()
  const monthStart = `${today.slice(0, 7)}-01`
  const yearStart = `${today.slice(0, 4)}-01-01`
  const unpaid = all.filter((i) => i.status === 'unpaid')
  const overdue = unpaid.filter((i) => displayStatus(i) === 'overdue')
  // "Client says paid" first: one look at the bank settles it. Then what's late, or else what's coming up.
  const claimed = unpaid.filter((i) => i.payment_claimed_at)
  const toInvoice = (quotesQ.data ?? []).filter((q) => !hidden.has(q.id))
  const attention = [...claimed, ...(overdue.length ? overdue : unpaid).filter((i) => !i.payment_claimed_at)]
  // Every payment, deposits included, on the day it arrived.
  const paidMonth = receiptsBetween(all, monthStart, today)
  const paidYear = receiptsBetween(all, yearStart, today)
  const dueIdeas = ideasQ.data ?? []
  const drafts = all.filter((i) => i.status === 'draft')

  return (
    <>
      <PageHeader
        title={`${greeting()}${profile.business_name ? `, ${profile.business_name}` : ''}`}
        description="Here's where your invoices stand today."
        actions={
          // Phones already have + New in the top bar.
          <Link to="/invoices/new" className={buttonClass('primary', 'md', 'max-lg:hidden')}>
            <FilePlus2 className="size-4" /> New invoice
          </Link>
        }
      />

      {!profile.business_name && (
        <Card className="mb-6 flex flex-col gap-4 p-5 sm:flex-row sm:items-center">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-600">
            <Building2 className="size-5" />
          </div>
          <div className="flex-1">
            <p className="font-medium text-zinc-900">Add your business details</p>
            <p className="text-sm text-zinc-500">
              Your name, logo, address and bank details appear on every invoice and receipt.
            </p>
          </div>
          <Link to="/settings" className={buttonClass('secondary')}>
            Set up now <ArrowRight className="size-4" />
          </Link>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Stat
          icon={<Clock className="size-4" />}
          tone="amber"
          label="Outstanding"
          amounts={sumOwedByCurrency(unpaid)}
          currency={profile.default_currency}
          sub={`${unpaid.length} unpaid invoice${unpaid.length === 1 ? '' : 's'}`}
        />
        <Stat
          icon={<AlertTriangle className="size-4" />}
          tone="red"
          label="Overdue"
          amounts={sumOwedByCurrency(overdue)}
          currency={profile.default_currency}
          sub={`${overdue.length} invoice${overdue.length === 1 ? '' : 's'} past due`}
        />
        <Stat
          icon={<CircleDollarSign className="size-4" />}
          tone="emerald"
          label="Paid this month"
          shortLabel="This month"
          amounts={sumByCurrency(paidMonth)}
          currency={profile.default_currency}
          sub={`${paidMonth.length} payment${paidMonth.length === 1 ? '' : 's'}`}
        />
        <Stat
          icon={<TrendingUp className="size-4" />}
          tone="indigo"
          label={`Paid in ${today.slice(0, 4)}`}
          amounts={sumByCurrency(paidYear)}
          currency={profile.default_currency}
          sub={`${drafts.length} draft${drafts.length === 1 ? '' : 's'} in progress`}
        />
      </div>

      <PlanningCards invoices={all} expenses={(expensesQ.data ?? []).filter((e) => !hidden.has(e.id))} today={today} profile={profile} />

      <div className="mt-6 grid gap-6 xl:grid-cols-5">
        <Card className="overflow-hidden xl:col-span-3">
          <div className="flex items-center justify-between border-b border-zinc-100 px-5 py-4">
            <h2 className="font-semibold text-zinc-900">Recent invoices</h2>
            {all.length > 0 && (
              <Link to="/invoices" className="text-sm font-medium text-indigo-600 hover:text-indigo-500">
                View all
              </Link>
            )}
          </div>
          {all.length === 0 ? (
            <EmptyState
              icon={<FileText className="size-5" />}
              title="No invoices yet"
              description="Create your first invoice. It only takes a minute."
              action={
                <Link to="/invoices/new" className={buttonClass('primary')}>
                  <FilePlus2 className="size-4" /> Create invoice
                </Link>
              }
            />
          ) : (
            <InvoiceRows invoices={all.slice(0, 6)} compact />
          )}
        </Card>

        <Card className="overflow-hidden xl:col-span-2">
          <div className="border-b border-zinc-100 px-5 py-4">
            <h2 className="font-semibold text-zinc-900">Needs attention</h2>
          </div>
          <AcceptedQuotes quotes={toInvoice} />
          <DueIdeas ideas={dueIdeas} onChange={ideasQ.setData} />
          {attention.length === 0 ? (
            toInvoice.length === 0 && dueIdeas.length === 0 && <p className="px-5 py-10 text-center text-sm text-zinc-500">Nothing outstanding. Nice work! 🎉</p>
          ) : (
            <InvoiceRows
              invoices={attention.slice(0, 6)}
              listOnly
              rowActions={(inv) => {
                const small = 'h-8 gap-1.5 rounded-lg px-2.5 text-xs'
                return (
                  <>
                    {!inv.payment_claimed_at && (
                      <button type="button" onClick={() => setReminding(inv)} className={buttonClass('secondary', 'sm', small)}
                        title={`Email ${inv.client_name ?? 'the client'} a reminder`}>
                        <BellRing className="size-3.5" /> Remind
                      </button>
                    )}
                    <button type="button" onClick={() => setPaying(inv)} className={buttonClass('secondary', 'sm', cx(small, 'text-emerald-700'))}>
                      <CheckCircle2 className="size-3.5" /> {inv.payment_claimed_at ? 'Record payment' : 'Mark paid'}
                    </button>
                  </>
                )
              }}
            />
          )}
        </Card>
      </div>

      <PaymentModal
        invoice={paying}
        onClose={() => setPaying(null)}
        onSaved={() => {
          setPaying(null)
          reload()
        }}
      />
      <SendEmailModal
        target={reminding && { kind: 'reminder', doc: reminding }}
        onClose={() => setReminding(null)}
        onSent={() => {
          setReminding(null)
          reload()
        }}
      />
    </>
  )
}

/** Work the client has agreed to that still needs an invoice. */
function AcceptedQuotes({ quotes }: { quotes: QuoteSummary[] }) {
  const navigate = useNavigate()
  const toast = useToast()
  const [busy, setBusy] = useState<string | null>(null)
  if (quotes.length === 0) return null

  async function convert(q: QuoteSummary) {
    setBusy(q.id)
    try {
      navigate(`/invoices/${await convertQuote(q.id)}/edit`)
    } catch (err) {
      toast.error(errorMessage(err))
      setBusy(null)
    }
  }

  return (
    <ul className="divide-y divide-zinc-100 border-b border-zinc-100">
      {quotes.slice(0, 4).map((q) => (
        <li key={q.id}>
          <Link to={`/quotes/${q.id}`} className="block px-4 pt-3 pb-2 active:bg-zinc-50">
            <div className="flex items-baseline gap-3">
              <p className="min-w-0 flex-1 truncate font-medium text-zinc-900">{q.client_name}</p>
              <p className="shrink-0 font-medium whitespace-nowrap text-zinc-900 tabular-nums">{formatMoney(q.total, q.currency)}</p>
            </div>
            <div className="mt-1 flex min-w-0 items-center gap-2 text-xs text-zinc-500">
              <StatusBadge status="accepted" />
              <span className="truncate">{q.number} · not invoiced yet</span>
            </div>
          </Link>
          <div className="px-4 pb-3">
            <Button variant="secondary" size="sm" className="h-8 gap-1.5 rounded-lg px-2.5 text-xs" loading={busy === q.id} onClick={() => convert(q)}>
              <FilePlus2 className="size-3.5" /> Create invoice
            </Button>
          </div>
        </li>
      ))}
    </ul>
  )
}

/** Notes from the idea bank whose date has come. */
function DueIdeas({ ideas, onChange }: { ideas: DueIdea[]; onChange: (ideas: DueIdea[]) => void }) {
  const toast = useToast()
  if (ideas.length === 0) return null

  async function done(idea: DueIdea) {
    onChange(ideas.filter((i) => i !== idea))
    try {
      const { changeNotes, patchNote } = await import('../lib/ideas').catch(partMissing)
      await changeNotes(idea.card, patchNote(idea.note.id, { completed: true }))
      toast.success('Done. Nice work!')
    } catch (err) {
      onChange(ideas)
      toast.error(`Couldn’t save: ${errorMessage(err)}`)
    }
  }

  return (
    <ul className="divide-y divide-zinc-100 border-b border-zinc-100">
      {ideas.slice(0, 5).map((idea) => (
        <li key={`${idea.card.id}/${idea.note.id}`} className="flex items-start gap-3 px-4 py-3">
          <Tick checked={false} label={`Done: ${idea.text.slice(0, 80)}`} onChange={() => void done(idea)} />
          <Link to={`/ideas?${new URLSearchParams({ tab: idea.card.type, card: idea.card.id })}`} className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-zinc-900">{idea.text}</p>
            <p className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-zinc-500">
              <Lightbulb className="size-3 shrink-0" />
              <span className="truncate">{idea.card.title}</span>
              <span className={cx('shrink-0 font-medium', idea.late ? 'text-red-700' : 'text-amber-700')}>· {idea.when}</span>
            </p>
          </Link>
        </li>
      ))}
      {ideas.length > 5 && (
        <li>
          <Link to="/ideas" className="block px-4 py-2.5 text-sm font-medium text-indigo-600 hover:text-indigo-500">
            {ideas.length - 5} more in Ideas
          </Link>
        </li>
      )}
    </ul>
  )
}

/** Monthly goal progress + tax set-aside. Each appears only once configured in Settings. */
export function PlanningCards({
  invoices,
  expenses = [],
  today,
  profile,
}: {
  invoices: InvoiceSummary[]
  /** This year's. */
  expenses?: Expense[]
  today: string
  profile: Pick<BusinessProfile, 'default_currency' | 'monthly_goal' | 'tax_reserve_pct'>
}) {
  const currency = profile.default_currency
  const goal = profile.monthly_goal ? Number(profile.monthly_goal) : 0
  const pct = Number(profile.tax_reserve_pct) || 0
  const money = (n: number) => formatMoneyWhole(n, currency)
  const monthName = parseISODate(today).toLocaleDateString('en-GB', { month: 'long' })

  if (!goal && !pct) {
    return (
      <Link
        to="/settings"
        className="mt-6 flex items-center gap-3 rounded-xl border border-dashed border-zinc-300 px-5 py-4 text-sm text-zinc-600 hover:border-indigo-300 hover:bg-indigo-50/40"
      >
        <Target className="size-5 shrink-0 text-indigo-500" />
        <span>
          <span className="font-medium text-zinc-900">Set a monthly income goal and tax set-aside</span> to track progress here.
        </span>
        <ArrowRight className="ml-auto size-4 shrink-0" />
      </Link>
    )
  }

  const g = goal ? goalProgress(invoices, today, goal, currency) : null
  const t = pct ? taxReserve(invoices, today, pct, currency, expenses) : null
  const reached = !!g && g.progress >= 1

  return (
    <div className={`mt-6 grid gap-3 sm:gap-4 ${g && t ? 'lg:grid-cols-3' : ''}`}>
      {g && (
        <Card className={`p-5 ${t ? 'lg:col-span-2' : ''}`}>
          <div className="flex items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-sm font-medium text-zinc-500">
              <Target className="size-4 text-indigo-500" /> {monthName} goal
            </p>
            <Link to="/insights" className="text-xs font-medium text-indigo-600 hover:text-indigo-500">Insights</Link>
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-zinc-900">
            {money(g.received)} <span className="text-base font-normal text-zinc-500">of {money(g.goal)} received</span>
          </p>
          <div
            className="mt-3 h-2 w-full overflow-hidden rounded-full"
            style={{ background: VIZ.track }}
            role="meter"
            aria-valuemin={0}
            aria-valuemax={g.goal}
            aria-valuenow={g.received}
            aria-label={`${monthName} goal progress`}
          >
            <div
              className="h-2 rounded-full"
              style={{ width: `${Math.min(g.progress, 1) * 100}%`, background: reached ? VIZ.status.good : VIZ.series1 }}
            />
          </div>
          <p className="mt-2 flex items-center gap-1.5 text-sm text-zinc-600">
            {reached ? (
              <>
                <CircleCheck className="size-4" style={{ color: VIZ.status.good }} /> Goal reached. Nice work!
              </>
            ) : (
              <>
                {money(g.remaining)} to go · {money(g.invoiced)} invoiced this month
                {g.toInvoice > 0 && <span className="text-zinc-500"> (invoice {money(g.toInvoice)} more to make it possible)</span>}
              </>
            )}
          </p>
        </Card>
      )}
      {t && (
        <Card className="p-5">
          <p className="flex items-center gap-2 text-sm font-medium text-zinc-500">
            <PiggyBank className="size-4 text-indigo-500" /> Tax set-aside ({Number(t.pct)}%)
          </p>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-zinc-900">
            {money(t.month)} <span className="text-base font-normal text-zinc-500">this month</span>
          </p>
          <p className="mt-2 text-sm text-zinc-600">
            {money(t.year)} for {today.slice(0, 4)} so far, from {money(t.receivedYear)} received
            {t.expensesYear > 0 && ` minus ${money(t.expensesYear)} in expenses`}.
          </p>
          {t.expensesYear > 0 && <p className="mt-1 text-xs text-zinc-500">An estimate: not every cost may be deductible.</p>}
        </Card>
      )}
    </div>
  )
}

const TONES = {
  amber: 'bg-amber-50 text-amber-600',
  red: 'bg-red-50 text-red-600',
  emerald: 'bg-emerald-50 text-emerald-600',
  indigo: 'bg-indigo-50 text-indigo-600',
}

function Stat({
  icon,
  tone,
  label,
  shortLabel,
  amounts,
  currency,
  sub,
}: {
  icon: ReactNode
  tone: keyof typeof TONES
  label: string
  /** Shown on phones, where the full label would wrap. */
  shortLabel?: string
  amounts: [string, number][]
  currency: string
  sub: string
}) {
  const [main, ...rest] = amounts.length ? amounts : [[currency, 0] as [string, number]]
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-center gap-2">
        <span className={`flex size-7 shrink-0 items-center justify-center rounded-lg ${TONES[tone]}`}>{icon}</span>
        <p className="min-w-0 truncate text-sm font-medium text-zinc-500">
          {shortLabel ? (
            <>
              <span className="sm:hidden">{shortLabel}</span>
              <span className="hidden sm:inline">{label}</span>
            </>
          ) : (
            label
          )}
        </p>
      </div>
      <p className="mt-3 truncate text-xl font-semibold tracking-tight text-zinc-900 tabular-nums sm:text-2xl">
        {formatMoney(main[1], main[0])}
      </p>
      {rest.map(([cur, amt]) => (
        <p key={cur} className="text-sm font-medium text-zinc-700 tabular-nums">
          + {formatMoney(amt, cur)}
        </p>
      ))}
      <p className="mt-1 text-xs text-zinc-500">{sub}</p>
    </Card>
  )
}
