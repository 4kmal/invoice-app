import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import {
  Calculator, ChartColumn, CircleAlert, CircleCheck, Clock, OctagonAlert, Settings as SettingsIcon, Table2, TriangleAlert,
} from 'lucide-react'
import { listExpenses, listInvoices, listRecurring } from '../lib/api'
import {
  agingBuckets, averageInvoice, cashForecast, clientShares, currenciesUsed, expenseShares, monthlySeries, paymentBehaviour, rateHelper,
  type AgingKey, type MonthPoint,
} from '../lib/analytics'
import { formatDate, formatMoney, formatMoneyCompact, formatMoneyWhole, todayISO } from '../lib/format'
import { useAsync } from '../lib/useAsync'
import { useMediaQuery } from '../lib/useMediaQuery'
import { VIZ } from '../lib/viz'
import type { BusinessProfile, Expense, InvoiceSummary, RecurringTemplate } from '../lib/types'
import { projectedRuns } from '../lib/recurring'
import { useLoadedProfile } from '../context/ProfileProvider'
import { Card, cx, ErrorBox, Field, inputClass, PageHeader, StatSkeleton } from '../components/ui'

const RANGES = [6, 12, 24] as const

export default function Insights() {
  const profile = useLoadedProfile()
  const { data, error, loading, reload } = useAsync(
    () => Promise.all([listInvoices(), listRecurring(), listExpenses()]).then(([invoices, templates, expenses]) => ({ invoices, templates, expenses })),
    [],
  )
  if (loading && !data) return <StatSkeleton />
  if (error) return <ErrorBox message={error} onRetry={reload} />
  return <InsightsView invoices={data?.invoices ?? []} templates={data?.templates ?? []} expenses={data?.expenses ?? []} profile={profile} />
}

