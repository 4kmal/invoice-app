import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { formatDate, formatMoney } from '../lib/format'
import { computeTotals, lineAmount, splitDescription } from '../lib/totals'
import { detectBank, POWERED_BY, type BankKey } from '../lib/branding'
import exepertLogo from '../assets/exepert-logo.jpg'
import cimbLogo from '../assets/banks/cimb.png'

const BANK_LOGOS: Record<BankKey, string> = { cimb: cimbLogo }
import type { BusinessProfile, DocData, DocMode } from '../lib/types'

/** A4 width in CSS pixels at 96 dpi. */
export const PAPER_WIDTH = 794

/**
 * Scales the fixed-width A4 document down to fit narrow screens, like a page
 * thumbnail. When printing, the scaling is removed (see index.css).
 */
export function PaperPreview({ children }: { children: ReactNode }) {
  const outer = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  const [height, setHeight] = useState<number>()

  useLayoutEffect(() => {
    const o = outer.current
    const i = inner.current
    if (!o || !i) return
    const update = () => {
      const s = Math.min(1, o.clientWidth / PAPER_WIDTH)
      setScale(s)
      setHeight(i.offsetHeight * s)
    }
    const ro = new ResizeObserver(update)
    ro.observe(o)
    ro.observe(i)
    update()
    return () => ro.disconnect()
  }, [])

  return (
    <div ref={outer} className="paper-outer w-full overflow-hidden" style={{ height }}>
      <div
        ref={inner}
        className="paper-inner mx-auto origin-top-left shadow-lg ring-1 ring-zinc-200"
        style={{ width: PAPER_WIDTH, transform: `scale(${scale})` }}
      >
        {children}
      </div>
    </div>
  )
}

interface DocProps {
  data: DocData
  profile: BusinessProfile
  mode: DocMode
}

