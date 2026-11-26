import { Link } from 'react-router'
import { AlertTriangle, ArrowRight, Building2, CircleDollarSign, Clock, FilePlus2, FileText, TrendingUp } from 'lucide-react'
import type { ReactNode } from 'react'
import { listInvoices } from '../lib/api'
import { displayStatus, formatMoney, sumByCurrency, todayISO } from '../lib/format'
import { useAsync } from '../lib/useAsync'
import { useLoadedProfile } from '../context/ProfileProvider'
import { InvoiceRows } from '../components/InvoiceRows'
import { buttonClass, Card, EmptyState, ErrorBox, PageHeader, PageLoader } from '../components/ui'

function greeting(): string {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

export default function Dashboard() {
  const profile = useLoadedProfile()
  const { data: invoices, error, loading, reload } = useAsync(listInvoices, [])

  if (loading && !invoices) return <PageLoader />
  if (error) return <ErrorBox message={error} onRetry={reload} />
  const all = invoices ?? []

  const today = todayISO()
  const monthStart = `${today.slice(0, 7)}-01`
  const yearStart = `${today.slice(0, 4)}-01-01`
  const unpaid = all.filter((i) => i.status === 'unpaid')
  const overdue = unpaid.filter((i) => displayStatus(i) === 'overdue')
  const paidMonth = all.filter((i) => i.status === 'paid' && (i.paid_at ?? i.issue_date) >= monthStart)
  const paidYear = all.filter((i) => i.status === 'paid' && (i.paid_at ?? i.issue_date) >= yearStart)
  const drafts = all.filter((i) => i.status === 'draft')

  return (
    <>
      <PageHeader
        title={`${greeting()}${profile.business_name ? `, ${profile.business_name}` : ''}`}
        description="Here's where your invoices stand today."
        actions={
          <Link to="/invoices/new" className={buttonClass('primary')}>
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
          amounts={sumByCurrency(unpaid)}
          currency={profile.default_currency}
          sub={`${unpaid.length} unpaid invoice${unpaid.length === 1 ? '' : 's'}`}
        />
        <Stat
          icon={<AlertTriangle className="size-4" />}
          tone="red"
          label="Overdue"
          amounts={sumByCurrency(overdue)}
          currency={profile.default_currency}
          sub={`${overdue.length} invoice${overdue.length === 1 ? '' : 's'} past due`}
        />
        <Stat
          icon={<CircleDollarSign className="size-4" />}
          tone="emerald"
          label="Paid this month"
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
          {overdue.length === 0 && unpaid.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-zinc-500">Nothing outstanding. Nice work! 🎉</p>
          ) : (
            <InvoiceRows invoices={(overdue.length ? overdue : unpaid).slice(0, 6)} compact />
          )}
        </Card>
      </div>
    </>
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
  amounts,
  currency,
  sub,
}: {
  icon: ReactNode
  tone: keyof typeof TONES
  label: string
  amounts: [string, number][]
  currency: string
  sub: string
}) {
  const [main, ...rest] = amounts.length ? amounts : [[currency, 0] as [string, number]]
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-center gap-2">
        <span className={`flex size-7 items-center justify-center rounded-lg ${TONES[tone]}`}>{icon}</span>
        <p className="text-sm font-medium text-zinc-500">{label}</p>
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
