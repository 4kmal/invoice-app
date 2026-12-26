import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { ArrowLeft, Eye, History, Plus, Trash2 } from 'lucide-react'
import { serializeDraft, useDraftAutosave } from '../lib/useDraftAutosave'
import { MOD_LABEL, useHotkeys } from '../lib/useHotkeys'
import { useAuth } from '../context/AuthProvider'
import {
  getInvoice, getQuote, listClients, listItemHistory, saveClient, saveInvoice, saveQuote, type ItemSuggestion,
} from '../lib/api'
import { addDaysISO, allCurrencies, COMMON_CURRENCIES, currencyName, daysBetween, formatMoney, todayISO } from '../lib/format'
import { errorMessage } from '../lib/supabase'
import { computeTotals, lineAmount } from '../lib/totals'
import { useAsync } from '../lib/useAsync'
import type {
  BusinessProfile, Client, DiscountType, DocData, InvoiceStatus, InvoiceWithItems, LineItem, Quote, QuoteStatus,
} from '../lib/types'
import { useLoadedProfile, useProfile } from '../context/ProfileProvider'
import { useToast } from '../context/ToastProvider'
import { InvoiceDocument, PaperPreview } from '../components/InvoiceDocument'
import {
  Button, buttonClass, Card, Combobox, cx, ErrorBox, Field, inputClass, listKeyDown, Modal, PageHeader, RichTextarea, Skeleton,
  SuggestionList,
} from '../components/ui'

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
  status: InvoiceStatus | QuoteStatus
  issue_date: string
  due_date: string // '' = due on receipt; for a quote, the last day it's valid ('' = no end date)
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

type FormSource = Pick<
  InvoiceWithItems,
  | 'client_id' | 'client_name' | 'client_company' | 'client_email' | 'client_phone' | 'client_address' | 'number' | 'status' | 'issue_date'
  | 'due_date' | 'currency' | 'tax_label' | 'tax_rate' | 'discount_type' | 'discount_value' | 'notes' | 'terms' | 'paid_at'
  | 'payment_method' | 'payment_reference'
>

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

type Kind = 'invoice' | 'quote'
const QUOTE_DAYS = 30

/** Loading and saving, the parts that differ between an invoice and a quote. Everything else is one form. */
const STORE: Record<Kind, {
  load: (id: string) => Promise<{ form: FormState; items: LineItem[] }>
  save: (id: string | undefined, form: FormState, items: LineItem[]) => Promise<string>
}> = {
  invoice: {
    load: async (id) => {
      const inv = await getInvoice(id)
      return { form: formFromInvoice(inv), items: inv.invoice_items }
    },
    save: (id, form, items) => saveInvoice({ id, ...toDraftFields(form), status: form.status as InvoiceStatus }, items),
  },
  quote: {
    load: async (id) => {
      const q = await getQuote(id)
      if (q.status === 'accepted') throw new Error('This quote has been accepted, so it can’t be changed. Duplicate it to make a new version.')
      return { form: formFromQuote(q), items: q.items }
    },
    save: (id, form, items) => {
      const { due_date, paid_at: _p, payment_method: _m, payment_reference: _r, ...fields } = toDraftFields(form)
      return saveQuote({ id, ...fields, valid_until: due_date, status: form.status as QuoteStatus, items })
    },
  },
}

function blankForm(profile: BusinessProfile, kind: Kind): FormState {
  const today = todayISO()
  const days = kind === 'quote' ? QUOTE_DAYS : profile.default_due_days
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
    due_date: days > 0 ? addDaysISO(today, days) : '',
    currency: profile.default_currency,
    tax_label: profile.default_tax_label,
    tax_rate: String(Number(profile.default_tax_rate) || ''),
    discount_type: 'percent',
    discount_value: '',
    // Usually a thank-you for paying; convert_quote adds it to the invoice.
    notes: kind === 'quote' ? '' : (profile.default_notes ?? ''),
    terms: profile.default_terms ?? '',
    paid_at: null,
    payment_method: null,
    payment_reference: null,
  }
}

