import { useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import {
  CheckCircle2, CheckSquare, Copy, Download, FilePlus2, FileText, Link2, Pencil, Repeat, Search, Send, Trash2, X,
} from 'lucide-react'
import {
  addPayments, deleteInvoice, deleteInvoices, duplicateInvoice, getInvoice, listInvoices, listInvoicesForExport,
  markInvoicesSent, shareUrl,
} from '../lib/api'
import { downloadCsv } from '../lib/csv'
import { balanceDue, displayStatus, todayISO } from '../lib/format'
import { errorMessage } from '../lib/supabase'
import { computeTotals } from '../lib/totals'
import { useAsync } from '../lib/useAsync'
import { useHiddenIds, useUndoableDelete } from '../lib/useUndoableDelete'
import type { DisplayStatus, InvoiceSummary } from '../lib/types'
import { useToast } from '../context/ToastProvider'
import { InvoiceRows, parseSort, sortInvoices, SORT_LABELS, DEFAULT_SORT, type SortKey, type SortState } from '../components/InvoiceRows'
import { PaymentModal } from '../components/PaymentModal'
import { Button, buttonClass, Card, cx, EmptyState, ErrorBox, inputClass, ListSkeleton, PageHeader, type MenuItem } from '../components/ui'

const TABS: { key: DisplayStatus | 'all'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'draft', label: 'Drafts' },
  { key: 'unpaid', label: 'Unpaid' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'paid', label: 'Paid' },
]

