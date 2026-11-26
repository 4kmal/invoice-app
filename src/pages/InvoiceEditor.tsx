import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { ArrowLeft, Eye, Plus, Trash2 } from 'lucide-react'
import { getInvoice, listClients, saveClient, saveInvoice } from '../lib/api'
import { addDaysISO, allCurrencies, COMMON_CURRENCIES, currencyName, daysBetween, formatMoney, todayISO } from '../lib/format'
import { errorMessage } from '../lib/supabase'
import { computeTotals, lineAmount } from '../lib/totals'
import { useAsync } from '../lib/useAsync'
import type { BusinessProfile, Client, DiscountType, DocData, InvoiceStatus, InvoiceWithItems } from '../lib/types'
import { useLoadedProfile, useProfile } from '../context/ProfileProvider'
import { useToast } from '../context/ToastProvider'
import { InvoiceDocument, PaperPreview } from '../components/InvoiceDocument'
import { Button, buttonClass, Card, cx, ErrorBox, Field, inputClass, Modal, PageHeader, PageLoader, RichTextarea } from '../components/ui'

interface ItemRow {
  key: string
  description: string
  quantity: string
  unit_price: string
}

interface FormState {
  client_id: string | null
  client_name: string
  client_company: string
  client_email: string
  client_phone: string
  client_address: string
  number: string
  status: InvoiceStatus
  issue_date: string
  due_date: string // '' = due on receipt
  currency: string
  tax_label: string
  tax_rate: string
  discount_type: DiscountType
  discount_value: string
  notes: string
  terms: string
  paid_at: string | null
  payment_method: string | null
  payment_reference: string | null
}

let rowSeq = 0
const newRow = (init?: Partial<ItemRow>): ItemRow => ({
  key: `row-${++rowSeq}`,
  description: '',
  quantity: '1',
  unit_price: '',
  ...init,
})

const num = (s: string) => {
  const n = Number(String(s).replace(/,/g, ''))
  return Number.isFinite(n) ? n : 0
}
const blankToNull = (s: string) => (s.trim() ? s.trim() : null)

function blankForm(profile: BusinessProfile): FormState {
  const today = todayISO()
  return {
    client_id: null,
    client_name: '',
    client_company: '',
    client_email: '',
    client_phone: '',
    client_address: '',
    number: '',
    status: 'draft',
    issue_date: today,
    due_date: profile.default_due_days > 0 ? addDaysISO(today, profile.default_due_days) : '',
    currency: profile.default_currency,
    tax_label: profile.default_tax_label,
    tax_rate: String(Number(profile.default_tax_rate) || ''),
    discount_type: 'percent',
    discount_value: '',
    notes: profile.default_notes ?? '',
    terms: profile.default_terms ?? '',
    paid_at: null,
    payment_method: null,
    payment_reference: null,
  }
}

function formFromInvoice(inv: InvoiceWithItems): FormState {
  return {
    client_id: inv.client_id,
    client_name: inv.client_name ?? '',
    client_company: inv.client_company ?? '',
    client_email: inv.client_email ?? '',
    client_phone: inv.client_phone ?? '',
    client_address: inv.client_address ?? '',
    number: inv.number,
    status: inv.status,
    issue_date: inv.issue_date,
    due_date: inv.due_date ?? '',
    currency: inv.currency,
    tax_label: inv.tax_label,
    tax_rate: Number(inv.tax_rate) ? String(Number(inv.tax_rate)) : '',
    discount_type: inv.discount_type,
    discount_value: Number(inv.discount_value) ? String(Number(inv.discount_value)) : '',
    notes: inv.notes ?? '',
    terms: inv.terms ?? '',
    paid_at: inv.paid_at,
    payment_method: inv.payment_method,
    payment_reference: inv.payment_reference,
  }
}

