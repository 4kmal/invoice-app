// Vector PDF version of InvoiceDocument, built with @react-pdf/renderer.
// Loaded on demand (see lib/pdf.ts) so the PDF engine isn't in the main bundle.
import { Document, Image, Page, StyleSheet, Text, View } from '@react-pdf/renderer'
import { formatDate, formatMoneyPdf } from '../lib/format'
import { computeTotals, lineAmount, splitDescription } from '../lib/totals'
import type { BusinessProfile, DocData, DocMode } from '../lib/types'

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

const s = StyleSheet.create({
  page: { padding: 42, fontSize: 9.5, color: C.body, fontFamily: 'Helvetica', lineHeight: 1.45 },
  row: { flexDirection: 'row' },
  between: { flexDirection: 'row', justifyContent: 'space-between' },
  bold: { fontFamily: 'Helvetica-Bold' },
  muted: { color: C.muted },
  label: { fontSize: 7.5, fontFamily: 'Helvetica-Bold', color: C.faint, letterSpacing: 0.8, textTransform: 'uppercase' },
  // alignSelf stops the image stretching to the column width; width then follows the aspect ratio.
  logo: { height: 48, maxWidth: 180, alignSelf: 'flex-start', marginBottom: 10, objectFit: 'contain', borderRadius: 6 },
  title: { fontSize: 24, lineHeight: 1.2, height: 30, color: C.brand, fontFamily: 'Helvetica-Bold', textAlign: 'right' },
  metaRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 2 },
  metaKey: { color: C.muted, width: 80, textAlign: 'right', marginRight: 10 },
  metaVal: { fontFamily: 'Helvetica-Bold', color: C.ink, minWidth: 70, textAlign: 'right' },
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
  totals: { width: 210 },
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
  blocks: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 28 },
  block: { width: '50%', paddingRight: 20, marginBottom: 14 },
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
  footer: { position: 'absolute', bottom: 28, left: 42, right: 42, textAlign: 'center', fontSize: 8, color: C.faint },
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
  const paid = data.status === 'paid'
  const contact = [profile.email, profile.phone, profile.website].filter(Boolean).join('  ·  ')
  const docTitle = `${receipt ? 'Receipt' : 'Invoice'} ${data.number}`

  const meta: [string, string][] = receipt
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
        <View style={s.between}>
          <View style={{ flex: 1, paddingRight: 24 }}>
            {profile.logo_data ? <Image src={profile.logo_data} style={s.logo} /> : null}
            <Text style={[s.bold, { fontSize: 12, color: C.ink }]}>{profile.business_name || 'Your business name'}</Text>
            {profile.address ? <Text style={s.muted}>{profile.address}</Text> : null}
            {contact ? <Text style={s.muted}>{contact}</Text> : null}
            {profile.tax_id ? <Text style={s.muted}>{profile.tax_id}</Text> : null}
          </View>
          <View>
            <Text style={s.title}>{receipt ? 'Receipt' : 'Invoice'}</Text>
            <View style={{ marginTop: 8 }}>
              {meta.map(([k, v]) => (
                <View key={k} style={s.metaRow}>
                  <Text style={s.metaKey}>{k}</Text>
                  <Text style={s.metaVal}>{v}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>

        <View style={s.parties}>
          <View style={{ flex: 1, paddingRight: 24 }}>
            <Text style={s.label}>{receipt ? 'Received from' : 'Bill to'}</Text>
            <Text style={[s.bold, { fontSize: 10.5, color: C.ink, marginTop: 3 }]}>{data.client_name || 'Client'}</Text>
            {data.client_company ? <Text>{data.client_company}</Text> : null}
            {data.client_address ? <Text style={s.muted}>{data.client_address}</Text> : null}
            {data.client_email ? <Text style={s.muted}>{data.client_email}</Text> : null}
            {data.client_phone ? <Text style={s.muted}>{data.client_phone}</Text> : null}
          </View>
          <View style={s.dueBox}>
            <Text style={s.label}>{receipt ? 'Amount paid' : 'Amount due'}</Text>
            <Text style={s.dueAmount}>{money(receipt || !paid ? totals.total : 0)}</Text>
            {!receipt && !paid ? (
              <Text style={[s.muted, { fontSize: 8 }]}>
                {data.due_date ? `by ${formatDate(data.due_date)}` : 'on receipt'}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={{ marginTop: 22 }}>
          <View style={[s.row, s.th]} fixed>
            <Text style={[s.label, s.colDesc]}>Description</Text>
            <Text style={[s.label, s.colQty]}>Qty</Text>
            <Text style={[s.label, s.colRate]}>Rate</Text>
            <Text style={[s.label, s.colAmt]}>Amount</Text>
          </View>
          {data.items.map((item, i) => {
            const [title, details] = splitDescription(item.description)
            return (
            <View key={i} style={[s.row, s.td]} wrap={false}>
              <View style={s.colDesc}>
                <Text style={{ color: C.ink }}>{title}</Text>
                {details ? <Text style={{ color: C.muted, fontSize: 8 }}>{details}</Text> : null}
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
          <View style={s.grand}>
            <Text>Total</Text>
            <Text>{money(totals.total)}</Text>
          </View>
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
          {!receipt && !paid && profile.payment_details ? (
            <PdfBlock title="Payment details" body={profile.payment_details} />
          ) : null}
          {data.notes ? <PdfBlock title="Notes" body={data.notes} /> : null}
          {data.terms ? <PdfBlock title="Terms" body={data.terms} /> : null}
        </View>

        <Text style={s.footer} fixed>
          {receipt ? 'Thank you for your payment!' : 'Thank you for your business!'}
        </Text>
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

function PdfBlock({ title, body }: { title: string; body: string }) {
  return (
    <View style={s.block} wrap={false}>
      <Text style={s.label}>{title}</Text>
      <Text style={{ marginTop: 3, color: C.body }}>{body}</Text>
    </View>
  )
}
