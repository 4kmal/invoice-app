import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ArrowDown, ArrowUp, ChevronRight, Repeat } from 'lucide-react'
import { balanceDue, displayStatus, dueLabel, formatDate, formatMoney } from '../lib/format'
import type { InvoiceSummary } from '../lib/types'
import { Menu, StatusBadge, cx, type MenuItem } from './ui'

export type SortKey = 'number' | 'client' | 'issued' | 'due' | 'amount'
export interface SortState {
  key: SortKey
  dir: 'asc' | 'desc'
}
export const DEFAULT_SORT: SortState = { key: 'issued', dir: 'desc' }

export function parseSort(s: string | null): SortState {
  const [key, dir] = (s ?? '').split('_')
  const keys: SortKey[] = ['number', 'client', 'issued', 'due', 'amount']
  return keys.includes(key as SortKey) && (dir === 'asc' || dir === 'desc') ? { key: key as SortKey, dir } : DEFAULT_SORT
}

export const SORT_LABELS: Record<SortKey, string> = {
  number: 'Invoice no.',
  client: 'Client',
  issued: 'Issue date',
  due: 'Due date',
  amount: 'Amount',
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** Sorted copy. Missing due dates (on receipt) count as the issue date. */
export function sortInvoices(rows: InvoiceSummary[], { key, dir }: SortState): InvoiceSummary[] {
  const cmp = (a: InvoiceSummary, b: InvoiceSummary): number => {
    switch (key) {
      case 'number':
        return collator.compare(a.number, b.number)
      case 'client':
        return collator.compare(a.client_name ?? '', b.client_name ?? '')
      case 'due':
        return (a.due_date ?? a.issue_date).localeCompare(b.due_date ?? b.issue_date)
      case 'amount':
        return Number(a.total) - Number(b.total)
      default:
        return a.issue_date.localeCompare(b.issue_date) || a.created_at.localeCompare(b.created_at)
    }
  }
  const sign = dir === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => sign * cmp(a, b) || b.created_at.localeCompare(a.created_at))
}

interface RowsProps {
  invoices: InvoiceSummary[]
  /** Dashboard cards: table only on xl screens, without the Issued column until 2xl. */
  compact?: boolean
  /** Narrow panels: always the stacked list, never the table. */
  listOnly?: boolean
  /** List rows only: small buttons shown under the row (outside its link), e.g. Remind / Paid. */
  rowActions?: (inv: InvoiceSummary) => ReactNode
  sort?: SortState
  onSort?: (s: SortState) => void
  /** Selection: pass both to show checkboxes. */
  selected?: ReadonlySet<string>
  onSelect?: (ids: string[], on: boolean) => void
  /** Phones show checkboxes only in select mode. */
  selectMode?: boolean
  actions?: (inv: InvoiceSummary) => MenuItem[]
}

