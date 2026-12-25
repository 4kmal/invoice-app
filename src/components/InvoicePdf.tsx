// Vector PDF version of InvoiceDocument, built with @react-pdf/renderer.
// Loaded on demand (see lib/pdf.ts) so the PDF engine isn't in the main bundle.
import type { ReactNode } from 'react'
import { Document, Image, Link, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import { formatDate, formatMoneyPdf } from '../lib/format'
import { computeTotals, lineAmount, round2, splitDescription } from '../lib/totals'
import { DOC_TITLES, paymentQr, POWERED_BY, selectedPaymentLogos, type PaymentLogoKey } from '../lib/branding'
import { boldSegments } from '../lib/richtext'
import type { BusinessProfile, DocData, DocMode } from '../lib/types'
import { invoiceTheme } from '../lib/invoiceTheme'
// Inlined (data URLs) so the PDF engine never has to fetch them.
import exepertLogo from '../assets/exepert-logo.jpg?inline'
import cimb from '../assets/payments/cimb.png?inline'
import maybank from '../assets/payments/maybank.png?inline'
import rhb from '../assets/payments/rhb.png?inline'
import duitnow from '../assets/payments/duitnow.png?inline'
import tng from '../assets/payments/tng.png?inline'

const PAYMENT_LOGO_DATA: Record<PaymentLogoKey, string> = { cimb, maybank, rhb, duitnow, tng }

/** Text children with **bold** runs set in Helvetica-Bold. */
function rich(text: string) {
  return boldSegments(text).map((seg, i) =>
    seg.bold ? (
      <Text key={i} style={{ fontFamily: 'Helvetica-Bold', color: C.ink }}>
        {seg.text}
      </Text>
    ) : (
      seg.text
    ),
  )
}

const C = {
  ink: '#18181b',
  body: '#3f3f46',
  muted: '#71717a',
  faint: '#a1a1aa',
  line: '#e4e4e7',
  soft: '#f4f4f5',
  brand: '#4f46e5',
  paid: '#059669',
}

/** Width of the right-hand column shared by the header details, totals and payment instructions. */
const RIGHT_COL = 210

const s = StyleSheet.create({
  // Extra bottom padding keeps content clear of the fixed footer.
  page: { padding: 42, paddingBottom: 64, fontSize: 9.5, color: C.body, fontFamily: 'Helvetica', lineHeight: 1.45 },
  row: { flexDirection: 'row' },
  between: { flexDirection: 'row', justifyContent: 'space-between' },
  bold: { fontFamily: 'Helvetica-Bold' },
  muted: { color: C.muted },
  label: { fontSize: 7.5, fontFamily: 'Helvetica-Bold', color: C.faint, letterSpacing: 0.8, textTransform: 'uppercase' },
  // alignSelf stops the image stretching to the column width; width then follows the aspect ratio.
  logo: { height: 48, maxWidth: 180, alignSelf: 'flex-start', marginBottom: 10, objectFit: 'contain', borderRadius: 6 },
  // Header right column: fixed width so the title, labels and values share one right edge.
  headerRight: { width: RIGHT_COL },
  title: { fontSize: 24, lineHeight: 1.2, height: 30, color: C.brand, fontFamily: 'Helvetica-Bold', textAlign: 'right', alignSelf: 'stretch' },
  metaRow: { flexDirection: 'row', marginTop: 2 },
  metaKey: { flex: 1, color: C.muted, textAlign: 'right', paddingRight: 10 },
  metaVal: { width: 74, fontFamily: 'Helvetica-Bold', color: C.ink, textAlign: 'right' },
  parties: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginTop: 26,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  dueBox: { backgroundColor: C.soft, borderRadius: 6, paddingVertical: 8, paddingHorizontal: 14, alignItems: 'flex-end' },
  // Larger text needs its own lineHeight: react-pdf otherwise inherits the page's (sized for 9.5pt text).
  dueAmount: { fontSize: 17, lineHeight: 1.3, fontFamily: 'Helvetica-Bold', color: C.ink, marginTop: 2 },
  th: { paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: C.line },
  td: { paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: C.soft },
  colDesc: { flex: 1, paddingRight: 10 },
  colQty: { width: 44, textAlign: 'right', paddingRight: 10 },
  colRate: { width: 90, textAlign: 'right', paddingRight: 10 },
  colAmt: { width: 90, textAlign: 'right' },
  totalsRow: { flexDirection: 'row', alignItems: 'center', marginTop: 10 },
  stampArea: { flex: 1, alignItems: 'center' },
  totals: { width: RIGHT_COL },
  totalLine: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2.5 },
  grand: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 5,
    paddingTop: 6,
    borderTopWidth: 1.2,
    borderTopColor: C.ink,
    fontSize: 11.5,
    fontFamily: 'Helvetica-Bold',
    color: C.ink,
  },
  // Notes/terms on the left; payment instructions in the totals column so their left edges match.
  blocks: { flexDirection: 'row', marginTop: 28 },
  blocksLeft: { flex: 1, paddingRight: 24 },
  blocksRight: { width: RIGHT_COL },
  block: { marginBottom: 14 },
  stamp: {
    transform: 'rotate(-12deg)',
    borderWidth: 2.5,
    borderColor: C.paid,
    borderRadius: 6,
    paddingVertical: 3,
    paddingHorizontal: 12,
    color: C.paid,
    fontSize: 22,
    lineHeight: 1.2,
    fontFamily: 'Helvetica-Bold',
    letterSpacing: 4,
    opacity: 0.75,
  },
  footer: {
    position: 'absolute',
    bottom: 24,
    left: 42,
    right: 42,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: C.soft,
    fontSize: 7.5,
    color: C.faint,
  },
  footerLogo: { width: 10, height: 10, borderRadius: 2, marginHorizontal: 4 },
  logoRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: 5, marginBottom: 1 },
  paymentLogo: { objectFit: 'contain', marginRight: 9, marginBottom: 3 },
  qrRow: { flexDirection: 'row', alignItems: 'center', marginTop: 8 },
  qr: { width: 120, maxHeight: 168, objectFit: 'contain', borderWidth: 1, borderColor: C.line, borderRadius: 4, padding: 4, marginRight: 9 },
})