/** Unpaid tab also lists overdue and part-paid invoices. */
const inTab = (st: DisplayStatus, tab: string) =>
  tab === 'all' || st === tab || (tab === 'unpaid' && (st === 'overdue' || st === 'partial'))

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export default function Invoices() {
  const { data, error, loading, reload } = useAsync(listInvoices, [])
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [selectMode, setSelectMode] = useState(false)
  const [paying, setPaying] = useState<InvoiceSummary | null>(null)
  const toast = useToast()
  const navigate = useNavigate()
  const hidden = useHiddenIds()
  const undoableDelete = useUndoableDelete()
  const tab = params.get('status') ?? 'all'
  const clientId = params.get('client')
  const sort = parseSort(params.get('sort'))

  const all = useMemo(() => (data ?? []).filter((i) => !hidden.has(i.id)), [data, hidden])
  const clientName = clientId ? all.find((i) => i.client_id === clientId)?.client_name : null

  const scoped = useMemo(() => (clientId ? all.filter((i) => i.client_id === clientId) : all), [all, clientId])

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: scoped.length, draft: 0, unpaid: 0, overdue: 0, paid: 0 }
    for (const inv of scoped) {
      const st = displayStatus(inv)
      for (const t of TABS) if (t.key !== 'all' && inTab(st, t.key)) c[t.key]++
    }
    return c
  }, [scoped])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const rows = scoped.filter((inv) => {
      if (!inTab(displayStatus(inv), tab)) return false
      if (!q) return true
      return [inv.number, inv.client_name, inv.client_company].some((v) => v?.toLowerCase().includes(q))
    })
    return sortInvoices(rows, sort)
  }, [scoped, tab, query, sort])

  // Only count selections that are still on screen.
  const chosen = filtered.filter((i) => selected.has(i.id))

  function select(ids: string[], on: boolean) {
    setSelected((cur) => {
      const next = new Set(cur)
      for (const id of ids) {
        if (on) next.add(id)
        else next.delete(id)
      }
      return next
    })
  }
  const clearSelection = () => {
    setSelected(new Set())
    setSelectMode(false)
  }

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

  function exportCsv(rowsToExport: InvoiceSummary[]) {
    return run('export', async () => {
      const shown = new Set(rowsToExport.map((i) => i.id))
      const rows = (await listInvoicesForExport()).filter((r) => shown.has(r.id))
      const header = [
        'Invoice no.', 'Status', 'Client', 'Company', 'Client email', 'Issue date', 'Due date', 'Paid date',
        'Currency', 'Subtotal', 'Discount', 'Tax', 'Total', 'Amount paid', 'Balance due', 'Payment method', 'Payment reference',
      ]
      const body = rows.map((r) => {
        // Discount and tax amounts aren't stored; derive them from the subtotal exactly like the invoice does.
        const t = computeTotals([{ quantity: 1, unit_price: Number(r.subtotal) }], r.discount_type, Number(r.discount_value), Number(r.tax_rate))
        const status = displayStatus(r)
        return [
          r.number, status[0].toUpperCase() + status.slice(1), r.client_name, r.client_company, r.client_email,
          r.issue_date, r.due_date, r.paid_at, r.currency,
          Number(r.subtotal), t.discount, t.tax, Number(r.total), Number(r.amount_paid) || 0, balanceDue(r),
          r.payment_method, r.payment_reference,
        ]
      })
      downloadCsv(`invoices-${todayISO()}${tab !== 'all' ? `-${tab}` : ''}.csv`, [header, ...body])
      toast.success(`Exported ${plural(rows.length, 'invoice')}.`)
    })
  }

  function setParam(key: string, value: string | null) {
    const next = new URLSearchParams(params)
    if (value === null) next.delete(key)
    else next.set(key, value)
    setParams(next, { replace: true })
  }
  const setSort = (s: SortState) =>
    setParam('sort', s.key === DEFAULT_SORT.key && s.dir === DEFAULT_SORT.dir ? null : `${s.key}_${s.dir}`)

  // ---- Bulk actions --------------------------------------------------------

  const drafts = chosen.filter((i) => i.status === 'draft')
  const payable = chosen.filter((i) => i.status !== 'paid' && balanceDue(i) > 0)

  const bulkSent = () =>
    run('bulk-sent', async () => {
      await markInvoicesSent(drafts.map((i) => i.id))
      toast.success(`${plural(drafts.length, 'invoice')} marked as sent.`)
      clearSelection()
      reload()
    })

  const bulkPaid = () =>
    run('bulk-paid', async () => {
      const draftIds = payable.filter((i) => i.status === 'draft').map((i) => i.id)
      await markInvoicesSent(draftIds)
      await addPayments(
        payable.map((i) => ({ invoice_id: i.id, amount: balanceDue(i), paid_on: todayISO(), method: null, reference: null })),
      )
      toast.success(`${plural(payable.length, 'invoice')} marked as paid (today).`)
      clearSelection()
      reload()
    })

  const bulkDelete = () => {
    const ids = chosen.map((i) => i.id)
    undoableDelete({ ids, message: `${plural(ids.length, 'invoice')} deleted.`, run: () => deleteInvoices(ids) })
    clearSelection()
  }

  // ---- Row actions -----------------------------------------------------------

  const rowActions = (inv: InvoiceSummary): MenuItem[] => [
    { label: 'Edit', icon: <Pencil className="size-4" />, onClick: () => navigate(`/invoices/${inv.id}/edit`) },
    {
      label: 'Duplicate',
      icon: <Copy className="size-4" />,
      onClick: () =>
        run('dup', async () => {
          const newId = await duplicateInvoice(await getInvoice(inv.id))
          toast.success(`${inv.number} copied as a new draft.`)
          navigate(`/invoices/${newId}/edit`)
        }),
    },
    {
      label: 'Record payment',
      icon: <CheckCircle2 className="size-4" />,
      hidden: inv.status === 'paid',
      onClick: () => setPaying(inv),
    },
    {
      label: 'Copy share link',
      icon: <Link2 className="size-4" />,
      hidden: inv.status === 'draft',
      onClick: async () => {
        try {
          await navigator.clipboard.writeText(shareUrl(inv.share_token))
          toast.success('Share link copied.')
        } catch {
          toast.error('Copy failed. Open the invoice and use Share instead.')
        }
      },
    },
    {
      label: 'Delete',
      icon: <Trash2 className="size-4" />,
      danger: true,
      onClick: () => undoableDelete({ ids: [inv.id], message: `${inv.number} deleted.`, run: () => deleteInvoice(inv.id) }),
    },
  ]

  if (loading && !data) return <ListSkeleton />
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
              loading={busy === 'export'}
              disabled={filtered.length === 0}
              onClick={() => exportCsv(filtered)}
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
        <div className="flex gap-2">
          <div className="relative flex-1 lg:w-72 lg:flex-none">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search number or client…"
              className={cx(inputClass, 'pl-9')}
              aria-label="Search invoices"
              data-search
            />
          </div>
          {/* Phones: sort menu + select mode (the table has sortable headers and checkboxes) */}
          <select
            aria-label="Sort by"
            value={`${sort.key}_${sort.dir}`}
            onChange={(e) => setSort(parseSort(e.target.value))}
            className={cx(inputClass, 'w-auto md:hidden')}
          >
            {(Object.keys(SORT_LABELS) as SortKey[]).flatMap((k) =>
              (['desc', 'asc'] as const).map((d) => (
                <option key={`${k}_${d}`} value={`${k}_${d}`}>
                  {SORT_LABELS[k]} {k === 'client' || k === 'number' ? (d === 'asc' ? 'A–Z' : 'Z–A') : d === 'desc' ? '↓' : '↑'}
                </option>
              )),
            )}
          </select>
          <Button
            variant="secondary"
            className="md:hidden"
            aria-pressed={selectMode}
            onClick={() => (selectMode ? clearSelection() : setSelectMode(true))}
          >
            <CheckSquare className="size-4" /> {selectMode ? 'Done' : 'Select'}
          </Button>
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

      <Card>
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
            <FilteredEmpty
              query={query.trim()}
              tab={tab}
              clientId={clientId}
              clientName={clientName ?? null}
              onClearSearch={() => setQuery('')}
              onShowAll={() => {
                setQuery('')
                const next = new URLSearchParams(params)
                next.delete('status')
                next.delete('client')
                setParams(next, { replace: true })
              }}
            />
          )
        ) : (
          <InvoiceRows
            invoices={filtered}
            sort={sort}
            onSort={setSort}
            selected={selected}
            onSelect={select}
            selectMode={selectMode}
            actions={rowActions}
          />
        )}
      </Card>

      {chosen.length > 0 && (
        <div className="sticky bottom-20 z-20 mt-4 lg:bottom-6">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2 rounded-xl bg-[#18181b] px-4 py-2.5 text-sm text-white shadow-lg dark:bg-[#3a3a42] dark:ring-1 dark:ring-white/10">
            <span className="mr-auto font-medium">{chosen.length} selected</span>
            {drafts.length > 0 && (
              <BarButton onClick={bulkSent} busy={busy === 'bulk-sent'}>
                <Send className="size-4" /> Mark sent
              </BarButton>
            )}
            {payable.length > 0 && (
              <BarButton onClick={bulkPaid} busy={busy === 'bulk-paid'} title="Records the balance of each as paid today">
                <CheckCircle2 className="size-4" /> Mark paid
              </BarButton>
            )}
            <BarButton onClick={() => exportCsv(chosen)} busy={busy === 'export'}>
              <Download className="size-4" /> CSV
            </BarButton>
            <BarButton onClick={bulkDelete} danger>
              <Trash2 className="size-4" /> Delete
            </BarButton>
            <button onClick={clearSelection} className="rounded-md p-1.5 text-white/60 hover:bg-white/10 hover:text-white" aria-label="Clear selection">
              <X className="size-4" />
            </button>
          </div>
        </div>
      )}

      <PaymentModal
        invoice={paying}
        onClose={() => setPaying(null)}
        onSaved={() => {
          setPaying(null)
          reload()
        }}
      />
    </>
  )
}

