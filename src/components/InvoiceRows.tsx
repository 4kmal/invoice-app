import { Link } from 'react-router'
import { ChevronRight, Repeat } from 'lucide-react'
import { displayStatus, dueLabel, formatDate, formatMoney } from '../lib/format'
import type { InvoiceSummary } from '../lib/types'
import { StatusBadge, cx } from './ui'

/** Responsive invoice list: table on wide screens, stacked rows on phones. */
export function InvoiceRows({ invoices, compact }: { invoices: InvoiceSummary[]; compact?: boolean }) {
  return (
    <>
      <table className={cx('hidden w-full text-sm', compact ? 'xl:table' : 'md:table')}>
        <thead>
          <tr className="border-b border-zinc-200 text-left text-xs font-medium text-zinc-500">
            <th className="py-3 pr-4 pl-5 font-medium">Invoice</th>
            <th className="py-3 pr-4 font-medium">Client</th>
            <th className="py-3 pr-4 font-medium">Issued</th>
            <th className="py-3 pr-4 font-medium">Status</th>
            <th className="py-3 pr-5 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">
          {invoices.map((inv) => (
            <tr key={inv.id} className="group relative hover:bg-zinc-50">
              <td className="py-3 pr-4 pl-5 font-medium text-zinc-900">
                <Link to={`/invoices/${inv.id}`} className="inline-flex items-center gap-1.5 after:absolute after:inset-0">
                  {inv.number}
                  {inv.recurring_id && <Repeat className="size-3.5 text-zinc-400" aria-label="Created by a recurring schedule" />}
                </Link>
              </td>
              <td className="max-w-[16rem] py-3 pr-4">
                <p className="truncate text-zinc-900">{inv.client_name || '—'}</p>
                {inv.client_company && <p className="truncate text-xs text-zinc-500">{inv.client_company}</p>}
              </td>
              <td className="py-3 pr-4 whitespace-nowrap text-zinc-600">{formatDate(inv.issue_date)}</td>
              <td className="py-3 pr-4">
                <div className="flex flex-col items-start gap-0.5">
                  <StatusBadge status={displayStatus(inv)} />
                  <span className="text-xs whitespace-nowrap text-zinc-500">{dueLabel(inv)}</span>
                </div>
              </td>
              <td className="py-3 pr-5 text-right font-medium whitespace-nowrap text-zinc-900 tabular-nums">
                {formatMoney(inv.total, inv.currency)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul className={cx('divide-y divide-zinc-100', compact ? 'xl:hidden' : 'md:hidden')}>
        {invoices.map((inv) => (
          <li key={inv.id}>
            <Link to={`/invoices/${inv.id}`} className="flex items-center gap-3 px-4 py-3 active:bg-zinc-50">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="truncate font-medium text-zinc-900">{inv.client_name || 'No client'}</p>
                  <StatusBadge status={displayStatus(inv)} />
                </div>
                <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-zinc-500">
                  {inv.number}
                  {inv.recurring_id && <Repeat className="size-3 shrink-0" aria-label="Recurring" />}· {dueLabel(inv)}
                </p>
              </div>
              <p className="font-medium whitespace-nowrap text-zinc-900 tabular-nums">
                {formatMoney(inv.total, inv.currency)}
              </p>
              <ChevronRight className="size-4 shrink-0 text-zinc-300" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}
