import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { formatDate, formatMoney } from '../lib/format'
import { computeTotals, lineAmount, round2, splitDescription } from '../lib/totals'
import { DOC_TITLES, paymentQr, POWERED_BY, selectedPaymentLogos } from '../lib/branding'
import { PAYMENT_LOGO_URLS } from '../lib/paymentLogoUrls'
import { boldSegments } from '../lib/richtext'
import type { BusinessProfile, DocData, DocMode } from '../lib/types'
import { invoiceTheme } from '../lib/invoiceTheme'
import { cx } from './ui'
import exepertLogo from '../assets/exepert-logo.jpg'

/** Renders **bold** markers as <strong>; keep inside a whitespace-pre-line element for line breaks. */
export function RichText({ text }: { text: string | null | undefined }) {
  return (
    <>
      {boldSegments(text).map((s, i) =>
        s.bold ? (
          <strong key={i} className="font-semibold text-zinc-900">
            {s.text}
          </strong>
        ) : (
          <Fragment key={i}>{s.text}</Fragment>
        ),
      )}
    </>
  )
}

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
  // A quote asks for an answer, not money: no payment block, no stamp, and due_date is its last valid day.
  const quote = mode === 'quote'
  const paid = !quote && data.status === 'paid'
  // Part-paid: some payments recorded, not yet in full.
  const amountPaid = Number(data.amount_paid) || 0
  const partPaid = !quote && !paid && !receipt && amountPaid > 0
  const owed = Math.max(round2(totals.total - amountPaid), 0)
  const contact = [profile.email, profile.phone, profile.website].filter(Boolean)
  const theme = invoiceTheme(profile)
  const bold = theme.layout === 'bold'
  const minimal = theme.layout === 'minimal'
  // Section labels: accent in Minimal, grey otherwise.
  const labelStyle = minimal ? { color: theme.accentText } : undefined
  // Bold: header text sits on the accent band.
  const onBand = bold ? { color: theme.onAccent } : undefined
  const onBandSoft = bold ? { color: theme.onAccent, opacity: 0.8 } : undefined
  const paymentLogos = selectedPaymentLogos(profile.payment_logos).map((l) => ({
    src: PAYMENT_LOGO_URLS[l.key],
    name: l.name,
    square: l.shape === 'square',
  }))
  const qr = paymentQr(profile, data, owed)

  const meta: [string, string][] = quote
    ? [
        ['Quote no.', data.number || 'Auto'],
        ['Date', formatDate(data.issue_date)],
        ...(data.due_date ? ([['Valid until', formatDate(data.due_date)]] as [string, string][]) : []),
      ]
    : receipt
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
      {/* Header (Bold: on a full-width accent band) */}
      <div
        className="flex items-start justify-between gap-10"
        style={bold ? { margin: '-56px -56px 0', padding: '40px 56px 32px', background: theme.accent } : undefined}
      >
        <div className="min-w-0 flex-1">
          {profile.logo_data && (
            <img
              src={profile.logo_data}
              alt=""
              className={cx('mb-4 max-h-16 max-w-[240px] rounded-lg object-contain object-left', bold && 'bg-white p-1.5')}
            />
          )}
          <p className="text-base font-semibold text-zinc-900" style={onBand}>{profile.business_name || 'Your business name'}</p>
          {profile.address && <p className="whitespace-pre-line text-zinc-500" style={onBandSoft}>{profile.address}</p>}
          {contact.length > 0 && <p className="text-zinc-500" style={onBandSoft}>{contact.join('  ·  ')}</p>}
          {profile.tax_id && <p className="text-zinc-500" style={onBandSoft}>{profile.tax_id}</p>}
        </div>
        <div className="w-72 shrink-0 text-right">
          <p
            className={cx('text-3xl tracking-tight', minimal ? 'font-light tracking-wide uppercase' : 'font-semibold')}
            style={{ color: bold ? theme.onAccent : theme.accentText }}
          >
            {DOC_TITLES[mode]}
          </p>
          <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-5 gap-y-0.5">
            {meta.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-zinc-500" style={onBandSoft}>{k}</dt>
                <dd className="font-medium text-zinc-900" style={onBand}>{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      {/* Parties */}
      <div className={cx('mt-10 flex items-end justify-between gap-10', theme.layout === 'classic' && 'border-t border-zinc-200 pt-6')}>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase" style={labelStyle}>
            {quote ? 'Prepared for' : receipt ? 'Received from' : 'Bill to'}
          </p>
          <p className="mt-1 text-sm font-semibold text-zinc-900">{data.client_name || 'Client name'}</p>
          {data.client_company && <p>{data.client_company}</p>}
          {data.client_address && <p className="whitespace-pre-line text-zinc-500">{data.client_address}</p>}
          {data.client_email && <p className="text-zinc-500">{data.client_email}</p>}
          {data.client_phone && <p className="text-zinc-500">{data.client_phone}</p>}
        </div>
        <div
          className={cx('shrink-0 rounded-xl py-3 text-right', minimal ? 'px-0' : 'bg-zinc-50 px-5')}
          style={bold ? { background: theme.tint } : undefined}
        >
          <p className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase" style={labelStyle}>
            {quote ? 'Total' : receipt ? 'Amount paid' : 'Amount due'}
          </p>
          <p className="text-2xl font-semibold text-zinc-900" style={bold ? { color: theme.accentText } : undefined}>{money(receipt ? totals.total : paid ? 0 : partPaid ? owed : totals.total)}</p>
          {!quote && !receipt && !paid && (
            <p className="text-xs text-zinc-500">{data.due_date ? `by ${formatDate(data.due_date)}` : 'on receipt'}</p>
          )}
        </div>
      </div>

      {/* Items */}
      <table className="mt-8 w-full border-collapse">
        <thead>
          <tr
            className={cx('text-left text-[11px] font-semibold tracking-wider text-zinc-400 uppercase', !minimal && 'border-b border-zinc-200')}
            style={labelStyle}
          >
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
            <tr key={i} className={cx('align-top', !minimal && 'border-b border-zinc-100')}>
              <td className="py-3 pr-4">
                <p className="text-zinc-900">{title ? <RichText text={title} /> : '—'}</p>
                {details && (
                  <p className="text-xs whitespace-pre-line text-zinc-500">
                    <RichText text={details} />
                  </p>
                )}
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
          <div
            className={cx(
              'mt-2 flex justify-between text-base font-semibold text-zinc-900',
              bold ? 'rounded-lg px-3 py-2' : minimal ? 'border-t border-zinc-200 pt-2' : 'border-t border-zinc-900 pt-2',
            )}
            style={bold ? { background: theme.accent, color: theme.onAccent } : undefined}
          >
            <dt>Total</dt>
            <dd className="tabular-nums">{money(totals.total)}</dd>
          </div>
          {partPaid && (
            <>
              <Row label="Amount paid" value={`−${money(amountPaid)}`} />
              <div className="flex justify-between font-semibold text-zinc-900">
                <dt>Balance due</dt>
                <dd className="tabular-nums">{money(owed)}</dd>
              </div>
            </>
          )}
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

      {/* Footer blocks: notes/terms left; payment instructions in the totals column (w-72) so edges line up */}
      <div className="mt-10 flex justify-between gap-8">
        <div className="min-w-0 flex-1 space-y-6">
          {data.notes && <Block title="Notes" text={data.notes} labelColor={labelStyle?.color} />}
          {data.terms && <Block title="Terms" text={data.terms} labelColor={labelStyle?.color} />}
        </div>
        {!quote && !receipt && !paid && (profile.payment_details || paymentLogos.length > 0 || qr) && (
          <div className="w-72 shrink-0">
            <Block title="Payment instructions" text={profile.payment_details} logos={paymentLogos} labelColor={labelStyle?.color}>
              {/* The bank's QR is the same every time, so the amount and reference are printed beside it. */}
              {qr && (
                <div className="mt-3 flex items-center gap-3">
                  <img src={qr} alt="Payment QR code" className="max-h-56 w-40 shrink-0 rounded-md border border-zinc-200 bg-white object-contain p-1.5" />
                  <div className="min-w-0">
                    <p className="text-xs text-zinc-500">Scan to pay</p>
                    <p className="font-semibold break-words text-zinc-900">{money(owed)}</p>
                    <p className="mt-2 text-xs text-zinc-500">Reference</p>
                    <p className="font-medium break-words text-zinc-900">{data.number || 'Auto'}</p>
                  </div>
                </div>
              )}
            </Block>
          </div>
        )}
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

function Block({
  title,
  text,
  logos = [],
  labelColor,
  children,
}: {
  title: string
  text: string | null
  logos?: { src: string; name: string; square: boolean }[]
  labelColor?: string
  children?: ReactNode
}) {
  return (
    <div className="break-inside-avoid">
      <p className="text-[11px] font-semibold tracking-wider text-zinc-400 uppercase" style={labelColor ? { color: labelColor } : undefined}>
        {title}
      </p>
      {logos.length > 0 && (
        <div className="mt-2 mb-1 flex flex-wrap items-center gap-x-3 gap-y-2">
          {logos.map((l) => (
            <img key={l.name} src={l.src} alt={l.name} title={l.name} className={l.square ? 'h-7 w-auto' : 'h-5 w-auto'} />
          ))}
        </div>
      )}
      {text && (
        <p className="mt-1 whitespace-pre-line text-zinc-600">
          <RichText text={text} />
        </p>
      )}
      {children}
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
