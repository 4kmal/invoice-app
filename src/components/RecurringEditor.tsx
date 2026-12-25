import { useEffect, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { listClients, saveRecurring } from '../lib/api'
import { allCurrencies, COMMON_CURRENCIES, currencyName, formatDate, formatMoney, todayISO } from '../lib/format'
import { dueDateFor, fillTokens, nextRunOnOrAfter } from '../lib/recurring'
import { errorMessage } from '../lib/supabase'
import { computeTotals, lineAmount } from '../lib/totals'
import type { Client, DiscountType, DueMode, RecurringInput, RecurringTemplate } from '../lib/types'
import { useToast } from '../context/ToastProvider'
import { Button, cx, ErrorBox, Field, inputClass, Modal, RichTextarea } from './ui'

interface Row {
  key: string
  description: string
  quantity: string
  unit_price: string
}
let seq = 0
const row = (r?: Partial<Row>): Row => ({ key: `r${++seq}`, description: '', quantity: '1', unit_price: '', ...r })
const num = (s: string) => {
  const n = Number(String(s).replace(/,/g, ''))
  return Number.isFinite(n) ? n : 0
}

/** Create or edit a recurring invoice template. */
export function RecurringEditor({
  open,
  initial,
  onClose,
  onSaved,
}: {
  open: boolean
  initial: RecurringInput | null
  onClose: () => void
  onSaved: (t: RecurringTemplate) => void
}) {
  const toast = useToast()
  const today = todayISO()
  const [form, setForm] = useState<RecurringInput | null>(null)
  const [rows, setRows] = useState<Row[]>([])
  const [clients, setClients] = useState<Client[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Reset whenever the modal opens with a (new) template.
  useEffect(() => {
    if (!open || !initial) return
    setForm(initial)
    setRows(
      initial.items.length
        ? initial.items.map((i) => row({ description: i.description, quantity: String(i.quantity), unit_price: String(i.unit_price) }))
        : [row()],
    )
    setError(null)
    listClients().then(setClients).catch(() => setClients([]))
  }, [open, initial])

  if (!form) return null
  const set = <K extends keyof RecurringInput>(k: K, v: RecurringInput[K]) => setForm((f) => (f ? { ...f, [k]: v } : f))
  const setRow = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  const items = rows.map((r) => ({ description: r.description, quantity: num(r.quantity), unit_price: num(r.unit_price) }))
  const totals = computeTotals(items, form.discount_type, Number(form.discount_value) || 0, Number(form.tax_rate) || 0)
  const due = dueDateFor(form.next_run_date, form.due_mode, form.due_days)
  const currencies = [...new Set([form.currency, ...COMMON_CURRENCIES, ...allCurrencies()])]

  function pickClient(id: string) {
    const c = clients.find((x) => x.id === id)
    setForm((f) =>
      f
        ? c
          ? { ...f, client_id: c.id, client_name: c.name, client_company: c.company, client_email: c.email, client_phone: c.phone, client_address: c.address }
          : { ...f, client_id: null }
        : f,
    )
  }

  function changeDay(day: number) {
    // Keep the next run aligned with the new day, never in the past.
    setForm((f) => (f ? { ...f, day_of_month: day, next_run_date: nextRunOnOrAfter(today, day) } : f))
  }

  async function save() {
    if (!form) return
    setError(null)
    const clean = rows.filter((r) => r.description.trim() || num(r.unit_price))
    if (!form.client_name.trim()) return setError('Add who these invoices are for.')
    if (clean.length === 0) return setError('Add at least one line item.')
    if (clean.some((r) => !r.description.trim())) return setError('Every line item needs a description.')
    if (form.active && form.next_run_date < today) return setError('The next invoice date can’t be in the past.')
    if (form.auto_send && form.email_client && !form.client_email?.trim()) return setError('Add the client’s email address, or choose not to email them.')
    setSaving(true)
    try {
      const saved = await saveRecurring({
        ...form,
        tax_rate: Math.min(Math.max(Number(form.tax_rate) || 0, 0), 100),
        discount_value: Math.max(Number(form.discount_value) || 0, 0),
        due_days: Math.min(Math.max(Math.round(Number(form.due_days) || 0), 0), 365),
        items: clean.map((r) => ({ description: r.description.trim(), quantity: num(r.quantity), unit_price: num(r.unit_price) })),
      })
      toast.success(form.id ? 'Recurring invoice updated.' : 'Recurring invoice scheduled.')
      onSaved(saved)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={form.id ? 'Edit recurring invoice' : 'New recurring invoice'}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button loading={saving} onClick={save}>{form.id ? 'Save changes' : 'Schedule'}</Button>
        </>
      }
    >
      <div className="space-y-6">
        {/* Schedule first: it's what this dialog is about */}
        <section>
          <h3 className="mb-3 text-sm font-semibold text-zinc-900">Schedule</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name (optional)" className="sm:col-span-2">
              {(id) => <input id={id} value={form.name ?? ''} onChange={(e) => set('name', e.target.value)} className={inputClass} placeholder="e.g. KrackedDevs monthly retainer" />}
            </Field>
            <Field label="Create an invoice every month on">
              {(id) => (
                <select id={id} value={form.day_of_month} onChange={(e) => changeDay(Number(e.target.value))} className={inputClass}>
                  {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>the {d}{d === 1 || d === 21 ? 'st' : d === 2 || d === 22 ? 'nd' : d === 3 || d === 23 ? 'rd' : 'th'}</option>)}
                  <option value={0}>the last day</option>
                </select>
              )}
            </Field>
            <Field label="Next invoice date">
              {(id) => <input id={id} type="date" min={today} value={form.next_run_date} onChange={(e) => set('next_run_date', e.target.value)} className={inputClass} />}
            </Field>
            <Field label="Payment due">
              {(id) => (
                <select id={id} value={form.due_mode} onChange={(e) => set('due_mode', e.target.value as DueMode)} className={inputClass}>
                  <option value="end_of_month">End of that month</option>
                  <option value="days">A number of days later</option>
                  <option value="on_receipt">On receipt</option>
                </select>
              )}
            </Field>
            {form.due_mode === 'days' ? (
              <Field label="Days to pay">
                {(id) => <input id={id} type="number" min={0} max={365} value={form.due_days} onChange={(e) => set('due_days', e.target.value as unknown as number)} className={inputClass} />}
              </Field>
            ) : <div className="hidden sm:block" />}
            <fieldset className="sm:col-span-2">
              <legend className="mb-1.5 text-sm font-medium text-zinc-700">When it's created</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {[
                  { send: true, email: true, title: 'Email it to the client', sub: 'Sent for you, with a link to view it.' },
                  { send: true, email: false, title: 'Mark as sent', sub: 'Counts as unpaid. You send it yourself.' },
                  { send: false, email: false, title: 'Save as draft', sub: 'You review it before sending.' },
                ].map((o) => {
                  const on = form.auto_send === o.send && (form.auto_send && form.email_client) === o.email
                  return (
                    <label key={o.title} className={cx('flex cursor-pointer gap-2.5 rounded-lg p-3 ring-1', on ? 'bg-indigo-50/50 ring-2 ring-indigo-600' : 'ring-zinc-200')}>
                      <input type="radio" name="auto_send" checked={on} className="mt-0.5 size-4 shrink-0 text-indigo-600"
                        onChange={() => setForm((f) => (f ? { ...f, auto_send: o.send, email_client: o.email } : f))} />
                      <span className="text-sm">
                        <span className="font-medium text-zinc-900">{o.title}</span>
                        <span className="block text-xs text-zinc-500">{o.sub}</span>
                      </span>
                    </label>
                  )
                })}
              </div>
            </fieldset>
          </div>
        </section>

        {/* Client */}
        <section>
          <h3 className="mb-3 text-sm font-semibold text-zinc-900">Bill to</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Saved client" className="sm:col-span-2">
              {(id) => (
                <select id={id} value={form.client_id ?? ''} onChange={(e) => pickClient(e.target.value)} className={inputClass}>
                  <option value="">One-off (not in address book)</option>
                  {clients.map((c) => <option key={c.id} value={c.id}>{c.name}{c.company ? ` (${c.company})` : ''}</option>)}
                </select>
              )}
            </Field>
            <Field label="Client name">
              {(id) => <input id={id} value={form.client_name} onChange={(e) => set('client_name', e.target.value)} className={inputClass} />}
            </Field>
            <Field label="Company">
              {(id) => <input id={id} value={form.client_company ?? ''} onChange={(e) => set('client_company', e.target.value)} className={inputClass} />}
            </Field>
            <Field label="Email">
              {(id) => <input id={id} type="email" value={form.client_email ?? ''} onChange={(e) => set('client_email', e.target.value)} className={inputClass} />}
            </Field>
            <Field label="Phone">
              {(id) => <input id={id} type="tel" value={form.client_phone ?? ''} onChange={(e) => set('client_phone', e.target.value)} className={inputClass} />}
            </Field>
            <Field label="Address" className="sm:col-span-2">
              {(id) => <textarea id={id} rows={2} value={form.client_address ?? ''} onChange={(e) => set('client_address', e.target.value)} className={inputClass} />}
            </Field>
          </div>
        </section>

        {/* Items */}
        <section>
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-zinc-900">Line items</h3>
            <p className="text-xs text-zinc-500">
              Tip: <code className="rounded bg-zinc-100 px-1">{'{month}'}</code> and <code className="rounded bg-zinc-100 px-1">{'{year}'}</code> become e.g. “{fillTokens('{month} {year}', form.next_run_date)}”.
            </p>
          </div>
          <div className="space-y-3">
            {rows.map((r, idx) => (
              <div key={r.key} className="grid grid-cols-[4rem_minmax(0,1fr)_minmax(0,1fr)_2rem] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_4rem_7rem_6.5rem_2rem]">
                <RichTextarea
                  toolbar={false}
                  aria-label={`Item ${idx + 1} description`}
                  value={r.description}
                  rows={Math.min(3, Math.max(1, r.description.split('\n').length))}
                  onValueChange={(v) => setRow(r.key, { description: v })}
                  placeholder={'e.g. Web development – {month} {year}'}
                  className={cx(inputClass, 'col-span-4 resize-none sm:col-span-1')}
                />
                <input aria-label={`Item ${idx + 1} quantity`} inputMode="decimal" value={r.quantity} onChange={(e) => setRow(r.key, { quantity: e.target.value })} className={cx(inputClass, 'text-right')} />
                <input aria-label={`Item ${idx + 1} rate`} inputMode="decimal" value={r.unit_price} onChange={(e) => setRow(r.key, { unit_price: e.target.value })} placeholder="0.00" className={cx(inputClass, 'text-right')} />
                <p className="truncate text-right text-sm font-medium text-zinc-900 tabular-nums">{formatMoney(lineAmount({ quantity: num(r.quantity), unit_price: num(r.unit_price) }), form.currency)}</p>
                <button type="button" onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((x) => x.key !== r.key) : [row()]))}
                  className="flex size-8 items-center justify-center rounded-md text-zinc-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remove item ${idx + 1}`}>
                  <Trash2 className="size-4" />
                </button>
              </div>
            ))}
          </div>
          <Button variant="ghost" size="sm" className="mt-2 text-indigo-600" onClick={() => setRows((rs) => [...rs, row()])}>
            <Plus className="size-4" /> Add line
          </Button>

          <div className="mt-4 grid gap-4 sm:grid-cols-4">
            <Field label="Currency">
              {(id) => (
                <select id={id} value={form.currency} onChange={(e) => set('currency', e.target.value)} className={inputClass}>
                  {currencies.map((c) => <option key={c} value={c}>{c} – {currencyName(c)}</option>)}
                </select>
              )}
            </Field>
            <Field label="Tax name">
              {(id) => <input id={id} value={form.tax_label} onChange={(e) => set('tax_label', e.target.value)} className={inputClass} />}
            </Field>
            <Field label="Tax %">
              {(id) => <input id={id} inputMode="decimal" value={form.tax_rate} onChange={(e) => set('tax_rate', e.target.value as unknown as number)} className={inputClass} />}
            </Field>
            <Field label="Discount">
              {(id) => (
                <div className="grid grid-cols-[minmax(0,1fr)_4.5rem] gap-1">
                  <input id={id} inputMode="decimal" value={form.discount_value} onChange={(e) => set('discount_value', e.target.value as unknown as number)} className={inputClass} />
                  <select aria-label="Discount type" value={form.discount_type} onChange={(e) => set('discount_type', e.target.value as DiscountType)} className={cx(inputClass, 'px-2')}>
                    <option value="percent">%</option>
                    <option value="amount">{form.currency}</option>
                  </select>
                </div>
              )}
            </Field>
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-2">
          <Field label="Notes">
            {(id) => <RichTextarea id={id} rows={2} value={form.notes ?? ''} onValueChange={(v) => set('notes', v)} className={inputClass} />}
          </Field>
          <Field label="Terms">
            {(id) => <RichTextarea id={id} rows={2} value={form.terms ?? ''} onValueChange={(v) => set('terms', v)} className={inputClass} />}
          </Field>
        </section>

        <div className="rounded-lg bg-zinc-50 p-3 text-sm text-zinc-700">
          Next invoice: <strong className="text-zinc-900">{formatMoney(totals.total, form.currency)}</strong> on{' '}
          <strong className="text-zinc-900">{formatDate(form.next_run_date)}</strong>
          {due ? <>, due {formatDate(due)}</> : ', due on receipt'}
          {!form.auto_send ? ' · saved as a draft' : form.email_client ? ` · emailed to ${form.client_email?.trim() || 'the client'}` : ' · marked as sent'}.
        </div>

        {error && <ErrorBox message={error} />}
      </div>
    </Modal>
  )
}
