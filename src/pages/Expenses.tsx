import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Camera, Download, FileText, Paperclip, Plus, Search, Trash2, Wallet, X } from 'lucide-react'
import { deleteExpense, deleteReceipt, listClients, listExpenses, receiptUrl, saveExpense, uploadReceipt } from '../lib/api'
import { downloadCsv } from '../lib/csv'
import { allCurrencies, COMMON_CURRENCIES, formatDate, formatMoney, monthTitle, sumByCurrency, todayISO } from '../lib/format'
import { fileToReceipt } from '../lib/image'
import { errorMessage } from '../lib/supabase'
import { round2 } from '../lib/totals'
import { useAsync } from '../lib/useAsync'
import { useHiddenIds, useUndoableDelete } from '../lib/useUndoableDelete'
import type { Client, Expense } from '../lib/types'
import { useLoadedProfile } from '../context/ProfileProvider'
import { useToast } from '../context/ToastProvider'
import { Button, Card, cx, EmptyState, ErrorBox, Field, inputClass, ListSkeleton, Modal, PageHeader } from '../components/ui'

const CATEGORIES = [
  'Software & subscriptions', 'Equipment', 'Subcontractors', 'Travel & transport', 'Meals', 'Marketing', 'Phone & internet',
  'Office & rent', 'Training', 'Fees & charges', 'Taxes & licences', 'Other',
]

const amounts = (list: Expense[]) =>
  sumByCurrency(list.map((e) => ({ currency: e.currency, total: e.amount }))).map(([cur, n]) => formatMoney(n, cur)).join(' + ')

