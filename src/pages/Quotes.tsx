import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ChevronRight, FilePlus2, ScrollText, Search } from 'lucide-react'
import { listQuotes } from '../lib/api'
import { formatDate, formatMoney } from '../lib/format'
import { quoteDateLabel, quoteStatus } from '../lib/quotes'
import { useAsync } from '../lib/useAsync'
import { useHiddenIds } from '../lib/useUndoableDelete'
import type { QuoteDisplayStatus, QuoteSummary } from '../lib/types'
import { Button, buttonClass, Card, cx, EmptyState, ErrorBox, inputClass, ListSkeleton, PageHeader, StatusBadge } from '../components/ui'

const TABS: { key: string; label: string; has: QuoteDisplayStatus[] | null }[] = [
  { key: 'all', label: 'All', has: null },
  { key: 'draft', label: 'Drafts', has: ['draft'] },
  { key: 'sent', label: 'Sent', has: ['sent', 'expired'] },
  { key: 'accepted', label: 'Accepted', has: ['accepted', 'invoiced'] },
  { key: 'declined', label: 'Declined', has: ['declined'] },
]

export default function Quotes() {
  const { data, error, loading, reload } = useAsync(listQuotes, [])
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const hidden = useHiddenIds()
  const tab = TABS.find((t) => t.key === params.get('status')) ?? TABS[0]

  const all = useMemo(() => (data ?? []).filter((q) => !hidden.has(q.id)), [data, hidden])
  const inTab = (q: QuoteSummary, t: (typeof TABS)[number]) => !t.has || t.has.includes(quoteStatus(q))
  const needle = query.trim().toLowerCase()
  const shown = all.filter(
    (q) => inTab(q, tab) && (!needle || [q.number, q.client_name, q.client_company].some((v) => v?.toLowerCase().includes(needle))),
  )

  if (loading && !data) return <ListSkeleton />
  if (error) return <ErrorBox message={error} onRetry={reload} />

  const setTab = (key: string) => setParams(key === 'all' ? {} : { status: key }, { replace: true })
  const newQuote = (
    <Link to="/quotes/new" className={buttonClass('primary')}>
      <FilePlus2 className="size-4" /> New quote
    </Link>
  )

  return (
    <>
      <PageHeader title="Quotes" description="Send a price, let your client accept it online, then invoice it in one click." actions={newQuote} />

      {all.length > 0 && (
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
            <div className="inline-flex gap-1 rounded-lg bg-zinc-100 p-1">
              {TABS.map((t) => (
                <button
                  key={t.key}
                  onClick={() => setTab(t.key)}
                  aria-pressed={tab === t}
                  className={cx(
                    'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors',
                    tab === t ? 'bg-surface text-zinc-900 shadow-sm dark:bg-zinc-300' : 'text-zinc-600 hover:text-zinc-900',
                  )}
                >
                  {t.label}
                  <span className="text-xs text-zinc-400 tabular-nums">{all.filter((q) => inTab(q, t)).length}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="relative lg:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search number or client…"
              className={cx(inputClass, 'pl-9')} aria-label="Search quotes" data-search />
          </div>
        </div>
      )}

      <Card className="overflow-hidden">
        {all.length === 0 ? (
          <EmptyState
            icon={<ScrollText className="size-5" />}
            title="No quotes yet"
            description="Quote a price before you start. Your client accepts it on their phone, and you turn it into an invoice."
            action={newQuote}
          />
        ) : shown.length === 0 ? (
          <EmptyState
            icon={<Search className="size-5" />}
            title={needle ? `No quotes match “${query.trim()}”` : 'No quotes here'}
            description={needle ? 'Search by quote number or client name.' : 'Choose another filter or show all.'}
            action={
              <Button variant="secondary" onClick={() => { setQuery(''); setTab('all') }}>
                Show all
              </Button>
            }
          />
        ) : (
          <QuoteRows quotes={shown} />
        )}
      </Card>
    </>
  )
}

/** Table on wide screens, stacked rows on phones. */
function QuoteRows({ quotes }: { quotes: QuoteSummary[] }) {
  return (
    <>
      <table className="hidden w-full text-sm md:table">
        <thead>
          <tr className="border-b border-zinc-200 text-left text-xs font-medium text-zinc-500">
            <th className="py-3 pr-4 pl-5 font-medium">Quote</th>
            <th className="py-3 pr-4 font-medium">Client</th>
            <th className="py-3 pr-4 font-medium">Date</th>
            <th className="py-3 pr-4 font-medium">Status</th>
            <th className="py-3 pr-5 text-right font-medium">Total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">
          {quotes.map((q) => (
            <tr key={q.id} className="relative hover:bg-zinc-50">
              <td className="py-3 pr-4 pl-5 font-medium whitespace-nowrap text-zinc-900">
                <Link to={`/quotes/${q.id}`} className="after:absolute after:inset-0">{q.number}</Link>
              </td>
              <td className="w-full max-w-0 py-3 pr-4">
                <p className="truncate text-zinc-900">{q.client_name}</p>
                {q.client_company && <p className="truncate text-xs text-zinc-500">{q.client_company}</p>}
              </td>
              <td className="py-3 pr-4 whitespace-nowrap text-zinc-600">{formatDate(q.issue_date)}</td>
              <td className="py-3 pr-4">
                <div className="flex flex-col items-start gap-0.5">
                  <StatusBadge status={quoteStatus(q)} />
                  <span className="text-xs whitespace-nowrap text-zinc-500">{quoteDateLabel(q)}</span>
                </div>
              </td>
              <td className="py-3 pr-5 text-right font-medium whitespace-nowrap text-zinc-900 tabular-nums">{formatMoney(q.total, q.currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="divide-y divide-zinc-100 md:hidden">
        {quotes.map((q) => (
          <li key={q.id}>
            <Link to={`/quotes/${q.id}`} className="flex items-center gap-3 px-4 py-3 active:bg-zinc-50">
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-3">
                  <p className="min-w-0 flex-1 truncate font-medium text-zinc-900">{q.client_name}</p>
                  <p className="shrink-0 font-medium whitespace-nowrap text-zinc-900 tabular-nums">{formatMoney(q.total, q.currency)}</p>
                </div>
                <div className="mt-1 flex min-w-0 items-center gap-2 text-xs text-zinc-500">
                  <StatusBadge status={quoteStatus(q)} />
                  <span className="truncate">{q.number} · {quoteDateLabel(q)}</span>
                </div>
              </div>
              <ChevronRight className="size-4 shrink-0 text-zinc-300" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}