function formFromInvoice(inv: Omit<FormSource, 'status'> & { status: FormState['status'] }): FormState {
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

const formFromQuote = (q: Quote): FormState =>
  formFromInvoice({ ...q, due_date: q.valid_until, paid_at: null, payment_method: null, payment_reference: null })

/** Creates and edits invoices, and quotes with `kind="quote"`. */
export default function InvoiceEditor({ id, kind = 'invoice' }: { id?: string; kind?: Kind }) {
  const isNew = !id
  const quote = kind === 'quote'
  const base = quote ? '/quotes' : '/invoices'
  const profile = useLoadedProfile()
  const { reload: reloadProfile } = useProfile()
  const navigate = useNavigate()
  const toast = useToast()
  const [params] = useSearchParams()
  // "Start a quote" on an idea (pages/Ideas.tsx) brings its notes along as line items.
  const lines = (useLocation().state as { lines?: string[] } | null)?.lines ?? []
  const { user } = useAuth()
  const clientsQ = useAsync(listClients, [])
  const itemHistoryQ = useAsync(listItemHistory, [])

  const [form, setForm] = useState<FormState | null>(() => (isNew ? blankForm(profile, kind) : null))
  const [items, setItems] = useState<ItemRow[]>(() =>
    !isNew ? [] : lines.length ? lines.map((description) => newRow({ description })) : [newRow()],
  )
  const [loadError, setLoadError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [saveToBook, setSaveToBook] = useState(true)
  const [saving, setSaving] = useState<FormState['status'] | 'send' | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  // "Using Acme's defaults" note, with what it replaced (for Undo).
  const [defaultsNote, setDefaultsNote] = useState<{ name: string; summary: string; prev: Partial<FormState> } | null>(null)
  // Line-item suggestions: which row's list is open and the highlighted entry.
  const [suggest, setSuggest] = useState<{ rowKey: string; active: number } | null>(null)
  // What was loaded, to tell whether anything changed (null while loading).
  const [baseline, setBaseline] = useState<string | null>(() =>
    isNew && !params.get('client') ? serializeDraft(blankForm(profile, kind), stripKeys([newRow()])) : null,
  )

  // Load an existing invoice or quote
  useEffect(() => {
    if (!id) return
    STORE[kind]
      .load(id)
      .then(({ form: f, items: saved }) => {
        const rows = saved.length
          ? saved.map((i) =>
              newRow({
                description: i.description,
                quantity: String(Number(i.quantity)),
                unit_price: String(Number(i.unit_price)),
              }),
            )
          : [newRow()]
        setForm(f)
        setItems(rows)
        setBaseline(serializeDraft(f, stripKeys(rows)))
      })
      .catch((err) => setLoadError(errorMessage(err)))
  }, [id, kind])

  const clients = clientsQ.data ?? []

  // Preselect ?client=<id> for new invoices
  const preselect = isNew ? params.get('client') : null
  useEffect(() => {
    if (!preselect || !clientsQ.data) return
    const c = clientsQ.data.find((x) => x.id === preselect)
    const f = blankForm(profile, kind)
    const next = c ? { ...f, ...clientFields(c), ...clientDefaults(f, c, kind).patch } : f
    setForm((cur) => (cur && !cur.client_id ? next : cur))
    setBaseline(serializeDraft(next, stripKeys([newRow()])))
    // profile is stable for the life of the editor
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preselect, clientsQ.data])

  const draft = useDraftAutosave<FormState, Omit<ItemRow, 'key'>>({
    userId: user?.id ?? 'anon',
    docId: quote ? `quote-${id ?? 'new'}` : id,
    form,
    items: stripKeys(items),
    baseline,
  })

  // Shortcuts (handlers are filled in below, once the form is loaded).
  const keys = useRef<{ save?: () => void; addLine?: () => void }>({})
  useHotkeys([
    { combo: 'mod+s', handler: () => keys.current.save?.() },
    { combo: 'mod+enter', handler: () => keys.current.addLine?.() },
  ])

  const docData: DocData | null = useMemo(() => {
    if (!form) return null
    return {
      ...toDraftFields(form),
      status: quote ? 'draft' : (form.status as InvoiceStatus),
      items: items.map((r) => ({ description: r.description, quantity: num(r.quantity), unit_price: num(r.unit_price) })),
    }
  }, [form, items, quote])

  if (loadError) return <ErrorBox message={loadError} />
  if (!form || !docData) return <EditorSkeleton />

  const totals = computeTotals(docData.items, form.discount_type, num(form.discount_value), num(form.tax_rate))
  const money = (n: number) => formatMoney(n, form.currency)
  const nextNumber = quote
    ? `${profile.quote_prefix}${String(profile.next_quote_number).padStart(4, '0')}`
    : `${profile.invoice_prefix}${String(profile.next_invoice_number).padStart(4, '0')}`
  const termDays = form.due_date ? daysBetween(form.issue_date, form.due_date) : 0

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => (f ? { ...f, [key]: value } : f))
  const setItem = (key: string, patch: Partial<ItemRow>) =>
    setItems((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  function pickClient(c: Client | null) {
    if (!c) {
      setDefaultsNote(null)
      setForm((f) =>
        f ? { ...f, client_id: null, client_name: '', client_company: '', client_email: '', client_phone: '', client_address: '' } : f,
      )
      return
    }
    // A new document or draft takes the client's own currency / tax / due days (only the ones they have).
    const { patch, prev, summary } = isNew || form?.status === 'draft' ? clientDefaults(form!, c, kind) : { patch: {}, prev: {}, summary: '' }
    setDefaultsNote(summary ? { name: c.name, summary, prev } : null)
    setForm((f) => (f ? { ...f, ...clientFields(c), ...patch } : f))
  }

  function undoClientDefaults() {
    if (!defaultsNote) return
    const prev = defaultsNote.prev
    setForm((f) => (f ? { ...f, ...prev } : f))
    setDefaultsNote(null)
  }

  // Suggestions for the line item being typed (matches on the first line).
  function suggestionsFor(row: ItemRow): ItemSuggestion[] {
    const [title, ...rest] = row.description.split('\n')
    const q = title.trim().toLowerCase()
    if (rest.length || q.length < 2 || !itemHistoryQ.data) return []
    return itemHistoryQ.data
      .filter((s) => s.title.toLowerCase().includes(q) && s.description !== row.description)
      .slice(0, 6)
  }

  function pickSuggestion(rowKey: string, s: ItemSuggestion) {
    const rate = s.rates[form!.currency]
    setItem(rowKey, { description: s.description, ...(rate !== undefined && { unit_price: String(rate) }) })
    setSuggest(null)
  }

  function setIssueDate(date: string) {
    // Keep the same payment window when the issue date moves.
    setForm((f) => (f ? { ...f, issue_date: date, due_date: f.due_date && date ? addDaysISO(date, termDays) : f.due_date } : f))
  }

  /** `thenSend`: open the send dialog on the saved document. */
  async function save(nextStatus: FormState['status'], thenSend = false) {
    if (!form) return
    setFormError(null)
    const rows = items.filter((r) => r.description.trim() || num(r.unit_price))
    if (!form.client_name.trim()) return setFormError(`Add who this ${kind} is for (client name).`)
    if (rows.length === 0) return setFormError('Add at least one line item.')
    if (rows.some((r) => !r.description.trim())) return setFormError('Every line item needs a description.')
    if (!form.issue_date) return setFormError('Pick an issue date.')
    if (form.due_date && form.due_date < form.issue_date) {
      return setFormError(`The ${quote ? '“valid until”' : 'due'} date can't be before the ${quote ? 'quote' : 'issue'} date.`)
    }

    setSaving(thenSend ? 'send' : nextStatus)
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
      const savedId = await STORE[kind].save(
        id,
        { ...form, client_id: clientId, status: nextStatus },
        rows.map((r) => ({ description: r.description.trim(), quantity: num(r.quantity), unit_price: num(r.unit_price) })),
      )
      if (isNew) void reloadProfile() // the next auto-number moved on
      draft.finish()
      // A new invoice often comes in a batch: offer the next one straight away.
      toast.success(
        `${quote ? 'Quote' : 'Invoice'} ${isNew ? 'created' : 'saved'}.`,
        isNew ? { action: { label: `New ${kind}`, onClick: () => navigate(`${base}/new`) } } : undefined,
      )
      navigate(`${base}/${savedId}${thenSend ? '?send=1' : ''}`)
    } catch (err) {
      setFormError(errorMessage(err))
    } finally {
      setSaving(null)
    }
  }

  // Editing a declined quote starts a new round: it's a draft again until you send it.
  const isDraft = form.status === 'draft' || form.status === 'declined'

  function addLine() {
    const row = newRow()
    setItems((r) => [...r, row])
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>(`[data-row="${row.key}"] textarea`)?.focus())
  }

  function restoreDraft() {
    const d = draft.restore()
    if (!d) return
    setForm(d.form)
    setItems(d.items.length ? d.items.map((r) => newRow(r)) : [newRow()])
  }

  keys.current = {
    save: () => {
      if (saving) return
      void save(isNew || isDraft ? 'draft' : form.status)
    },
    addLine,
  }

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
          <Button loading={saving === 'send'} disabled={!!saving} onClick={() => save('draft', true)}>
            Save & send…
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
        to={id ? `${base}/${id}` : base}
        className="mb-3 inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-900"
      >
        <ArrowLeft className="size-4" /> {id ? `Back to ${kind}` : quote ? 'Quotes' : 'Invoices'}
      </Link>
      <PageHeader
        title={isNew ? `New ${kind}` : `Edit ${form.number}`}
        description={isNew ? 'Fill in the details. The preview updates as you type.' : undefined}
        actions={<div className="hidden flex-wrap gap-2 sm:flex">{actions}</div>}
      />

      {draft.pending && (
        <div className="mb-6 flex flex-col gap-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-2">
            <History className="size-4 shrink-0" />
            You have unsaved changes from {relativeTime(draft.pending.savedAt)}. Restore them?
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={draft.discard}>Discard</Button>
            <Button size="sm" onClick={restoreDraft}>Restore</Button>
          </div>
        </div>
      )}

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          {/* Client */}
          <Card className="p-5">
            <h2 className="mb-4 font-semibold text-zinc-900">{quote ? 'Prepared for' : 'Bill to'}</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Saved client" className="sm:col-span-2">
                {(fid) => (
                  <Combobox
                    id={fid}
                    items={clients}
                    selected={clients.find((c) => c.id === form.client_id) ?? null}
                    onSelect={pickClient}
                    getKey={(c) => c.id}
                    getLabel={(c) => (c.company ? `${c.name} (${c.company})` : c.name)}
                    matches={(c, q) => [c.name, c.company, c.email].some((v) => v?.toLowerCase().includes(q))}
                    render={(c) => (
                      <span className="block min-w-0">
                        <span className="block truncate font-medium">{c.name}</span>
                        {(c.company || c.email) && (
                          <span className="block truncate text-xs text-zinc-500">{[c.company, c.email].filter(Boolean).join(' · ')}</span>
                        )}
                      </span>
                    )}
                    placeholder={clients.length ? 'Search saved clients, or type a new one below…' : 'No saved clients yet'}
                    clearLabel="New or one-off client"
                  />
                )}
              </Field>
              {defaultsNote && (
                <p className="-mt-2 flex flex-wrap items-center gap-x-2 text-xs text-zinc-500 sm:col-span-2">
                  <span>
                    Using {defaultsNote.name}’s defaults: <span className="text-zinc-700">{defaultsNote.summary}</span>
                  </span>
                  <button type="button" onClick={undoClientDefaults} className="font-medium text-indigo-600 hover:underline">
                    Undo
                  </button>
                </p>
              )}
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
              <Field label={quote ? 'Quote number' : 'Invoice number'} hint={isNew ? 'Leave blank to number automatically.' : undefined}>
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
              <Field label={quote ? 'Date' : 'Issue date'}>
                {(fid) => (
                  <input id={fid} type="date" required value={form.issue_date} onChange={(e) => setIssueDate(e.target.value)} className={inputClass} />
                )}
              </Field>
              <Field
                label={quote ? 'Valid until' : 'Due date'}
                hint={quote ? (form.due_date ? 'The client can accept it up to and including this day.' : 'No end date.') : form.due_date ? undefined : 'Due on receipt.'}
              >
                {(fid) => (
                  <input id={fid} type="date" value={form.due_date} min={form.issue_date}
                    onChange={(e) => set('due_date', e.target.value)} className={inputClass} />
                )}
              </Field>
              <div className="flex flex-wrap gap-1.5 sm:col-span-2">
                {[
                  { label: quote ? 'No end date' : 'On receipt', days: null },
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
                  data-row={row.key}
                  className="grid grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,1fr)_2rem] items-center gap-2 border-b border-zinc-100 pb-4 last:border-0 sm:grid-cols-[minmax(0,1fr)_4.5rem_7.5rem_7rem_2rem] sm:border-0 sm:pb-0"
                >
                  <div className="relative col-span-4 sm:col-span-1">
                    <RichTextarea
                      toolbar={false}
                      aria-label={`Item ${idx + 1} description`}
                      aria-autocomplete="list"
                      value={row.description}
                      rows={Math.min(4, Math.max(1, row.description.split('\n').length))}
                      onValueChange={(v) => {
                        setItem(row.key, { description: v })
                        setSuggest({ rowKey: row.key, active: 0 })
                      }}
                      onBlur={() => setSuggest(null)}
                      onKeyDown={(e) => {
                        if (suggest?.rowKey !== row.key) return
                        const list = suggestionsFor(row)
                        listKeyDown(
                          e,
                          list.length,
                          suggest.active,
                          (i) => setSuggest({ rowKey: row.key, active: i }),
                          () => list[suggest.active] && pickSuggestion(row.key, list[suggest.active]),
                          () => setSuggest(null),
                        )
                      }}
                      placeholder={'e.g. Website redesign\nDetails on the next line (optional)'}
                      className={cx(inputClass, 'resize-none')}
                    />
                    {suggest?.rowKey === row.key && (
                      <SuggestionList
                        items={suggestionsFor(row)}
                        active={suggest.active}
                        onHover={(i) => setSuggest({ rowKey: row.key, active: i })}
                        onPick={(s) => pickSuggestion(row.key, s)}
                        getKey={(s) => s.title}
                        render={(s) => {
                          const rate = s.rates[form.currency]
                          const other = Object.entries(s.rates)[0]
                          return (
                            <span className="flex items-baseline justify-between gap-3">
                              <span className="min-w-0 truncate">{s.title}</span>
                              <span className="shrink-0 text-xs text-zinc-500 tabular-nums">
                                {rate !== undefined ? money(rate) : other ? formatMoney(other[1], other[0]) : ''}
                              </span>
                            </span>
                          )
                        }}
                      />
                    )}
                  </div>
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
              <Button variant="ghost" size="sm" className="text-indigo-600" onClick={addLine} title={`Add line (${MOD_LABEL}+Enter)`}>
                <Plus className="size-4" /> Add line
              </Button>
              <p className="text-xs text-zinc-400">
                Enter adds a detail line (e.g. a project URL). {MOD_LABEL}+B makes selected text bold, {MOD_LABEL}+Enter adds a line.
              </p>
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
            <Field label="Notes" hint={quote ? 'Shown on the quote, e.g. what’s included and what isn’t.' : 'Shown on the invoice, e.g. a thank-you or project summary.'}>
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
            <InvoiceDocument data={docData} profile={profile} mode={kind} />
          </PaperPreview>
        </div>
      </div>

      <Modal open={previewOpen} onClose={() => setPreviewOpen(false)} title="Preview" size="lg">
        <PaperPreview>
          <InvoiceDocument data={docData} profile={profile} mode={kind} />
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

/**
 * The client's own invoice defaults as a form patch: only the fields the client sets, and only where they
 * differ from the form. Due days don't apply to a quote. `prev` holds the replaced values (for Undo); `summary` reads e.g. "MYR · SST 8% · due in 30 days".
 */
function clientDefaults(f: FormState, c: Client, kind: Kind): { patch: Partial<FormState>; prev: Partial<FormState>; summary: string } {
  const patch: Partial<FormState> = {}
  const parts: string[] = []
  if (c.default_currency && c.default_currency !== f.currency) {
    patch.currency = c.default_currency
    parts.push(c.default_currency)
  }
  const rate = c.default_tax_rate === null ? null : String(Number(c.default_tax_rate) || '')
  if ((c.default_tax_label && c.default_tax_label !== f.tax_label) || (rate !== null && rate !== f.tax_rate)) {
    if (c.default_tax_label) patch.tax_label = c.default_tax_label
    if (rate !== null) patch.tax_rate = rate
    parts.push(`${c.default_tax_label ?? f.tax_label} ${Number(rate ?? f.tax_rate) || 0}%`)
  }
  if (c.default_due_days !== null && kind === 'invoice') {
    const due = c.default_due_days > 0 ? addDaysISO(f.issue_date, c.default_due_days) : ''
    if (due !== f.due_date) {
      patch.due_date = due
      parts.push(c.default_due_days > 0 ? `due in ${c.default_due_days} days` : 'due on receipt')
    }
  }
  const prev = Object.fromEntries(Object.keys(patch).map((k) => [k, f[k as keyof FormState]])) as Partial<FormState>
  return { patch, prev, summary: parts.join(' · ') }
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

function EditorSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="grid items-start gap-6 xl:grid-cols-2">
      <div className="space-y-6">
        <Skeleton className="h-7 w-48" />
        {[3, 2, 3].map((n, i) => (
          <Card key={i} className="space-y-3 p-5">
            <Skeleton className="h-4 w-24" />
            {Array.from({ length: n }, (_, j) => <Skeleton key={j} className="h-9 w-full" />)}
          </Card>
        ))}
      </div>
      <Skeleton className="hidden aspect-[1/1.414] w-full xl:block" />
    </div>
  )
}

function stripKeys(rows: ItemRow[]): Omit<ItemRow, 'key'>[] {
  return rows.map(({ description, quantity, unit_price }) => ({ description, quantity, unit_price }))
}

function relativeTime(ms: number): string {
  const mins = Math.round((Date.now() - ms) / 60_000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`
  const days = Math.round(hours / 24)
  return `${days} day${days === 1 ? '' : 's'} ago`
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