/** Responsive invoice list: table on wide screens, stacked rows on phones. */
export function InvoiceRows({ invoices, compact, listOnly, rowActions, sort, onSort, selected, onSelect, selectMode, actions }: RowsProps) {
  // Compact tables drop the Issued column until there is room for it (Status already shows the due date).
  const issuedCol = compact ? 'hidden 2xl:table-cell' : undefined
  const selectable = !!selected && !!onSelect
  const allOn = selectable && invoices.length > 0 && invoices.every((i) => selected.has(i.id))
  const someOn = selectable && invoices.some((i) => selected.has(i.id))

  const header = (key: SortKey, label: string, className?: string) => {
    if (!sort || !onSort) return <th className={cx('py-3 font-medium', className)}>{label}</th>
    const active = sort.key === key
    const nextDir = active ? (sort.dir === 'asc' ? 'desc' : 'asc') : key === 'client' || key === 'number' ? 'asc' : 'desc'
    return (
      <th className={cx('py-3 font-medium', className)} aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
        <button
          type="button"
          onClick={() => onSort({ key, dir: nextDir })}
          className={cx('inline-flex items-center gap-1 hover:text-zinc-900', active && 'text-zinc-900')}
        >
          {label}
          {active && (sort.dir === 'asc' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
        </button>
      </th>
    )
  }

  const amount = (inv: InvoiceSummary) => {
    const owed = balanceDue(inv)
    const partial = inv.status !== 'paid' && Number(inv.amount_paid) > 0
    return (
      <>
        {formatMoney(inv.total, inv.currency)}
        {partial && <span className="block text-xs font-normal text-zinc-500">{formatMoney(owed, inv.currency)} owed</span>}
      </>
    )
  }

  // "Client says paid" matters more than how late it is.
  const note = (inv: InvoiceSummary) =>
    inv.payment_claimed_at ? <span className="font-medium text-sky-700">Client says paid</span> : dueLabel(inv)

  return (
    <>
      <table className={cx('hidden w-full text-sm', !listOnly && (compact ? 'xl:table' : 'md:table'))}>
        <thead>
          <tr className="border-b border-zinc-200 text-left text-xs font-medium text-zinc-500">
            {selectable && (
              <th className="w-10 py-3 pl-5">
                <input
                  type="checkbox"
                  aria-label="Select all shown"
                  checked={allOn}
                  ref={(el) => {
                    if (el) el.indeterminate = someOn && !allOn
                  }}
                  onChange={(e) => onSelect(invoices.map((i) => i.id), e.target.checked)}
                  className="size-4 rounded border-zinc-300 text-indigo-600"
                />
              </th>
            )}
            {header('number', 'Invoice', cx('pr-4', selectable ? 'pl-2' : 'pl-5'))}
            {header('client', 'Client', 'pr-4')}
            {header('issued', 'Issued', cx('pr-4', issuedCol))}
            {header('due', 'Status', 'pr-4')}
            {header('amount', 'Amount', cx('text-right', actions ? 'pr-2' : 'pr-5'))}
            {actions && <th className="w-12 pr-3" />}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">
          {invoices.map((inv) => {
            const on = selectable && selected.has(inv.id)
            return (
              <tr key={inv.id} className={cx('group relative hover:bg-zinc-50', on && 'bg-indigo-50/40')}>
                {selectable && (
                  <td className="relative z-10 py-3 pl-5">
                    <input
                      type="checkbox"
                      aria-label={`Select ${inv.number}`}
                      checked={on}
                      onChange={(e) => onSelect([inv.id], e.target.checked)}
                      className="size-4 rounded border-zinc-300 text-indigo-600"
                    />
                  </td>
                )}
                <td className={cx('py-3 pr-4 font-medium whitespace-nowrap text-zinc-900', selectable ? 'pl-2' : 'pl-5')}>
                  <Link to={`/invoices/${inv.id}`} className="inline-flex items-center gap-1.5 after:absolute after:inset-0">
                    {inv.number}
                    {inv.recurring_id && <Repeat className="size-3.5 text-zinc-400" aria-label="Created by a recurring schedule" />}
                  </Link>
                </td>
                {/* w-full + max-w-0: the client column takes the space left over and truncates, so other columns never clip. */}
                <td className="w-full max-w-0 py-3 pr-4">
                  <p className="truncate text-zinc-900">{inv.client_name || '—'}</p>
                  {inv.client_company && <p className="truncate text-xs text-zinc-500">{inv.client_company}</p>}
                </td>
                <td className={cx('py-3 pr-4 whitespace-nowrap text-zinc-600', issuedCol)}>{formatDate(inv.issue_date)}</td>
                <td className="py-3 pr-4">
                  <div className="flex flex-col items-start gap-0.5">
                    <StatusBadge status={displayStatus(inv)} />
                    <span className="text-xs whitespace-nowrap text-zinc-500">{note(inv)}</span>
                  </div>
                </td>
                <td className={cx('py-3 text-right font-medium whitespace-nowrap text-zinc-900 tabular-nums', actions ? 'pr-2' : 'pr-5')}>
                  {amount(inv)}
                </td>
                {actions && (
                  <td className="relative z-10 py-3 pr-3">
                    <Menu items={actions(inv)} label={`Actions for ${inv.number}`} />
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>

      <ul className={cx('divide-y divide-zinc-100', !listOnly && (compact ? 'xl:hidden' : 'md:hidden'))}>
        {invoices.map((inv) => {
          const on = selectable && selected.has(inv.id)
          return (
            <li key={inv.id} className={cx('flex flex-wrap items-center', on && 'bg-indigo-50/40')}>
              {selectable && selectMode && (
                <label className="flex self-stretch items-center pl-4">
                  <input
                    type="checkbox"
                    aria-label={`Select ${inv.number}`}
                    checked={on}
                    onChange={(e) => onSelect([inv.id], e.target.checked)}
                    className="size-5 rounded border-zinc-300 text-indigo-600"
                  />
                </label>
              )}
              <Link
                to={`/invoices/${inv.id}`}
                onClick={(e) => {
                  // In select mode a tap selects instead of opening.
                  if (selectable && selectMode) {
                    e.preventDefault()
                    onSelect([inv.id], !on)
                  }
                }}
                className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 active:bg-zinc-50"
              >
                {/* Line 1: who and how much (the name gets the full width); line 2: status, number, due. */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-3">
                    <p className="min-w-0 flex-1 truncate font-medium text-zinc-900">{inv.client_name || 'No client'}</p>
                    <p className="shrink-0 text-right font-medium whitespace-nowrap text-zinc-900 tabular-nums">{amount(inv)}</p>
                  </div>
                  <div className="mt-1 flex min-w-0 items-center gap-2 text-xs text-zinc-500">
                    <StatusBadge status={displayStatus(inv)} />
                    <span className="flex min-w-0 items-center gap-1 truncate">
                      {inv.number}
                      {inv.recurring_id && <Repeat className="size-3 shrink-0" aria-label="Recurring" />}· {note(inv)}
                    </span>
                  </div>
                </div>
                {!actions && !rowActions && <ChevronRight className="size-4 shrink-0 text-zinc-300" />}
              </Link>
              {actions && !selectMode && <Menu items={actions(inv)} label={`Actions for ${inv.number}`} className="pr-2" />}
              {rowActions && <div className="-mt-1 flex w-full flex-wrap gap-2 px-4 pb-3">{rowActions(inv)}</div>}
            </li>
          )
        })}
      </ul>
    </>
  )
}