export default function Expenses() {
  const profile = useLoadedProfile()
  const toast = useToast()
  const { data, error, loading, reload } = useAsync(
    () => Promise.all([listExpenses(), listClients()]).then(([expenses, clients]) => ({ expenses, clients })),
    [],
  )
  const hidden = useHiddenIds()
  const undoableDelete = useUndoableDelete()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [editing, setEditing] = useState<Expense | 'new' | null>(null)

  // "Add an expense" from the keyboard shortcut lands here with ?new=1.
  const [params, setParams] = useSearchParams()
  useEffect(() => {
    if (!params.has('new')) return
    setEditing('new')
    setParams({}, { replace: true })
  }, [params, setParams])

  const all = useMemo(() => (data?.expenses ?? []).filter((e) => !hidden.has(e.id)), [data, hidden])
  const clientNames = useMemo(() => new Map((data?.clients ?? []).map((c) => [c.id, c.name])), [data])
  const used = useMemo(() => [...new Set(all.map((e) => e.category))].sort(), [all])
  const needle = query.trim().toLowerCase()
  const shown = all.filter(
    (e) =>
      (!category || e.category === category) &&
      (!needle || [e.vendor, e.note, e.category, e.client_id && clientNames.get(e.client_id)].some((v) => v?.toLowerCase().includes(needle))),
  )
  const months = useMemo(() => {
    const map = new Map<string, Expense[]>()
    for (const e of shown) {
      const key = e.spent_on.slice(0, 7)
      map.set(key, [...(map.get(key) ?? []), e])
    }
    return [...map]
  }, [shown])

  if (loading && !data) return <ListSkeleton />
  if (error) return <ErrorBox message={error} onRetry={reload} />

  const today = todayISO()
  const thisMonth = all.filter((e) => e.spent_on.startsWith(today.slice(0, 7)))
  const thisYear = all.filter((e) => e.spent_on.startsWith(today.slice(0, 4)))
  const zero = formatMoney(0, profile.default_currency)
  const add = (
    <Button onClick={() => setEditing('new')}>
      <Plus className="size-4" /> Add expense
    </Button>
  )

  async function openReceipt(e: Expense) {
    // Opened before the link is ready: browsers block windows that open later.
    const tab = window.open('', '_blank')
    try {
      const url = await receiptUrl(e.receipt_path!)
      if (tab) {
        tab.opener = null
        tab.location.href = url
      } else window.location.href = url
    } catch (err) {
      tab?.close()
      toast.error(errorMessage(err))
    }
  }

  const remove = (e: Expense) => {
    setEditing(null)
    undoableDelete({ ids: [e.id], message: 'Expense deleted.', run: () => deleteExpense(e) })
  }

  const exportCsv = () =>
    downloadCsv(`expenses-${today}.csv`, [
      ['Date', 'Category', 'Paid to', 'Note', 'Client', 'Currency', 'Amount', 'Receipt'],
      ...shown.map((e) => [
        e.spent_on, e.category, e.vendor, e.note, e.client_id ? clientNames.get(e.client_id) : '', e.currency, Number(e.amount), e.receipt_path ? 'Yes' : 'No',
      ]),
    ])

  return (
    <>
      <PageHeader
        title="Expenses"
        description="What your business spends. Insights takes it off your income to show your profit."
        actions={
          <>
            {shown.length > 0 && (
              <Button variant="secondary" onClick={exportCsv}>
                <Download className="size-4" /> Export CSV
              </Button>
            )}
            {add}
          </>
        }
      />

      {all.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Wallet className="size-5" />}
            title="No expenses yet"
            description="Add what you spend on the business, with a photo of the receipt, and see what you really earn."
            action={add}
          />
        </Card>
      ) : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4">
            <Total label="This month" value={amounts(thisMonth) || zero} count={thisMonth.length} />
            <Total label={`In ${today.slice(0, 4)}`} value={amounts(thisYear) || zero} count={thisYear.length} />
          </div>

          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:justify-between">
            <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)} className={cx(inputClass, 'sm:w-60')}>
              <option value="">All categories</option>
              {used.map((c) => <option key={c}>{c}</option>)}
            </select>
            <div className="relative sm:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search expenses…"
                className={cx(inputClass, 'pl-9')} aria-label="Search expenses" data-search />
            </div>
          </div>

          {months.length === 0 ? (
            <Card>
              <EmptyState
                icon={<Search className="size-5" />}
                title="No expenses match"
                description="Try another search or category."
                action={<Button variant="secondary" onClick={() => { setQuery(''); setCategory('') }}>Show all</Button>}
              />
            </Card>
          ) : (
            <div className="space-y-6">
              {months.map(([month, list]) => (
                <section key={month} aria-label={monthTitle(month)}>
                  <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
                    <h2 className="text-sm font-semibold text-zinc-900">{monthTitle(month)}</h2>
                    <p className="text-sm text-zinc-500 tabular-nums">{amounts(list)}</p>
                  </div>
                  <Card className="overflow-hidden">
                    <ul className="divide-y divide-zinc-100">
                      {list.map((e) => (
                        <ExpenseRow key={e.id} expense={e} client={e.client_id ? clientNames.get(e.client_id) : undefined}
                          onOpen={() => setEditing(e)} onReceipt={() => void openReceipt(e)} />
                      ))}
                    </ul>
                  </Card>
                </section>
              ))}
            </div>
          )}
        </>
      )}

      {editing && (
        <ExpenseModal
          key={editing === 'new' ? 'new' : editing.id}
          expense={editing === 'new' ? null : editing}
          past={all}
          clients={data?.clients ?? []}
          onClose={() => setEditing(null)}
          onDelete={remove}
          onReceipt={(e) => void openReceipt(e)}
          onSaved={(added) => {
            setEditing(null)
            reload()
            // Receipts tend to come in a pile: offer the next one straight away.
            toast.success(added ? 'Expense added.' : 'Expense saved.', added ? { action: { label: 'Add another', onClick: () => setEditing('new') } } : undefined)
          }}
        />
      )}
    </>
  )
}

function Total({ label, value, count }: { label: string; value: string; count: number }) {
  return (
    <Card className="p-4 sm:p-5">
      <p className="text-sm font-medium text-zinc-500">{label}</p>
      <p className="mt-2 text-xl font-semibold tracking-tight break-words text-zinc-900 sm:text-2xl">{value}</p>
      <p className="mt-1 text-xs text-zinc-500">{count} expense{count === 1 ? '' : 's'}</p>
    </Card>
  )
}