/** Empty list while invoices exist: says whether the search, the status tab or the client filter hid them. */
function FilteredEmpty({
  query, tab, clientId, clientName, onClearSearch, onShowAll,
}: {
  query: string
  tab: string
  clientId: string | null
  clientName: string | null
  onClearSearch: () => void
  onShowAll: () => void
}) {
  const tabDef = tab === 'all' ? null : TABS.find((t) => t.key === tab) ?? null
  const tabLabel = tabDef?.label ?? null // "Drafts"
  const tabWord = tabDef?.key ?? null // "draft", as in "No draft invoices"
  const forClient = clientId ? ` for ${clientName ?? 'this client'}` : ''
  const narrowed = tab !== 'all' || !!clientId
  const showAll = (
    <Button variant="secondary" onClick={onShowAll}>
      Show all
    </Button>
  )

  if (query) {
    return (
      <EmptyState
        icon={<Search className="size-5" />}
        title={`No invoices match “${query}”`}
        description={
          narrowed
            ? `Nothing${tabLabel ? ` in ${tabLabel}` : ''}${forClient} matches. Try another search or show all invoices.`
            : 'Check the spelling, or search by invoice number or client name.'
        }
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="secondary" onClick={onClearSearch}>
              <X className="size-4" /> Clear search
            </Button>
            {narrowed && showAll}
          </div>
        }
      />
    )
  }

  if (tab === 'all' && clientId) {
    return (
      <EmptyState
        icon={<FileText className="size-5" />}
        title={`No invoices${forClient}`}
        description="Create one for this client, or show all invoices."
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Link to={`/invoices/new?client=${clientId}`} className={buttonClass('primary')}>
              <FilePlus2 className="size-4" /> Create invoice
            </Link>
            {showAll}
          </div>
        }
      />
    )
  }

  return (
    <EmptyState
      icon={<FileText className="size-5" />}
      title={`No ${tabWord ? `${tabWord} ` : ''}invoices${forClient}`}
      description="Choose another filter or show all."
      action={showAll}
    />
  )
}

function BarButton({
  children, onClick, busy, danger, title,
}: { children: ReactNode; onClick: () => void; busy?: boolean; danger?: boolean; title?: string }) {
  return (
    <button
      onClick={onClick}
      disabled={busy}
      title={title}
      className={cx(
        'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium disabled:opacity-60',
        danger ? 'text-red-300 hover:bg-red-500/20' : 'hover:bg-white/10',
      )}
    >
      {children}
    </button>
  )
}