export function InvoiceDocument({ data, profile, mode }: DocProps) {
  const totals = computeTotals(data.items, data.discount_type, data.discount_value, data.tax_rate)
  const money = (n: number) => formatMoney(n, data.currency)
  const receipt = mode === 'receipt'
  const paid = data.status === 'paid'
  const contact = [profile.email, profile.phone, profile.website].filter(Boolean)
  const bank = detectBank(profile.payment_details)

  const meta: [string, string][] = receipt
    ? [
        ['Invoice no.', data.number || 'Auto'],
        ['Invoice date', formatDate(data.issue_date)],
        ['Payment date', formatDate(data.paid_at)],
        ...(data.payment_method ? ([['Payment method', data.payment_method]] as [string, string][]) : []),
        ...(data.payment_reference ? ([['Reference', data.payment_reference]] as [string, string][]) : []),
      ]
    : [
        ['Invoice no.', data.number || 'Auto'],
        ['Issue date', formatDate(data.issue_date)],
        ['Due date', data.due_date ? formatDate(data.due_date) : 'On receipt'],
        ...(paid ? ([['Paid on', formatDate(data.paid_at)]] as [string, string][]) : []),
      ]

  return (
    <div className="invoice-doc relative flex flex-col bg-white text-[13px] leading-relaxed text-zinc-700" style={{ minHeight: 1123, padding: 56 }}>
      {/* Header */}
      <div className="flex items-start justify-between gap-10">
        <div className="min-w-0 flex-1">
          {profile.logo_data && (
            <img src={profile.logo_data} alt="" className="mb-4 max-h-16 max-w-[240px] rounded-lg object-contain object-left" />
          )}
          <p className="text-base font-semibold text-zinc-900">{profile.business_name || 'Your business name'}</p>
          {profile.address && <p className="whitespace-pre-line text-zinc-500">{profile.address}</p>}
          {contact.length > 0 && <p className="text-zinc-500">{contact.join('  ·  ')}</p>}
          {profile.tax_id && <p className="text-zinc-500">{profile.tax_id}</p>}
        </div>
        <div className="shrink-0 text-right">
          <p className="text-3xl font-semibold tracking-tight text-indigo-600">{receipt ? 'Receipt' : 'Invoice'}</p>
          <dl className="mt-3 grid grid-cols-[auto_auto] justify-end gap-x-5 gap-y-0.5">
            {meta.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-zinc-500">{k}</dt>
                <dd className="font-medium text-zinc-900">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      {/* Parties */}
      <div className="mt-10 flex items-end justify-between gap-10 border-t border-zinc-200 pt-6">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
            {receipt ? 'Received from' : 'Bill to'}
          </p>
          <p className="mt-1 text-sm font-semibold text-zinc-900">{data.client_name || 'Client name'}</p>
          {data.client_company && <p>{data.client_company}</p>}
          {data.client_address && <p className="whitespace-pre-line text-zinc-500">{data.client_address}</p>}
          {data.client_email && <p className="text-zinc-500">{data.client_email}</p>}
          {data.client_phone && <p className="text-zinc-500">{data.client_phone}</p>}
        </div>
        <div className="shrink-0 rounded-xl bg-zinc-50 px-5 py-3 text-right">
          <p className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
            {receipt ? 'Amount paid' : 'Amount due'}
          </p>
          <p className="text-2xl font-semibold text-zinc-900">{money(receipt || !paid ? totals.total : 0)}</p>
          {!receipt && !paid && (
            <p className="text-xs text-zinc-500">{data.due_date ? `by ${formatDate(data.due_date)}` : 'on receipt'}</p>
          )}
        </div>
      </div>

      {/* Items */}
      <table className="mt-8 w-full border-collapse">
        <thead>
          <tr className="border-b border-zinc-200 text-left text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
            <th className="py-2 pr-4 font-semibold">Description</th>
            <th className="w-16 py-2 pr-4 text-right font-semibold">Qty</th>
            <th className="w-32 py-2 pr-4 text-right font-semibold">Rate</th>
            <th className="w-32 py-2 text-right font-semibold">Amount</th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((item, i) => {
            const [title, details] = splitDescription(item.description)
            return (
            <tr key={i} className="border-b border-zinc-100 align-top">
              <td className="py-3 pr-4">
                <p className="text-zinc-900">{title || '—'}</p>
                {details && <p className="text-xs whitespace-pre-line text-zinc-500">{details}</p>}
              </td>
              <td className="py-3 pr-4 text-right tabular-nums">{Number(item.quantity) || 0}</td>
              <td className="py-3 pr-4 text-right tabular-nums">{money(Number(item.unit_price) || 0)}</td>
              <td className="py-3 text-right font-medium text-zinc-900 tabular-nums">{money(lineAmount(item))}</td>
            </tr>
            )
          })}
        </tbody>
      </table>

      {/* Totals (with the PAID stamp in the empty space to their left) */}
      <div className="mt-4 flex items-center justify-between gap-8">
        <div className="flex flex-1 justify-center">
          {paid && (
            <div className="-rotate-12 rounded-lg border-[3px] border-emerald-600/70 px-5 py-1 text-3xl font-extrabold tracking-[0.2em] text-emerald-600/70 select-none">
              PAID
            </div>
          )}
        </div>
        <dl className="w-72 text-sm">
          <Row label="Subtotal" value={money(totals.subtotal)} />
          {totals.discount > 0 && (
            <Row
              label={data.discount_type === 'percent' ? `Discount (${Number(data.discount_value)}%)` : 'Discount'}
              value={`−${money(totals.discount)}`}
            />
          )}
          {Number(data.tax_rate) > 0 && (
            <Row label={`${data.tax_label || 'Tax'} (${Number(data.tax_rate)}%)`} value={money(totals.tax)} />
          )}
          <div className="mt-2 flex justify-between border-t border-zinc-900 pt-2 text-base font-semibold text-zinc-900">
            <dt>Total</dt>
            <dd className="tabular-nums">{money(totals.total)}</dd>
          </div>
          {(receipt || paid) && (
            <>
              <Row label="Amount paid" value={`−${money(totals.total)}`} />
              <div className="flex justify-between font-semibold text-emerald-700">
                <dt>Balance due</dt>
                <dd className="tabular-nums">{money(0)}</dd>
              </div>
            </>
          )}
        </dl>
      </div>

      {/* Footer blocks */}
      <div className="mt-10 grid grid-cols-2 gap-8">
        {data.notes && <Block title="Notes">{data.notes}</Block>}
        {!receipt && !paid && profile.payment_details && (
          <Block title="Payment instructions" logo={bank ? BANK_LOGOS[bank.key] : undefined} logoAlt={bank?.name}>
            {profile.payment_details}
          </Block>
        )}
        {data.terms && <Block title="Terms">{data.terms}</Block>}
      </div>

      <PoweredBy />
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between py-1">
      <dt className="text-zinc-500">{label}</dt>
      <dd className="text-zinc-900 tabular-nums">{value}</dd>
    </div>
  )
}

function Block({ title, logo, logoAlt, children }: { title: string; logo?: string; logoAlt?: string; children: ReactNode }) {
  return (
    <div className="break-inside-avoid">
      <p className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">{title}</p>
      {logo && <img src={logo} alt={logoAlt ?? ''} className="mt-2 mb-1 h-5 w-auto" />}
      <p className="mt-1 whitespace-pre-line text-zinc-600">{children}</p>
    </div>
  )
}

/** Subtle platform footer, pinned to the bottom of the page. */
function PoweredBy() {
  return (
    <div className="mt-auto pt-12">
      <div className="flex items-center justify-center gap-1.5 border-t border-zinc-100 pt-4 text-[11px] text-zinc-400">
        <span>Powered by</span>
        <img src={exepertLogo} alt="" className="size-4 rounded-[3px]" />
        <span className="font-medium text-zinc-500">{POWERED_BY.name}</span>
        <span aria-hidden="true">·</span>
        <a href={POWERED_BY.url} target="_blank" rel="noreferrer" className="hover:text-zinc-600">
          {POWERED_BY.site}
        </a>
      </div>
    </div>
  )
}