function ExpenseRow({
  expense: e,
  client,
  onOpen,
  onReceipt,
}: {
  expense: Expense
  client?: string
  onOpen: () => void
  onReceipt: () => void
}) {
  const title = e.vendor || e.note || e.category
  const details = [formatDate(e.spent_on), title !== e.category && e.category, client && `for ${client}`, e.note !== title && e.note]
  return (
    <li className="relative flex items-center gap-3 px-4 py-3 hover:bg-zinc-50 sm:px-5">
      <div className="min-w-0 flex-1">
        <button type="button" onClick={onOpen} className="block max-w-full truncate text-left font-medium text-zinc-900 after:absolute after:inset-0">
          {title}
        </button>
        <p className="mt-0.5 truncate text-xs text-zinc-500">{details.filter(Boolean).join(' · ')}</p>
      </div>
      {e.receipt_path && (
        <button type="button" onClick={onReceipt} title="Open the receipt" aria-label={`Open the receipt for ${title}`}
          className="relative z-10 flex size-9 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 pointer-coarse:size-11">
          <Paperclip className="size-4" />
        </button>
      )}
      <p className="shrink-0 font-medium whitespace-nowrap text-zinc-900 tabular-nums">{formatMoney(e.amount, e.currency)}</p>
    </li>
  )
}