/** The whole Insights page for a given set of invoices (pure: no fetching). */
export function InsightsView({
  invoices,
  templates = [],
  expenses = [],
  profile,
  today = todayISO(),
}: {
  invoices: InvoiceSummary[]
  templates?: RecurringTemplate[]
  expenses?: Expense[]
  profile: Pick<BusinessProfile, 'default_currency' | 'monthly_goal' | 'billable_hours'>
  today?: string
}) {
  const [months, setMonths] = useState<(typeof RANGES)[number]>(12)
  const [pickedCurrency, setPickedCurrency] = useState<string | null>(null)

  const currencies = useMemo(() => currenciesUsed(invoices, expenses), [invoices, expenses])
  const currency =
    pickedCurrency ?? (currencies.includes(profile.default_currency) || currencies.length === 0 ? profile.default_currency : currencies[0])

  const m = useMemo(() => {
    const series = monthlySeries(invoices, today, months, currency, expenses)
    const from = `${series[0].month}-01`
    const inCur = invoices.filter((i) => i.currency === currency)
    const behaviour = paymentBehaviour(inCur)
    const paid = inCur.filter((i) => i.status === 'paid' && i.paid_at && i.paid_at >= from)
    return {
      series,
      from,
      shares: clientShares(invoices, from, today, currency),
      spending: expenseShares(expenses, from, today, currency),
      behaviour,
      aging: agingBuckets(invoices, today, currency),
      // Not-yet-created recurring invoices count towards the forecast too.
      forecast: cashForecast(
        invoices,
        today,
        currency,
        behaviour,
        projectedRuns(templates, today).filter((p) => p.currency === currency),
      ),
      received: series.reduce((s, p) => s + p.received, 0),
      invoiced: series.reduce((s, p) => s + p.invoiced, 0),
      avgDaysToPay: paid.length
        ? Math.round(paid.reduce((s, i) => s + (Date.parse(i.paid_at!) - Date.parse(i.issue_date)) / 86_400_000, 0) / paid.length)
        : null,
      avgInvoice: averageInvoice(invoices, today, currency),
    }
  }, [invoices, templates, expenses, today, months, currency])

  const money = (n: number) => formatMoneyWhole(n, currency)
  const outstanding = m.aging.reduce((s, b) => s + b.amount, 0)
  // Profit means nothing until there are costs to take off, so it appears with the first expense.
  const tracksExpenses = expenses.length > 0
  const period = `in the last ${months} months`

  return (
    <>
      <PageHeader title="Insights" description="How your freelance income is doing, and what to do next." />

      {/* One filter row scopes every chart below */}
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-lg bg-zinc-100 p-1" role="group" aria-label="Period">
          {RANGES.map((r) => (
            <button
              key={r}
              onClick={() => setMonths(r)}
              aria-pressed={months === r}
              className={cx(
                'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                months === r ? 'bg-surface text-zinc-900 shadow-sm dark:bg-zinc-300' : 'text-zinc-600 hover:text-zinc-900',
              )}
            >
              {r} months
            </button>
          ))}
        </div>
        {currencies.length > 1 && (
          <div className="w-28">
            <select aria-label="Currency" value={currency} onChange={(e) => setPickedCurrency(e.target.value)} className={inputClass}>
              {currencies.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        )}
        <span className="text-xs text-zinc-500">
          {formatDate(m.from)} – {formatDate(today)}
        </span>
      </div>

      {/* Headline numbers */}
      <div className={cx('grid grid-cols-2 gap-3 sm:gap-4', tracksExpenses ? 'lg:grid-cols-3' : 'xl:grid-cols-4')}>
        <Tile label="Received" value={money(m.received)} sub={period} />
        {tracksExpenses && (
          <>
            <Tile label="Expenses" value={money(m.spending.total)} sub={period} />
            <Tile label="Profit" value={money(m.received - m.spending.total)} sub="received minus expenses, before tax" />
          </>
        )}
        <Tile label="Invoiced" value={money(m.invoiced)} sub={period} />
        <Tile label="Outstanding now" value={money(outstanding)} sub={`${m.aging.reduce((s, b) => s + b.count, 0)} unpaid invoice(s)`} />
        <Tile
          label="Average time to pay"
          value={m.avgDaysToPay === null ? '—' : `${m.avgDaysToPay} days`}
          sub={m.avgDaysToPay === null ? 'no payments recorded yet' : 'from invoice date to payment'}
        />
      </div>

      <IncomeCard
        series={m.series}
        currency={currency}
        goal={profile.monthly_goal ? Number(profile.monthly_goal) : null}
        withExpenses={tracksExpenses}
      />

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <ClientBreakdown shares={m.shares} currency={currency} months={months} />
          {tracksExpenses && <SpendingBreakdown spending={m.spending} currency={currency} months={months} />}
        </div>
        <PaymentBehaviourCard behaviour={m.behaviour} aging={m.aging} currency={currency} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <ForecastCard forecast={m.forecast} currency={currency} className="lg:col-span-3" />
        <RateHelper
          className="lg:col-span-2"
          currency={currency}
          defaultGoal={profile.monthly_goal ? Number(profile.monthly_goal) : null}
          defaultHours={profile.billable_hours ? Number(profile.billable_hours) : null}
          avgInvoice={m.avgInvoice}
        />
      </div>
    </>
  )
}

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

function Tile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <Card className="p-4 sm:p-5">
      <p className="text-sm font-medium text-zinc-500">{label}</p>
      <p className="mt-2 truncate text-xl font-semibold tracking-tight text-zinc-900 sm:text-2xl">{value}</p>
      <p className="mt-1 text-xs text-zinc-500">{sub}</p>
    </Card>
  )
}

function CardHeader({ title, sub, right }: { title: string; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="font-semibold text-zinc-900">{title}</h2>
        {sub && <p className="mt-0.5 text-sm text-zinc-500">{sub}</p>}
      </div>
      {right}
    </div>
  )
}

function Swatch({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-zinc-600">
      <span className="size-2.5 rounded-[3px]" style={{ background: color }} aria-hidden="true" />
      {label}
    </span>
  )
}

// --- 1. Income chart --------------------------------------------------------

const SERIES = {
  received: { label: 'Received', color: VIZ.series1 },
  invoiced: { label: 'Invoiced', color: VIZ.series2 },
  expenses: { label: 'Expenses', color: VIZ.series3 },
}

