import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Download, FilePlus2, FileText, Repeat, Search, X } from 'lucide-react'
import { listInvoices, listInvoicesForExport } from '../lib/api'
import { downloadCsv } from '../lib/csv'
import { displayStatus, todayISO } from '../lib/format'
import { errorMessage } from '../lib/supabase'
import { computeTotals } from '../lib/totals'
import { useAsync } from '../lib/useAsync'
import type { DisplayStatus } from '../lib/types'
import { useToast } from '../context/ToastProvider'
import { InvoiceRows } from '../components/InvoiceRows'
import { Button, buttonClass, Card, cx, EmptyState, ErrorBox, inputClass, PageHeader, PageLoader } from '../components/ui'

const TABS: { key: DisplayStatus | 'all'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'draft', label: 'Drafts' },
  { key: 'unpaid', label: 'Unpaid' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'paid', label: 'Paid' },
]

export default function Invoices() {
  const { data, error, loading, reload } = useAsync(listInvoices, [])
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const [exporting, setExporting] = useState(false)
  const toast = useToast()
  const tab =(params.get('status') as DisplayStatus | null) ?? 'all'
  const clientId = params.get('client')

  const all = data ?? []
  const clientName = clientId ? all.find((i) => i.client_id === clientId)?.client_name : null

  const scoped = useMemo(() => (clientId ? all.filter((i) => i.client_id === clientId) : all), [all, clientId])

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: scoped.length, draft: 0, unpaid: 0, overdue: 0, paid: 0 }
    for (const inv of scoped) {
      const st = displayStatus(inv)
      c[st]++
      if (st === 'overdue') c.unpaid++
    }
    return c
  }, [scoped])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return scoped.filter((inv) => {
      const st = displayStatus(inv)
      if (tab !== 'all' && !(st === tab || (tab === 'unpaid' && st === 'overdue'))) return false
      if (!q) return true
      return [inv.number, inv.client_name, inv.client_company].some((v) => v?.toLowerCase().includes(q))
    })
  }, [scoped, tab, query])

  async function exportCsv() {
    setExporting(true)
    try {
      const shown = new Set(filtered.map((i) => i.id))
      const rows = (await listInvoicesForExport()).filter((r) => shown.has(r.id))
      const header = [
        'Invoice no.', 'Status', 'Client', 'Company', 'Client email', 'Issue date', 'Due date', 'Paid date',
        'Currency', 'Subtotal', 'Discount', 'Tax', 'Total', 'Payment method', 'Payment reference',
      ]
      const body = rows.map((r) => {
        // Discount and tax amounts aren't stored; derive them from the subtotal exactly like the invoice does.
        const t = computeTotals([{ quantity: 1, unit_price: Number(r.subtotal) }], r.discount_type, Number(r.discount_value), Number(r.tax_rate))
        const status = displayStatus(r)
        return [
          r.number, status[0].toUpperCase() + status.slice(1), r.client_name, r.client_company, r.client_email,
          r.issue_date, r.due_date, r.paid_at, r.currency,
          Number(r.subtotal), t.discount, t.tax, Number(r.total), r.payment_method, r.payment_reference,
        ]
      })
      downloadCsv(`invoices-${todayISO()}${tab !== 'all' ? `-${tab}` : ''}.csv`, [header, ...body])
      toast.success(`Exported ${rows.length} invoice${rows.length === 1 ? '' : 's'}.`)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setExporting(false)
    }
  }

  function setParam(key: string, value: string | null) {
    const next = new URLSearchParams(params)
    if (value === null) next.delete(key)
    else next.set(key, value)
    setParams(next, { replace: true })
  }

  if (loading && !data) return <PageLoader />
  if (error) return <ErrorBox message={error} onRetry={reload} />

  return (
    <>
      <PageHeader
        title="Invoices"
        description="Every invoice and receipt you've created."
        actions={
          <>
            <Link to="/recurring" className={buttonClass('secondary')} title="Invoices that create themselves every month">
              <Repeat className="size-4" /> Recurring
            </Link>
            <Button
              variant="secondary"
              loading={exporting}
              disabled={filtered.length === 0}
              onClick={exportCsv}
              title="Download the invoices currently shown as a spreadsheet"
            >
              <Download className="size-4" /> Export CSV
            </Button>
            <Link to={clientId ? `/invoices/new?client=${clientId}` : '/invoices/new'} className={buttonClass('primary')}>
              <FilePlus2 className="size-4" /> New invoice
            </Link>
          </>
        }
      />

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <div className="inline-flex gap-1 rounded-lg bg-zinc-100 p-1">
            {TABS.map((t) => (
              <button
                key={t.key}
                onClick={() => setParam('status', t.key === 'all' ? null : t.key)}
                className={cx(
                  'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors',
                  tab === t.key ? 'bg-surface text-zinc-900 shadow-sm dark:bg-zinc-300' : 'text-zinc-600 hover:text-zinc-900',
                )}
              >
                {t.label}
                <span className="text-xs text-zinc-400 tabular-nums">{counts[t.key]}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="relative lg:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search number or client…"
            className={cx(inputClass, 'pl-9')}
            aria-label="Search invoices"
          />
        </div>
      </div>

      {clientId && (
        <div className="mb-4">
          <span className="inline-flex items-center gap-2 rounded-full bg-indigo-50 py-1 pr-1 pl-3 text-sm text-indigo-700">
            Client: {clientName ?? 'selected client'}
            <button
              onClick={() => setParam('client', null)}
              className="rounded-full p-0.5 hover:bg-indigo-100"
              aria-label="Clear client filter"
            >
              <X className="size-3.5" />
            </button>
          </span>
        </div>
      )}

      <Card className="overflow-hidden">
        {filtered.length === 0 ? (
          all.length === 0 ? (
            <EmptyState
              icon={<FileText className="size-5" />}
              title="No invoices yet"
              description="Create an invoice, send it as a PDF, then mark it paid to issue a receipt."
              action={
                <Link to="/invoices/new" className={buttonClass('primary')}>
                  <FilePlus2 className="size-4" /> Create invoice
                </Link>
              }
            />
          ) : (
            <p className="px-5 py-12 text-center text-sm text-zinc-500">No invoices match these filters.</p>
          )
        ) : (
          <InvoiceRows invoices={filtered} />
        )}
      </Card>
    </>
  )
}