export function InvoicePdfDocument({
  data,
  profile,
  mode,
}: {
  data: DocData
  profile: BusinessProfile
  mode: DocMode
}) {
  const totals = computeTotals(data.items, data.discount_type, data.discount_value, data.tax_rate)
  const money = (n: number) => formatMoneyPdf(n, data.currency)
  const receipt = mode === 'receipt'
  const quote = mode === 'quote'
  const paid = !quote && data.status === 'paid'
  const amountPaid = Number(data.amount_paid) || 0
  const partPaid = !quote && !paid && !receipt && amountPaid > 0
  const owed = Math.max(round2(totals.total - amountPaid), 0)
  const contact = [profile.email, profile.phone, profile.website].filter(Boolean).join('  ·  ')
  const paymentLogos = selectedPaymentLogos(profile.payment_logos).map((l) => ({
    src: PAYMENT_LOGO_DATA[l.key],
    square: l.shape === 'square',
  }))
  const qr = paymentQr(profile, data, owed)
  const docTitle = `${DOC_TITLES[mode]} ${data.number}`
  const theme = invoiceTheme(profile)
  const bold = theme.layout === 'bold'
  const minimal = theme.layout === 'minimal'
  const labelColor = minimal ? { color: theme.accentText } : {}
  const onBand = bold ? { color: theme.onAccent } : {}
  const onBandSoft = bold ? { color: theme.onAccent, opacity: 0.8 } : {}

  const meta: [string, string][] = quote
    ? [
        ['Quote no.', data.number],
        ['Date', formatDate(data.issue_date)],
        ...(data.due_date ? ([['Valid until', formatDate(data.due_date)]] as [string, string][]) : []),
      ]
    : receipt
    ? [
        ['Invoice no.', data.number],
        ['Invoice date', formatDate(data.issue_date)],
        ['Payment date', formatDate(data.paid_at)],
      ]
    : [
        ['Invoice no.', data.number],
        ['Issue date', formatDate(data.issue_date)],
        ['Due date', data.due_date ? formatDate(data.due_date) : 'On receipt'],
      ]
  if (receipt && data.payment_method) meta.push(['Payment method', data.payment_method])
  if (receipt && data.payment_reference) meta.push(['Reference', data.payment_reference])
  if (!receipt && paid) meta.push(['Paid on', formatDate(data.paid_at)])

  return (
    <Document title={docTitle} author={profile.business_name ?? undefined} creator="Invoice App">
      <Page size="A4" style={s.page}>
        <View style={[s.between, bold ? { margin: -42, marginBottom: 0, padding: 42, paddingTop: 30, paddingBottom: 24, backgroundColor: theme.accent } : {}]}>
          <View style={{ flex: 1, paddingRight: 24 }}>
            {profile.logo_data ? (
              <Image src={profile.logo_data} style={[s.logo, bold ? { backgroundColor: '#ffffff', padding: 4 } : {}]} />
            ) : null}
            <Text style={[s.bold, { fontSize: 12, color: C.ink }, onBand]}>{profile.business_name || 'Your business name'}</Text>
            {profile.address ? <Text style={[s.muted, onBandSoft]}>{profile.address}</Text> : null}
            {contact ? <Text style={[s.muted, onBandSoft]}>{contact}</Text> : null}
            {profile.tax_id ? <Text style={[s.muted, onBandSoft]}>{profile.tax_id}</Text> : null}
          </View>
          <View style={s.headerRight}>
            <Text
              style={[
                s.title,
                { color: bold ? theme.onAccent : theme.accentText },
                minimal ? { fontFamily: 'Helvetica', letterSpacing: 2, textTransform: 'uppercase', fontSize: 20 } : {},
              ]}
            >
              {DOC_TITLES[mode]}
            </Text>
            <View style={{ marginTop: 8 }}>
              {meta.map(([k, v]) => (
                <View key={k} style={s.metaRow}>
                  <Text style={[s.metaKey, onBandSoft]}>{k}</Text>
                  <Text style={[s.metaVal, onBand]}>{v}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>

        <View style={[s.parties, theme.layout === 'classic' ? {} : { borderTopWidth: 0, paddingTop: 0 }]}>
          <View style={{ flex: 1, paddingRight: 24 }}>
            <Text style={[s.label, labelColor]}>{quote ? 'Prepared for' : receipt ? 'Received from' : 'Bill to'}</Text>
            <Text style={[s.bold, { fontSize: 10.5, color: C.ink, marginTop: 3 }]}>{data.client_name || 'Client'}</Text>
            {data.client_company ? <Text>{data.client_company}</Text> : null}
            {data.client_address ? <Text style={s.muted}>{data.client_address}</Text> : null}
            {data.client_email ? <Text style={s.muted}>{data.client_email}</Text> : null}
            {data.client_phone ? <Text style={s.muted}>{data.client_phone}</Text> : null}
          </View>
          <View
            style={[
              s.dueBox,
              bold ? { backgroundColor: theme.tint } : {},
              minimal ? { backgroundColor: 'transparent', paddingHorizontal: 0 } : {},
            ]}
          >
            <Text style={[s.label, labelColor]}>{quote ? 'Total' : receipt ? 'Amount paid' : 'Amount due'}</Text>
            <Text style={[s.dueAmount, bold ? { color: theme.accentText } : {}]}>{money(receipt ? totals.total : paid ? 0 : partPaid ? owed : totals.total)}</Text>
            {!quote && !receipt && !paid ? (
              <Text style={[s.muted, { fontSize: 8 }]}>
                {data.due_date ? `by ${formatDate(data.due_date)}` : 'on receipt'}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={{ marginTop: 22 }}>
          <View style={[s.row, s.th, minimal ? { borderBottomWidth: 0 } : {}]} fixed>
            <Text style={[s.label, labelColor, s.colDesc]}>Description</Text>
            <Text style={[s.label, labelColor, s.colQty]}>Qty</Text>
            <Text style={[s.label, labelColor, s.colRate]}>Rate</Text>
            <Text style={[s.label, labelColor, s.colAmt]}>Amount</Text>
          </View>
          {data.items.map((item, i) => {
            const [title, details] = splitDescription(item.description)
            return (
            <View key={i} style={[s.row, s.td, minimal ? { borderBottomWidth: 0 } : {}]} wrap={false}>
              <View style={s.colDesc}>
                <Text style={{ color: C.ink }}>{rich(title)}</Text>
                {details ? <Text style={{ color: C.muted, fontSize: 8 }}>{rich(details)}</Text> : null}
              </View>
              <Text style={s.colQty}>{String(Number(item.quantity) || 0)}</Text>
              <Text style={s.colRate}>{money(Number(item.unit_price) || 0)}</Text>
              <Text style={[s.colAmt, s.bold, { color: C.ink }]}>{money(lineAmount(item))}</Text>
            </View>
            )
          })}
        </View>

        <View style={s.totalsRow} wrap={false}>
        <View style={s.stampArea}>{paid ? <Text style={s.stamp}>PAID</Text> : null}</View>
        <View style={s.totals}>
          <TotalLine label="Subtotal" value={money(totals.subtotal)} />
          {totals.discount > 0 ? (
            <TotalLine
              label={data.discount_type === 'percent' ? `Discount (${Number(data.discount_value)}%)` : 'Discount'}
              value={`-${money(totals.discount)}`}
            />
          ) : null}
          {Number(data.tax_rate) > 0 ? (
            <TotalLine label={`${data.tax_label || 'Tax'} (${Number(data.tax_rate)}%)`} value={money(totals.tax)} />
          ) : null}
          <View
            style={[
              s.grand,
              bold ? { borderTopWidth: 0, backgroundColor: theme.accent, color: theme.onAccent, borderRadius: 4, padding: 6, paddingHorizontal: 8 } : {},
              minimal ? { borderTopWidth: 1, borderTopColor: C.line } : {},
            ]}
          >
            <Text>Total</Text>
            <Text>{money(totals.total)}</Text>
          </View>
          {partPaid ? (
            <>
              <TotalLine label="Amount paid" value={`-${money(amountPaid)}`} />
              <View style={[s.totalLine, { color: C.ink, fontFamily: 'Helvetica-Bold' }]}>
                <Text>Balance due</Text>
                <Text>{money(owed)}</Text>
              </View>
            </>
          ) : null}
          {receipt || paid ? (
            <>
              <TotalLine label="Amount paid" value={`-${money(totals.total)}`} />
              <View style={[s.totalLine, { color: C.paid, fontFamily: 'Helvetica-Bold' }]}>
                <Text>Balance due</Text>
                <Text>{money(0)}</Text>
              </View>
            </>
          ) : null}
        </View>
        </View>

        <View style={s.blocks}>
          <View style={s.blocksLeft}>
            {data.notes ? <PdfBlock title="Notes" body={data.notes} labelColor={labelColor.color} /> : null}
            {data.terms ? <PdfBlock title="Terms" body={data.terms} labelColor={labelColor.color} /> : null}
          </View>
          {!quote && !receipt && !paid && (profile.payment_details || paymentLogos.length > 0 || qr) ? (
            <View style={s.blocksRight}>
              <PdfBlock title="Payment instructions" body={profile.payment_details ?? ''} logos={paymentLogos} labelColor={labelColor.color}>
                {qr ? (
                  <View style={s.qrRow}>
                    <Image src={qr} style={s.qr} />
                    <View style={{ flex: 1 }}>
                      <Text style={[s.muted, { fontSize: 8 }]}>Scan to pay</Text>
                      <Text style={[s.bold, { color: C.ink }]}>{money(owed)}</Text>
                      <Text style={[s.muted, { fontSize: 8, marginTop: 5 }]}>Reference</Text>
                      <Text style={[s.bold, { color: C.ink }]}>{data.number}</Text>
                    </View>
                  </View>
                ) : null}
              </PdfBlock>
            </View>
          ) : null}
        </View>

        <View style={s.footer} fixed>
          <Text>Powered by</Text>
          <Image src={exepertLogo} style={s.footerLogo} />
          <Text style={{ fontFamily: 'Helvetica-Bold', color: C.muted }}>{POWERED_BY.name}</Text>
          <Text style={{ marginHorizontal: 4 }}>·</Text>
          <Link src={POWERED_BY.url} style={{ color: C.faint, textDecoration: 'none' }}>
            {POWERED_BY.site}
          </Link>
        </View>
      </Page>
    </Document>
  )
}

function TotalLine({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.totalLine}>
      <Text style={s.muted}>{label}</Text>
      <Text style={{ color: C.ink }}>{value}</Text>
    </View>
  )
}

function PdfBlock({
  title,
  body,
  logos = [],
  labelColor,
  children,
}: {
  title: string
  body: string
  logos?: { src: string; square: boolean }[]
  labelColor?: string
  children?: ReactNode
}) {
  return (
    <View style={s.block} wrap={false}>
      <Text style={[s.label, labelColor ? { color: labelColor } : {}]}>{title}</Text>
      {logos.length > 0 ? (
        <View style={s.logoRow}>
          {logos.map((l, i) => (
            <Image key={i} src={l.src} style={[s.paymentLogo, { height: l.square ? 20 : 14 }]} />
          ))}
        </View>
      ) : null}
      {body ? <Text style={{ marginTop: 3, color: C.body }}>{rich(body)}</Text> : null}
      {children}
    </View>
  )
}