function IncomeCard({
  series,
  currency,
  goal,
  withExpenses,
}: {
  series: MonthPoint[]
  currency: string
  goal: number | null
  withExpenses: boolean
}) {
  const [asTable, setAsTable] = useState(false)
  const wide = useMediaQuery('(min-width: 640px)') // phones: less air between bars, so they stay readable
  const keys = (['received', 'invoiced', 'expenses'] as const).filter((k) => k !== 'expenses' || withExpenses)
  const max = Math.max(goal ?? 0, ...series.flatMap((p) => keys.map((k) => p[k])))
  const axis = (n: number) => (max >= 10_000 ? formatMoneyCompact(n, currency) : formatMoneyWhole(n, currency))
  const empty = series.every((p) => keys.every((k) => p[k] === 0))

  return (
    <Card className="mt-6 p-5">
      <CardHeader
        title={withExpenses ? 'Income and expenses' : 'Income'}
        sub={withExpenses ? 'Money received, invoiced and spent, per month' : 'Money invoiced vs actually received, per month'}
        right={
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="flex items-center gap-3">
              {keys.map((k) => <Swatch key={k} color={SERIES[k].color} label={SERIES[k].label} />)}
            </div>
            <button
              onClick={() => setAsTable((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-zinc-600 ring-1 ring-zinc-200 hover:bg-zinc-50"
              aria-pressed={asTable}
            >
              {asTable ? <ChartColumn className="size-3.5" /> : <Table2 className="size-3.5" />}
              {asTable ? 'Chart' : 'Table'}
            </button>
          </div>
        }
      />

      {asTable ? (
        <div className="max-h-80 overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-surface">
              <tr className="border-b border-zinc-200 text-left text-xs text-zinc-500">
                <th className="py-2 font-medium">Month</th>
                <th className="py-2 text-right font-medium">Invoiced</th>
                <th className="py-2 text-right font-medium">Received</th>
                {withExpenses && <th className="py-2 text-right font-medium">Expenses</th>}
                {withExpenses && <th className="py-2 pl-2 text-right font-medium">Profit</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 tabular-nums">
              {[...series].reverse().map((p) => (
                <tr key={p.month}>
                  <td className="py-2 text-zinc-700">{formatDate(`${p.month}-01`).replace(/^1 /, '')}</td>
                  <td className="py-2 text-right text-zinc-900">{formatMoney(p.invoiced, currency)}</td>
                  <td className="py-2 text-right text-zinc-900">{formatMoney(p.received, currency)}</td>
                  {withExpenses && <td className="py-2 text-right text-zinc-900">{formatMoney(p.expenses, currency)}</td>}
                  {withExpenses && <td className="py-2 pl-2 text-right font-medium text-zinc-900">{formatMoney(p.profit, currency)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={series} margin={{ top: 16, right: 8, bottom: 0, left: 0 }} barGap={wide ? 2 : 1} barCategoryGap={wide ? '24%' : '14%'}>
              <CartesianGrid vertical={false} stroke={VIZ.grid} />
              <XAxis
                dataKey="label"
                tickLine={false}
                axisLine={{ stroke: VIZ.axis }}
                tick={{ fill: VIZ.muted, fontSize: 12 }}
                interval="preserveStartEnd"
                minTickGap={6}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                tick={{ fill: VIZ.muted, fontSize: 12 }}
                tickFormatter={(v: number) => axis(v)}
                width={76}
                allowDecimals={false}
              />
              <Tooltip
                cursor={{ fill: VIZ.ink, fillOpacity: 0.05 }}
                content={({ active, payload, label }) =>
                  active && payload?.length ? (
                    <div className="rounded-lg bg-surface px-3 py-2 text-xs shadow-lg ring-1 ring-zinc-200">
                      <p className="mb-1 font-semibold text-zinc-900">{String(label)}</p>
                      {payload.map((p) => {
                        const s = SERIES[p.dataKey as keyof typeof SERIES]
                        return (
                          <p key={s.label} className="flex items-center gap-2 text-zinc-600">
                            <span className="size-2 rounded-[2px]" style={{ background: s.color }} />
                            {s.label}
                            <span className="ml-auto pl-4 font-medium text-zinc-900 tabular-nums">{formatMoney(Number(p.value), currency)}</span>
                          </p>
                        )
                      })}
                      {withExpenses && (
                        <p className="mt-1 flex border-t border-zinc-100 pt-1 text-zinc-600">
                          Profit
                          <span className="ml-auto pl-4 font-medium text-zinc-900 tabular-nums">
                            {formatMoney((payload[0].payload as MonthPoint).profit, currency)}
                          </span>
                        </p>
                      )}
                      {goal ? <p className="mt-1 border-t border-zinc-100 pt-1 text-zinc-500">Goal {formatMoneyWhole(goal, currency)}</p> : null}
                    </div>
                  ) : null
                }
              />
              {goal ? (
                <ReferenceLine
                  y={goal}
                  stroke={VIZ.ink2}
                  strokeWidth={1}
                  ifOverflow="extendDomain"
                  label={{ value: `Goal ${formatMoneyWhole(goal, currency)}`, position: 'insideTopLeft', fill: VIZ.ink2, fontSize: 11 }}
                />
              ) : null}
              {keys.map((k) => (
                <Bar key={k} dataKey={k} name={SERIES[k].label} fill={SERIES[k].color} radius={[4, 4, 0, 0]} maxBarSize={24} animationDuration={500} />
              ))}
            </BarChart>
          </ResponsiveContainer>
          {empty && (
            <p className="absolute inset-0 flex items-center justify-center text-sm text-zinc-500">
              Nothing in this period yet.
            </p>
          )}
        </div>
      )}
      {!goal && (
        <p className="mt-3 text-xs text-zinc-500">
          Tip: set a monthly income goal in <Link to="/settings" className="font-medium text-indigo-600 hover:text-indigo-500">Settings</Link> to see it on this chart.
        </p>
      )}
      {!withExpenses && (
        <p className="mt-1 text-xs text-zinc-500">
          Add your <Link to="/expenses" className="font-medium text-indigo-600 hover:text-indigo-500">expenses</Link> to see your profit too.
        </p>
      )}
    </Card>
  )
}

// --- 2. Client breakdown ------------------------------------------------------

function ClientBreakdown({
  shares,
  currency,
  months,
}: {
  shares: ReturnType<typeof clientShares>
  currency: string
  months: number
}) {
  const top = shares.rows[0]
  const shown = shares.rows.slice(0, 7)
  const rest = shares.rows.slice(7)
  const restAmount = rest.reduce((s, r) => s + r.amount, 0)
  const maxAmount = top?.amount ?? 0

  return (
    <Card className="p-5">
      <CardHeader title="Where your income comes from" sub={`Money received per client, last ${months} months`} />
      {shares.rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-zinc-500">No payments received in this period yet. Record payments on your invoices to see this.</p>
      ) : (
        <>
          {shares.concentrated && (
            <div className="mb-4 flex gap-2.5 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" style={{ color: VIZ.status.warning }} aria-hidden="true" />
              <p>
                <strong>Dependency risk:</strong> {top.name} brings in {Math.round(top.share * 100)}% of your income.
                Losing them would hit hard, so consider adding another regular client.
              </p>
            </div>
          )}
          <ul className="space-y-3">
            {shown.map((r) => (
              <li key={r.key}>
                <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                  <span className="truncate text-zinc-800">{r.name}</span>
                  <span className="shrink-0 text-zinc-900 tabular-nums">
                    {formatMoneyWhole(r.amount, currency)} <span className="text-zinc-500">· {Math.round(r.share * 100)}%</span>
                  </span>
                </div>
                <div className="h-3 w-full" aria-hidden="true">
                  <div className="h-3 rounded-r" style={{ width: `${Math.max(2, (r.amount / maxAmount) * 100)}%`, background: VIZ.series1 }} />
                </div>
              </li>
            ))}
            {rest.length > 0 && (
              <li className="flex justify-between text-sm text-zinc-500">
                <span>Other ({rest.length} clients)</span>
                <span className="tabular-nums">{formatMoneyWhole(restAmount, currency)}</span>
              </li>
            )}
          </ul>
        </>
      )}
    </Card>
  )
}

/** Expenses by category, same shape as the client breakdown next to it. */
function SpendingBreakdown({
  spending,
  currency,
  months,
}: {
  spending: ReturnType<typeof expenseShares>
  currency: string
  months: number
}) {
  const maxAmount = spending.rows[0]?.amount ?? 0
  return (
    <Card className="p-5">
      <CardHeader
        title="Where your money goes"
        sub={`Expenses by category, last ${months} months`}
        right={<Link to="/expenses" className="text-xs font-medium text-indigo-600 hover:text-indigo-500">All expenses</Link>}
      />
      {spending.rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-zinc-500">No {currency} expenses in this period.</p>
      ) : (
        <ul className="space-y-3">
          {spending.rows.map((r) => (
            <li key={r.category}>
              <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                <span className="truncate text-zinc-800">{r.category}</span>
                <span className="shrink-0 text-zinc-900 tabular-nums">
                  {formatMoneyWhole(r.amount, currency)} <span className="text-zinc-500">· {Math.round(r.share * 100)}%</span>
                </span>
              </div>
              <div className="h-3 w-full" aria-hidden="true">
                <div className="h-3 rounded-r" style={{ width: `${Math.max(2, (r.amount / maxAmount) * 100)}%`, background: VIZ.series3 }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

// --- 3. Who pays late + aging -------------------------------------------------

const AGING_STYLE: Record<AgingKey, { color: string; icon: typeof CircleCheck; filter: string }> = {
  current: { color: VIZ.status.good, icon: CircleCheck, filter: 'unpaid' },
  d1_30: { color: VIZ.status.warning, icon: Clock, filter: 'overdue' },
  d31_60: { color: VIZ.status.serious, icon: CircleAlert, filter: 'overdue' },
  d61: { color: VIZ.status.critical, icon: OctagonAlert, filter: 'overdue' },
}

function PaymentBehaviourCard({
  behaviour,
  aging,
  currency,
}: {
  behaviour: ReturnType<typeof paymentBehaviour>
  aging: ReturnType<typeof agingBuckets>
  currency: string
}) {
  const scale = Math.max(7, ...behaviour.map((b) => Math.abs(b.avgDaysLate)))
  return (
    <Card className="p-5">
      <CardHeader title="Who pays late" sub="Average days paid after the due date (left of the line = early)" />
      {behaviour.length === 0 ? (
        <p className="py-6 text-center text-sm text-zinc-500">No paid invoices yet. Once clients pay, you'll see who pays on time.</p>
      ) : (
        <ul className="space-y-3">
          {behaviour.slice(0, 6).map((b) => {
            const late = b.avgDaysLate > 0
            const width = (Math.min(Math.abs(b.avgDaysLate), scale) / scale) * 50
            return (
              <li key={b.key}>
                <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                  <span className="truncate text-zinc-800">{b.name}</span>
                  <span className="shrink-0 text-zinc-600 tabular-nums">
                    {b.avgDaysLate === 0
                      ? 'on time'
                      : `${Math.abs(b.avgDaysLate)} ${Math.abs(b.avgDaysLate) === 1 ? 'day' : 'days'} ${late ? 'late' : 'early'}`}
                    <span className="text-zinc-400"> · {b.paidCount} paid</span>
                  </span>
                </div>
                <div className="relative h-3" aria-hidden="true">
                  <div className="absolute inset-y-[-2px] left-1/2 w-px" style={{ background: VIZ.axis }} />
                  {b.avgDaysLate !== 0 && (
                    <div
                      className={cx('absolute top-0 h-3', late ? 'rounded-r' : 'rounded-l')}
                      style={{
                        background: late ? VIZ.late : VIZ.early,
                        width: `${Math.max(width, 1.5)}%`,
                        left: late ? '50%' : `${50 - Math.max(width, 1.5)}%`,
                      }}
                    />
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      <div className="mt-4 flex items-center gap-3 text-xs text-zinc-500">
        <Swatch color={VIZ.early} label="Pays early" />
        <Swatch color={VIZ.late} label="Pays late" />
      </div>

      <h3 className="mt-6 mb-2 text-sm font-medium text-zinc-700">Unpaid invoices by age</h3>
      <div className="grid grid-cols-2 gap-2">
        {aging.map((b) => {
          const s = AGING_STYLE[b.key]
          const Icon = s.icon
          return (
            <Link
              key={b.key}
              to={`/invoices?status=${s.filter}`}
              className="rounded-lg p-3 ring-1 ring-zinc-200 transition hover:bg-zinc-50"
            >
              <p className="flex items-center gap-1.5 text-xs font-medium text-zinc-600">
                <Icon className="size-3.5 shrink-0" style={{ color: s.color }} aria-hidden="true" />
                {b.label}
              </p>
              <p className="mt-1 text-base font-semibold text-zinc-900">{formatMoneyWhole(b.amount, currency)}</p>
              <p className="text-xs text-zinc-500">{b.count} invoice{b.count === 1 ? '' : 's'}</p>
            </Link>
          )
        })}
      </div>
    </Card>
  )
}

// --- 4. Cash-flow forecast ------------------------------------------------------

function ForecastCard({
  forecast,
  currency,
  className,
}: {
  forecast: ReturnType<typeof cashForecast>
  currency: string
  className?: string
}) {
  return (
    <Card className={cx('p-5', className)}>
      <CardHeader
        title="Cash-flow forecast"
        sub="Money you can expect in the next 90 days, based on due dates and how late each client usually pays"
      />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {forecast.buckets.map((b) => (
          <div key={b.key} className="rounded-lg bg-zinc-50 p-3">
            <p className="flex items-center gap-1.5 text-xs font-medium text-zinc-600">
              {b.key === 'now' && b.count > 0 && (
                <OctagonAlert className="size-3.5" style={{ color: VIZ.status.critical }} aria-hidden="true" />
              )}
              {b.label}
            </p>
            <p className="mt-1 text-base font-semibold text-zinc-900">{formatMoneyWhole(b.amount, currency)}</p>
            <p className="text-xs text-zinc-500">{b.count} invoice{b.count === 1 ? '' : 's'}</p>
          </div>
        ))}
      </div>
      {forecast.items.length === 0 ? (
        <p className="mt-4 text-sm text-zinc-500">Nothing expected in the next 90 days. Time to send some invoices!</p>
      ) : (
        <table className="mt-4 w-full text-sm">
          <thead>
            <tr className="border-b border-zinc-200 text-left text-xs text-zinc-500">
              <th className="py-2 font-medium">Expected</th>
              <th className="py-2 font-medium">Invoice</th>
              <th className="hidden py-2 font-medium sm:table-cell">Client</th>
              <th className="py-2 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {forecast.items.map((it) => (
              <tr key={it.id}>
                <td className="py-2 whitespace-nowrap text-zinc-700">
                  {it.overdue ? <span className="font-medium text-red-700">Overdue</span> : formatDate(it.expectedDate)}
                  {!it.overdue && it.expectedDate !== it.dueDate && (
                    <span className="block text-[11px] text-zinc-400">due {formatDate(it.dueDate)}</span>
                  )}
                </td>
                <td className="py-2 text-zinc-900">
                  {it.projected ? it.label : <Link to={`/invoices/${it.id}`} className="hover:text-indigo-600">{it.label}</Link>}
                  <span className="block truncate text-[11px] text-zinc-500 sm:hidden">{it.client}</span>
                </td>
                <td className="hidden max-w-[12rem] truncate py-2 text-zinc-600 sm:table-cell">{it.client}</td>
                <td className="py-2 text-right font-medium whitespace-nowrap text-zinc-900 tabular-nums">{formatMoney(it.amount, currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  )
}

// --- 5. Rate helper -------------------------------------------------------------

function RateHelper({
  currency,
  defaultGoal,
  defaultHours,
  avgInvoice,
  className,
}: {
  currency: string
  defaultGoal: number | null
  defaultHours: number | null
  avgInvoice: number
  className?: string
}) {
  const [goal, setGoal] = useState(defaultGoal ? String(defaultGoal) : '')
  const [hours, setHours] = useState(defaultHours ? String(defaultHours) : '')
  const r = rateHelper(Number(goal) || 0, Number(hours) || 0, avgInvoice)

  return (
    <Card className={cx('p-5', className)}>
      <CardHeader title="Rate helper" sub="What to charge to hit your monthly goal" right={<Calculator className="size-5 text-zinc-400" />} />
      <div className="grid grid-cols-2 gap-3">
        <Field label={`Monthly goal (${currency})`}>
          {(id) => <input id={id} type="number" min={0} inputMode="decimal" value={goal} onChange={(e) => setGoal(e.target.value)} className={inputClass} placeholder="5000" />}
        </Field>
        <Field label="Billable hours / month">
          {(id) => <input id={id} type="number" min={0} inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} className={inputClass} placeholder="100" />}
        </Field>
      </div>
      <dl className="mt-5 space-y-3">
        <div className="rounded-lg bg-indigo-50 p-4">
          <dt className="text-xs font-medium text-indigo-700">Minimum hourly rate</dt>
          <dd className="mt-1 text-2xl font-semibold text-zinc-900">
            {r.hourly === null ? '—' : `${formatMoney(r.hourly, currency)}`}
            {r.hourly !== null && <span className="text-sm font-normal text-zinc-500"> / hour</span>}
          </dd>
        </div>
        <div className="rounded-lg bg-zinc-50 p-4">
          <dt className="text-xs font-medium text-zinc-600">Invoices needed per month</dt>
          <dd className="mt-1 text-sm text-zinc-700">
            {r.invoicesNeeded === null ? (
              avgInvoice > 0 ? 'Enter a goal to see this.' : 'Send a few invoices first. This uses your average invoice size.'
            ) : (
              <>
                <span className="text-2xl font-semibold text-zinc-900">{r.invoicesNeeded}</span> at your average invoice of{' '}
                {formatMoneyWhole(avgInvoice, currency)}
              </>
            )}
          </dd>
        </div>
      </dl>
      <p className="mt-4 flex items-center gap-1.5 text-xs text-zinc-500">
        <SettingsIcon className="size-3.5" />
        Save your goal and hours in <Link to="/settings" className="font-medium text-indigo-600 hover:text-indigo-500">Settings</Link>
        {defaultGoal ? '' : ' so they’re pre-filled'}.
      </p>
    </Card>
  )
}