export default function InvoiceEditor({ id }: { id?: string }) {
  const isNew = !id
  const profile = useLoadedProfile()
  const { reload: reloadProfile } = useProfile()
  const navigate = useNavigate()
  const toast = useToast()
  const [params] = useSearchParams()
  const clientsQ = useAsync(listClients, [])

  const [form, setForm] = useState<FormState | null>(() => (isNew ? blankForm(profile) : null))
  const [items, setItems] = useState<ItemRow[]>(() => (isNew ? [newRow()] : []))
  const [loadError, setLoadError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [saveToBook, setSaveToBook] = useState(true)
  const [saving, setSaving] = useState<InvoiceStatus | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)

  // Load an existing invoice
  useEffect(() => {
    if (!id) return
    getInvoice(id)
      .then((inv) => {
        setForm(formFromInvoice(inv))
        setItems(
          inv.invoice_items.length
            ? inv.invoice_items.map((i) =>
                newRow({
                  description: i.description,
                  quantity: String(Number(i.quantity)),
                  unit_price: String(Number(i.unit_price)),
                }),
              )
            : [newRow()],
        )
      })
      .catch((err) => setLoadError(errorMessage(err)))
  }, [id])

  const clients = clientsQ.data ?? []

  // Preselect ?client=<id> for new invoices
  const preselect = isNew ? params.get('client') : null
  useEffect(() => {
    if (!preselect || !clientsQ.data) return
    const c = clientsQ.data.find((x) => x.id === preselect)
    if (c) setForm((f) => (f && !f.client_id ? { ...f, ...clientFields(c) } : f))
  }, [preselect, clientsQ.data])

  const docData: DocData | null = useMemo(() => {
    if (!form) return null
    return {
      ...toDraftFields(form),
      items: items.map((r) => ({ description: r.description, quantity: num(r.quantity), unit_price: num(r.unit_price) })),
    }
  }, [form, items])

  if (loadError) return <ErrorBox message={loadError} />
  if (!form || !docData) return <PageLoader />

  const totals = computeTotals(docData.items, form.discount_type, num(form.discount_value), num(form.tax_rate))
  const money = (n: number) => formatMoney(n, form.currency)
  const nextNumber = `${profile.invoice_prefix}${String(profile.next_invoice_number).padStart(4, '0')}`
  const termDays = form.due_date ? daysBetween(form.issue_date, form.due_date) : 0

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => (f ? { ...f, [key]: value } : f))
  const setItem = (key: string, patch: Partial<ItemRow>) =>
    setItems((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  function pickClient(clientId: string) {
    const c = clients.find((x) => x.id === clientId)
    setForm((f) =>
      f
        ? c
          ? { ...f, ...clientFields(c) }
          : { ...f, client_id: null, client_name: '', client_company: '', client_email: '', client_phone: '', client_address: '' }
        : f,
    )
  }

  function setIssueDate(date: string) {
    // Keep the same payment window when the issue date moves.
    setForm((f) => (f ? { ...f, issue_date: date, due_date: f.due_date && date ? addDaysISO(date, termDays) : f.due_date } : f))
  }

  async function save(nextStatus: InvoiceStatus) {
    if (!form) return
    setFormError(null)
    const rows = items.filter((r) => r.description.trim() || num(r.unit_price))
    if (!form.client_name.trim()) return setFormError('Add who this invoice is for (client name).')
    if (rows.length === 0) return setFormError('Add at least one line item.')
    if (rows.some((r) => !r.description.trim())) return setFormError('Every line item needs a description.')
    if (!form.issue_date) return setFormError('Pick an issue date.')
    if (form.due_date && form.due_date < form.issue_date) return setFormError("The due date can't be before the issue date.")

    setSaving(nextStatus)
    try {
      let clientId = form.client_id
      if (!clientId && saveToBook) {
        const c = await saveClient({
          name: form.client_name,
          company: form.client_company,
          email: form.client_email,
          address: form.client_address,
          phone: form.client_phone,
          notes: null,
        })
        clientId = c.id
        set('client_id', c.id) // so a retry after an error doesn't create the client twice
        clientsQ.setData([...clients, c])
      }
      const savedId = await saveInvoice(
        { id, ...toDraftFields({ ...form, client_id: clientId }), status: nextStatus },
        rows.map((r) => ({ description: r.description.trim(), quantity: num(r.quantity), unit_price: num(r.unit_price) })),
      )
      if (isNew) void reloadProfile() // the next auto-number moved on
      toast.success(isNew ? 'Invoice created.' : 'Invoice saved.')
      navigate(`/invoices/${savedId}`)
    } catch (err) {
      setFormError(errorMessage(err))
    } finally {
      setSaving(null)
    }
  }

  const isDraft = form.status === 'draft'
  const actions = (
    <>
      <Button variant="secondary" className="xl:hidden" onClick={() => setPreviewOpen(true)}>
        <Eye className="size-4" /> Preview
      </Button>
      {isNew || isDraft ? (
        <>
          <Button variant="secondary" loading={saving === 'draft'} disabled={!!saving} onClick={() => save('draft')}>
            Save draft
          </Button>
          <Button loading={saving === 'unpaid'} disabled={!!saving} onClick={() => save('unpaid')}>
            Save & mark as sent
          </Button>
        </>
      ) : (
        <Button loading={!!saving} onClick={() => save(form.status)}>
          Save changes
        </Button>
      )}
    </>
  )

  const currencies = allCurrencies().filter((c) => !COMMON_CURRENCIES.includes(c))

  return (
    <>
      <Link
        to={id ? `/invoices/${id}` : '/invoices'}
        className="mb-3 inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-900"
      >
        <ArrowLeft className="size-4" /> {id ? 'Back to invoice' : 'Invoices'}
      </Link>
      <PageHeader
        title={isNew ? 'New invoice' : `Edit ${form.number}`}
        description={isNew ? 'Fill in the details. The preview updates as you type.' : undefined}
        actions={<div className="hidden flex-wrap gap-2 sm:flex">{actions}</div>}
      />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          {/* Client */}
          <Card className="p-5">
            <h2 className="mb-4 font-semibold text-zinc-900">Bill to</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Saved client" className="sm:col-span-2">
                {(fid) => (
                  <select id={fid} value={form.client_id ?? ''} onChange={(e) => pickClient(e.target.value)} className={inputClass}>
                    <option value="">{clients.length ? 'New or one-off client…' : 'No saved clients yet'}</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.company ? ` (${c.company})` : ''}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Client name">
                {(fid) => (
                  <input id={fid} value={form.client_name} onChange={(e) => set('client_name', e.target.value)}
                    className={inputClass} placeholder="Jane Doe" />
                )}
              </Field>
              <Field label="Company">
                {(fid) => (
                  <input id={fid} value={form.client_company} onChange={(e) => set('client_company', e.target.value)}
                    className={inputClass} placeholder="Optional" />
                )}
              </Field>
              <Field label="Email">
                {(fid) => (
                  <input id={fid} type="email" value={form.client_email} onChange={(e) => set('client_email', e.target.value)}
                    className={inputClass} placeholder="Optional" />
                )}
              </Field>
              <Field label="Phone">
                {(fid) => (
                  <input id={fid} type="tel" value={form.client_phone} onChange={(e) => set('client_phone', e.target.value)}
                    className={inputClass} placeholder="Optional" />
                )}
              </Field>
              <Field label="Address" className="sm:col-span-2">
                {(fid) => (
                  <textarea id={fid} rows={2} value={form.client_address} onChange={(e) => set('client_address', e.target.value)}
                    className={inputClass} placeholder="Optional" />
                )}
              </Field>
            </div>
            {!form.client_id && form.client_name.trim() && (
              <label className="mt-4 flex items-center gap-2 text-sm text-zinc-600">
                <input type="checkbox" checked={saveToBook} onChange={(e) => setSaveToBook(e.target.checked)}
                  className="size-4 rounded border-zinc-300 text-indigo-600" />
                Save this client to my address book
              </label>
            )}
          </Card>

          {/* Details */}
          <Card className="p-5">
            <h2 className="mb-4 font-semibold text-zinc-900">Details</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Invoice number" hint={isNew ? 'Leave blank to number automatically.' : undefined}>
                {(fid) => (
                  <input id={fid} value={form.number} onChange={(e) => set('number', e.target.value)}
                    className={inputClass} placeholder={`${nextNumber} (auto)`} />
                )}
              </Field>
              <Field label="Currency">
                {(fid) => (
                  <select id={fid} value={form.currency} onChange={(e) => set('currency', e.target.value)} className={inputClass}>
                    <optgroup label="Common">
                      {COMMON_CURRENCIES.map((c) => (
                        <option key={c} value={c}>{c} – {currencyName(c)}</option>
                      ))}
                    </optgroup>
                    <optgroup label="All currencies">
                      {currencies.map((c) => (
                        <option key={c} value={c}>{c} – {currencyName(c)}</option>
                      ))}
                    </optgroup>
                  </select>
                )}
              </Field>
              <Field label="Issue date">
                {(fid) => (
                  <input id={fid} type="date" required value={form.issue_date} onChange={(e) => setIssueDate(e.target.value)} className={inputClass} />
                )}
              </Field>
              <Field label="Due date" hint={form.due_date ? undefined : 'Due on receipt.'}>
                {(fid) => (
                  <input id={fid} type="date" value={form.due_date} min={form.issue_date}
                    onChange={(e) => set('due_date', e.target.value)} className={inputClass} />
                )}
              </Field>
              <div className="flex flex-wrap gap-1.5 sm:col-span-2">
                {[
                  { label: 'On receipt', days: null },
                  { label: '7 days', days: 7 },
                  { label: '14 days', days: 14 },
                  { label: '30 days', days: 30 },
                ].map(({ label, days }) => {
                  const active = days === null ? !form.due_date : !!form.due_date && termDays === days
                  return (
                    <button
                      key={label}
                      type="button"
                      onClick={() => set('due_date', days === null ? '' : addDaysISO(form.issue_date, days))}
                      className={cx(
                        'rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset',
                        active ? 'bg-indigo-50 text-indigo-700 ring-indigo-200' : 'text-zinc-600 ring-zinc-200 hover:bg-zinc-50',
                      )}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
            </div>
          </Card>

          {/* Line items */}
          <Card className="p-5">
            <h2 className="mb-4 font-semibold text-zinc-900">Line items</h2>
            <div className="hidden grid-cols-[minmax(0,1fr)_4.5rem_7.5rem_7rem_2rem] gap-2 pb-2 text-xs font-medium text-zinc-500 sm:grid">
              <span>Description</span>
              <span className="text-right">Qty</span>
              <span className="text-right">Rate</span>
              <span className="text-right">Amount</span>
              <span />
            </div>
            <div className="space-y-4 sm:space-y-2">
              {items.map((row, idx) => (
                <div
                  key={row.key}
                  className="grid grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,1fr)_2rem] items-center gap-2 border-b border-zinc-100 pb-4 last:border-0 sm:grid-cols-[minmax(0,1fr)_4.5rem_7.5rem_7rem_2rem] sm:border-0 sm:pb-0"
                >
                  <RichTextarea
                    toolbar={false}
                    aria-label={`Item ${idx + 1} description`}
                    value={row.description}
                    rows={Math.min(4, Math.max(1, row.description.split('\n').length))}
                    onValueChange={(v) => setItem(row.key, { description: v })}
                    placeholder={'e.g. Website redesign\nDetails on the next line (optional)'}
                    className={cx(inputClass, 'col-span-4 resize-none sm:col-span-1')}
                  />
                  <input
                    aria-label={`Item ${idx + 1} quantity`}
                    inputMode="decimal"
                    value={row.quantity}
                    onChange={(e) => setItem(row.key, { quantity: e.target.value })}
                    className={cx(inputClass, 'text-right')}
                  />
                  <input
                    aria-label={`Item ${idx + 1} rate`}
                    inputMode="decimal"
                    value={row.unit_price}
                    onChange={(e) => setItem(row.key, { unit_price: e.target.value })}
                    placeholder="0.00"
                    className={cx(inputClass, 'text-right')}
                  />
                  <p className="truncate text-right text-sm font-medium text-zinc-900 tabular-nums">
                    {money(lineAmount({ quantity: num(row.quantity), unit_price: num(row.unit_price) }))}
                  </p>
                  <button
                    type="button"
                    onClick={() => setItems((rows) => (rows.length > 1 ? rows.filter((r) => r.key !== row.key) : [newRow()]))}
                    className="flex size-8 items-center justify-center rounded-md text-zinc-400 hover:bg-red-50 hover:text-red-600"
                    aria-label={`Remove item ${idx + 1}`}
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <Button variant="ghost" size="sm" className="text-indigo-600" onClick={() => setItems((r) => [...r, newRow()])}>
                <Plus className="size-4" /> Add line
              </Button>
              <p className="text-xs text-zinc-400">Enter adds a detail line (e.g. a project URL). Ctrl+B makes selected text bold.</p>
            </div>

            <div className="mt-6 grid gap-6 border-t border-zinc-100 pt-5 sm:grid-cols-2">
              <div className="space-y-4">
                <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
                  <Field label="Discount">
                    {(fid) => (
                      <input id={fid} inputMode="decimal" value={form.discount_value}
                        onChange={(e) => set('discount_value', e.target.value)} placeholder="0" className={inputClass} />
                    )}
                  </Field>
                  <Field label="Type">
                    {(fid) => (
                      <select id={fid} value={form.discount_type}
                        onChange={(e) => set('discount_type', e.target.value as DiscountType)} className={inputClass}>
                        <option value="percent">%</option>
                        <option value="amount">{form.currency}</option>
                      </select>
                    )}
                  </Field>
                </div>
                <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-2">
                  <Field label="Tax name">
                    {(fid) => (
                      <input id={fid} value={form.tax_label} onChange={(e) => set('tax_label', e.target.value)}
                        placeholder="Tax / VAT / SST / GST" className={inputClass} />
                    )}
                  </Field>
                  <Field label="Rate %">
                    {(fid) => (
                      <input id={fid} inputMode="decimal" value={form.tax_rate}
                        onChange={(e) => set('tax_rate', e.target.value)} placeholder="0" className={inputClass} />
                    )}
                  </Field>
                </div>
              </div>
              <dl className="space-y-1.5 self-end text-sm">
                <div className="flex justify-between text-zinc-600">
                  <dt>Subtotal</dt>
                  <dd className="tabular-nums">{money(totals.subtotal)}</dd>
                </div>
                {totals.discount > 0 && (
                  <div className="flex justify-between text-zinc-600">
                    <dt>Discount</dt>
                    <dd className="tabular-nums">−{money(totals.discount)}</dd>
                  </div>
                )}
                {totals.tax > 0 && (
                  <div className="flex justify-between text-zinc-600">
                    <dt>{form.tax_label || 'Tax'}</dt>
                    <dd className="tabular-nums">{money(totals.tax)}</dd>
                  </div>
                )}
                <div className="flex justify-between border-t border-zinc-200 pt-2 text-base font-semibold text-zinc-900">
                  <dt>Total</dt>
                  <dd className="tabular-nums">{money(totals.total)}</dd>
                </div>
              </dl>
            </div>
          </Card>

          {/* Notes */}
          <Card className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="Notes" hint="Shown on the invoice, e.g. a thank-you or project summary.">
              {(fid) => (
                <RichTextarea id={fid} rows={3} value={form.notes} onValueChange={(v) => set('notes', v)} className={inputClass} />
              )}
            </Field>
            <Field label="Terms" hint="e.g. late fees, ownership of work after payment.">
              {(fid) => (
                <RichTextarea id={fid} rows={3} value={form.terms} onValueChange={(v) => set('terms', v)} className={inputClass} />
              )}
            </Field>
          </Card>

          {formError && <ErrorBox message={formError} />}

          <div className="flex flex-wrap justify-end gap-2">{actions}</div>
        </div>

        {/* Live preview (wide screens) */}
        <div className="sticky top-6 hidden xl:block">
          <p className="mb-2 text-xs font-medium tracking-wide text-zinc-400 uppercase">Live preview</p>
          <PaperPreview>
            <InvoiceDocument data={docData} profile={profile} mode="invoice" />
          </PaperPreview>
        </div>
      </div>

      <Modal open={previewOpen} onClose={() => setPreviewOpen(false)} title="Preview" size="lg">
        <PaperPreview>
          <InvoiceDocument data={docData} profile={profile} mode="invoice" />
        </PaperPreview>
      </Modal>

      <p className="mt-6 text-center text-xs text-zinc-400 sm:hidden">
        <Link to="/settings" className={buttonClass('ghost', 'sm')}>
          Edit business details & defaults
        </Link>
      </p>
    </>
  )
}

function clientFields(
  c: Client,
): Pick<FormState, 'client_id' | 'client_name' | 'client_company' | 'client_email' | 'client_phone' | 'client_address'> {
  return {
    client_id: c.id,
    client_name: c.name,
    client_company: c.company ?? '',
    client_email: c.email ?? '',
    client_phone: c.phone ?? '',
    client_address: c.address ?? '',
  }
}

function toDraftFields(f: FormState) {
  return {
    client_id: f.client_id,
    client_name: f.client_name.trim(),
    client_company: blankToNull(f.client_company),
    client_email: blankToNull(f.client_email),
    client_phone: blankToNull(f.client_phone),
    client_address: blankToNull(f.client_address),
    number: f.number.trim(),
    status: f.status,
    issue_date: f.issue_date,
    due_date: f.due_date || null,
    currency: f.currency,
    tax_label: f.tax_label.trim() || 'Tax',
    tax_rate: Math.min(Math.max(num(f.tax_rate), 0), 100),
    discount_type: f.discount_type,
    discount_value: Math.max(num(f.discount_value), 0),
    notes: blankToNull(f.notes),
    terms: blankToNull(f.terms),
    paid_at: f.paid_at,
    payment_method: f.payment_method,
    payment_reference: f.payment_reference,
  }
}