function ExpenseModal({
  expense,
  past,
  clients,
  onClose,
  onDelete,
  onReceipt,
  onSaved,
}: {
  expense: Expense | null
  /** For suggestions: who you paid before, and its category. */
  past: Expense[]
  clients: Client[]
  onClose: () => void
  onDelete: (e: Expense) => void
  onReceipt: (e: Expense) => void
  onSaved: (added: boolean) => void
}) {
  const profile = useLoadedProfile()
  const [form, setForm] = useState(() => ({
    amount: expense ? Number(expense.amount).toFixed(2) : '',
    currency: expense?.currency ?? profile.default_currency,
    spent_on: expense?.spent_on ?? todayISO(),
    category: expense?.category ?? '',
    vendor: expense?.vendor ?? '',
    note: expense?.note ?? '',
    client_id: expense?.client_id ?? '',
  }))
  const [file, setFile] = useState<Blob | null>(null)
  const [fileName, setFileName] = useState('')
  const [keepReceipt, setKeepReceipt] = useState(!!expense?.receipt_path)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'file' | 'save' | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }))
  const categories = CATEGORIES.includes(form.category) || !form.category ? CATEGORIES : [form.category, ...CATEGORIES]
  const vendors = useMemo(() => [...new Set(past.map((e) => e.vendor).filter((v): v is string => !!v))].slice(0, 100), [past])

  async function pick(picked: File | undefined) {
    if (input.current) input.current.value = ''
    if (!picked) return
    setBusy('file')
    setError(null)
    try {
      setFile(await fileToReceipt(picked))
      setFileName(picked.name)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  async function save() {
    const amount = round2(Number(form.amount.replace(/,/g, '')) || 0)
    if (amount <= 0) return setError('Enter the amount you paid.')
    if (!form.spent_on) return setError('Pick the date you paid.')
    if (!form.category) return setError('Pick a category.')
    setBusy('save')
    setError(null)
    const before = expense?.receipt_path ?? null
    let uploaded: string | null = null
    try {
      if (file) uploaded = await uploadReceipt(profile.user_id, file)
      await saveExpense({
        id: expense?.id,
        spent_on: form.spent_on,
        amount,
        currency: form.currency,
        category: form.category,
        vendor: form.vendor.trim() || null,
        note: form.note.trim() || null,
        client_id: form.client_id || null,
        receipt_path: uploaded ?? (keepReceipt ? before : null),
      })
      if (before && (uploaded || !keepReceipt)) void deleteReceipt(before)
      onSaved(!expense)
    } catch (err) {
      if (uploaded) void deleteReceipt(uploaded)
      setError(errorMessage(err))
      setBusy(null)
    }
  }

  return (
    <Modal
      open
      onClose={() => busy !== 'save' && onClose()}
      title={expense ? 'Edit expense' : 'Add expense'}
      footer={
        <>
          {expense && (
            <Button variant="ghost" className="mr-auto text-red-600" disabled={busy === 'save'} onClick={() => onDelete(expense)}>
              <Trash2 className="size-4" /> Delete
            </Button>
          )}
          <Button variant="secondary" disabled={busy === 'save'} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="expense-form" loading={busy === 'save'} disabled={busy === 'file'}>{expense ? 'Save' : 'Add expense'}</Button>
        </>
      }
    >
      <form
        id="expense-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <div className="grid grid-cols-[1fr_7rem] gap-3">
          <Field label="Amount">
            {(id) => (
              <input id={id} autoFocus={!expense} inputMode="decimal" value={form.amount} placeholder="0.00"
                onChange={(e) => set({ amount: e.target.value })} className={inputClass} />
            )}
          </Field>
          <Field label="Currency">
            {(id) => (
              <select id={id} value={form.currency} onChange={(e) => set({ currency: e.target.value })} className={inputClass}>
                {[...new Set([profile.default_currency, form.currency, ...COMMON_CURRENCIES, ...allCurrencies()])].map((c) => <option key={c}>{c}</option>)}
              </select>
            )}
          </Field>
        </div>
        {form.currency !== profile.default_currency && (
          <p className="text-xs text-amber-800">
            Kept apart from your {profile.default_currency} figures. To count it in your {profile.default_currency} profit, enter what your bank charged in{' '}
            {profile.default_currency}.
          </p>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Paid to">
            {(id) => (
              <>
                <input id={id} list="expense-vendors" maxLength={200} value={form.vendor} placeholder="e.g. Adobe"
                  onChange={(e) => {
                    const vendor = e.target.value
                    // Someone you've paid before: same category as last time.
                    const last = !form.category && past.find((p) => p.vendor?.toLowerCase() === vendor.trim().toLowerCase())
                    set({ vendor, ...(last ? { category: last.category } : {}) })
                  }}
                  className={inputClass} />
                <datalist id="expense-vendors">{vendors.map((v) => <option key={v} value={v} />)}</datalist>
              </>
            )}
          </Field>
          <Field label="Date">
            {(id) => <input id={id} type="date" value={form.spent_on} onChange={(e) => set({ spent_on: e.target.value })} className={inputClass} />}
          </Field>
          <Field label="Category">
            {(id) => (
              <select id={id} value={form.category} onChange={(e) => set({ category: e.target.value })} className={inputClass}>
                <option value="" disabled>Choose…</option>
                {categories.map((c) => <option key={c}>{c}</option>)}
              </select>
            )}
          </Field>
          <Field label="For a client (optional)">
            {(id) => (
              <select id={id} value={form.client_id} onChange={(e) => set({ client_id: e.target.value })} className={inputClass}>
                <option value="">No</option>
                {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
          </Field>
        </div>
        <Field label="Note (optional)">
          {(id) => <input id={id} maxLength={1000} value={form.note} onChange={(e) => set({ note: e.target.value })} className={inputClass} />}
        </Field>

        <div>
          <p className="mb-1.5 text-sm font-medium text-zinc-700">Receipt</p>
          {file || keepReceipt ? (
            <div className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm ring-1 ring-zinc-200">
              <FileText className="size-4 shrink-0 text-zinc-400" />
              {file ? (
                <span className="min-w-0 flex-1 truncate text-zinc-700">{fileName}</span>
              ) : (
                <span className="flex-1">
                  <button type="button" className="font-medium text-indigo-600 hover:text-indigo-500" onClick={() => expense && onReceipt(expense)}>
                    Open receipt
                  </button>
                </span>
              )}
              <Button type="button" variant="ghost" size="sm" onClick={() => input.current?.click()}>Replace</Button>
              <Button type="button" variant="ghost" size="sm" aria-label="Remove receipt" title="Remove receipt"
                onClick={() => { setFile(null); setKeepReceipt(false) }}>
                <X className="size-4" />
              </Button>
            </div>
          ) : (
            <Button type="button" variant="secondary" className="w-full" loading={busy === 'file'} onClick={() => input.current?.click()}>
              <Camera className="size-4" /> Add a photo or PDF
            </Button>
          )}
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" hidden onChange={(e) => void pick(e.target.files?.[0])} />
          <p className="mt-1.5 text-xs text-zinc-500">Only you can open it. PDFs up to 2 MB.</p>
        </div>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </form>
    </Modal>
  )
}
