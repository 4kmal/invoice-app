import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Clock, Crown, FilePlus2, Mail, Moon, Pencil, Phone, Search, Trash2, UserPlus, Users, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { deleteClient, listClients, listInvoices, saveClient } from '../lib/api'
import { clientHealth } from '../lib/analytics'
import {
  allCurrencies, COMMON_CURRENCIES, currencyName, formatMoney, formatMoneyWhole, relativeDays, sumOwedByCurrency, todayISO,
} from '../lib/format'
import { VIZ } from '../lib/viz'
import { useLoadedProfile } from '../context/ProfileProvider'
import { errorMessage } from '../lib/supabase'
import { useAsync } from '../lib/useAsync'
import type { Client, ClientInput } from '../lib/types'
import { useToast } from '../context/ToastProvider'
import { useHiddenIds, useUndoableDelete } from '../lib/useUndoableDelete'
import {
  Button, buttonClass, Card, cx, EmptyState, ErrorBox, Field, inputClass, ListSkeleton, Modal, PageHeader,
} from '../components/ui'

type ClientSort = 'name' | 'value' | 'recent'
const CLIENT_SORT_KEY = 'clients-sort'
function readClientSort(): ClientSort {
  try {
    const v = localStorage.getItem(CLIENT_SORT_KEY)
    return v === 'value' || v === 'recent' ? v : 'name'
  } catch {
    return 'name'
  }
}

const EMPTY: ClientInput = {
  name: '', company: '', email: '', phone: '', address: '', notes: '',
  default_currency: null, default_tax_label: null, default_tax_rate: null, default_due_days: null,
}

/** '' → null, otherwise a number (invalid input → null). */
const optNumber = (s: string): number | null => {
  if (!s.trim()) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

export default function Clients() {
  const toast = useToast()
  const profile = useLoadedProfile()
  const { data, setData, error, loading, reload } = useAsync(
    () => Promise.all([listClients(), listInvoices()]).then(([clients, invoices]) => ({ clients, invoices })),
    [],
  )
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<ClientInput | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [rateText, setRateText] = useState('') // raw text, so "7." can be typed on the way to "7.5"
  const [sortBy, setSortBy] = useState<ClientSort>(() => readClientSort())
  const hidden = useHiddenIds()
  const undoableDelete = useUndoableDelete()

  const clients = useMemo(() => (data?.clients ?? []).filter((c) => !hidden.has(c.id)), [data, hidden])
  const invoices = data?.invoices ?? []

  const stats = useMemo(() => {
    const map = new Map<string, { count: number; outstanding: [string, number][] }>()
    for (const c of clients) {
      const mine = invoices.filter((i) => i.client_id === c.id)
      map.set(c.id, { count: mine.length, outstanding: sumOwedByCurrency(mine.filter((i) => i.status === 'unpaid')) })
    }
    return map
  }, [clients, invoices])

  // Lifetime value, payment habit and badges, in the default currency.
  const currency = profile.default_currency
  const health = useMemo(() => clientHealth(clients, invoices, todayISO(), currency), [clients, invoices, currency])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const rows = q ? clients.filter((c) => [c.name, c.company, c.email].some((v) => v?.toLowerCase().includes(q))) : clients
    const byName = (a: Client, b: Client) => a.name.localeCompare(b.name)
    if (sortBy === 'value')
      return [...rows].sort((a, b) => (health.get(b.id)?.lifetimeReceived ?? 0) - (health.get(a.id)?.lifetimeReceived ?? 0) || byName(a, b))
    if (sortBy === 'recent')
      return [...rows].sort((a, b) => (health.get(b.id)?.lastInvoiced ?? '').localeCompare(health.get(a.id)?.lastInvoiced ?? '') || byName(a, b))
    return [...rows].sort(byName)
  }, [clients, query, sortBy, health])

  function changeSort(next: ClientSort) {
    setSortBy(next)
    try {
      localStorage.setItem(CLIENT_SORT_KEY, next)
    } catch {
      /* storage unavailable */
    }
  }

  function remove(c: Client) {
    undoableDelete({
      ids: [c.id],
      message: `${c.name} removed.`,
      run: async () => {
        await deleteClient(c.id)
        setData((d) => (d ? { ...d, clients: d.clients.filter((x) => x.id !== c.id) } : d))
      },
    })
  }

  async function submit() {
    if (!editing) return
    if (!editing.name.trim()) return setFormError('Name is required.')
    setSaving(true)
    setFormError(null)
    try {
      const saved = await saveClient(editing)
      setData((d) => {
        if (!d) return d
        const others = d.clients.filter((c) => c.id !== saved.id)
        return { ...d, clients: [...others, saved].sort((a, b) => a.name.localeCompare(b.name)) }
      })
      toast.success(editing.id ? 'Client updated.' : 'Client added.')
      setEditing(null)
    } catch (err) {
      setFormError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const open = (c?: Client) => {
    setFormError(null)
    setRateText(c?.default_tax_rate === null || c?.default_tax_rate === undefined ? '' : String(Number(c.default_tax_rate)))
    setEditing(
      c
        ? {
            id: c.id, name: c.name, company: c.company, email: c.email, phone: c.phone, address: c.address, notes: c.notes,
            default_currency: c.default_currency, default_tax_label: c.default_tax_label,
            default_tax_rate: c.default_tax_rate, default_due_days: c.default_due_days,
          }
        : { ...EMPTY },
    )
  }
  const setField = <K extends keyof ClientInput>(k: K, v: ClientInput[K]) => setEditing((e) => (e ? { ...e, [k]: v } : e))

  if (loading && !data) return <ListSkeleton />
  if (error) return <ErrorBox message={error} onRetry={reload} />

  return (
    <>
      <PageHeader
        title="Clients"
        description="Your address book. Pick a client when creating an invoice."
        actions={
          <Button onClick={() => open()}>
            <UserPlus className="size-4" /> Add client
          </Button>
        }
      />

      {clients.length > 0 && (
        <div className="mb-4 flex gap-2">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search clients…"
              className={cx(inputClass, 'pl-9')} aria-label="Search clients" data-search />
          </div>
          <select aria-label="Sort clients" value={sortBy} onChange={(e) => changeSort(e.target.value as ClientSort)}
            className={cx(inputClass, 'w-auto! shrink-0')}>
            <option value="name">Name A–Z</option>
            <option value="value">Lifetime value</option>
            <option value="recent">Last invoiced</option>
          </select>
        </div>
      )}

      {clients.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Users className="size-5" />}
            title="No clients yet"
            description="Add the people and companies you work with, or save them straight from a new invoice."
            action={<Button onClick={() => open()}><UserPlus className="size-4" /> Add client</Button>}
          />
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Search className="size-5" />}
            title={`No clients match “${query.trim()}”`}
            description="Check the spelling, or search by name, company or email."
            action={<Button variant="secondary" onClick={() => setQuery('')}><X className="size-4" /> Clear search</Button>}
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((c) => {
            const st = stats.get(c.id)
            const h = health.get(c.id)
            return (
              <Card key={c.id} className="flex flex-col p-5">
                <div className="flex items-start gap-3">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-sm font-semibold text-indigo-700">
                    {initials(c.name)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-zinc-900">{c.name}</p>
                    {c.company && <p className="truncate text-sm text-zinc-500">{c.company}</p>}
                    {h && (h.top || h.paysLate || h.dormant) && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {h.top && (
                          <HealthBadge icon={<Crown className="size-3" style={{ color: VIZ.series1 }} />} label="Top client" />
                        )}
                        {h.paysLate && (
                          <HealthBadge
                            icon={<Clock className="size-3" style={{ color: VIZ.status.serious }} />}
                            label={`Pays late · ${h.avgDaysLate} days`}
                          />
                        )}
                        {h.dormant && <HealthBadge icon={<Moon className="size-3 text-zinc-400" />} label="Dormant" />}
                      </div>
                    )}
                  </div>
                  <div className="flex">
                    <button onClick={() => open(c)} className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700" aria-label={`Edit ${c.name}`}>
                      <Pencil className="size-4" />
                    </button>
                    <button onClick={() => remove(c)} className="rounded-md p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600" aria-label={`Delete ${c.name}`}>
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </div>
                <div className="mt-3 space-y-1 text-sm text-zinc-600">
                  {c.email && (
                    <a href={`mailto:${c.email}`} className="flex items-center gap-2 truncate hover:text-indigo-600">
                      <Mail className="size-3.5 shrink-0 text-zinc-400" /> {c.email}
                    </a>
                  )}
                  {c.phone && (
                    <a href={`tel:${c.phone}`} className="flex items-center gap-2 hover:text-indigo-600">
                      <Phone className="size-3.5 shrink-0 text-zinc-400" /> {c.phone}
                    </a>
                  )}
                </div>
                {h && h.invoiceCount > 0 && (
                  <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg bg-zinc-50 px-3 py-2.5 text-xs">
                    <div>
                      <dt className="text-zinc-500">Received (lifetime)</dt>
                      <dd className="font-medium text-zinc-900">{formatMoneyWhole(h.lifetimeReceived, currency)}</dd>
                    </div>
                    <div>
                      <dt className="text-zinc-500">Last invoiced</dt>
                      <dd className="font-medium text-zinc-900">{h.lastInvoiced ? relativeDays(h.lastInvoiced) : '—'}</dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-zinc-500">Payment habit</dt>
                      <dd className="font-medium text-zinc-900">
                        {h.avgDaysLate === null
                          ? 'No payments yet'
                          : h.avgDaysLate > 0
                            ? `Pays ${h.avgDaysLate} days late on average`
                            : h.avgDaysLate < 0
                              ? `Pays ${Math.abs(h.avgDaysLate)} days early on average`
                              : 'Pays on time'}
                      </dd>
                    </div>
                  </dl>
                )}
                <div className="mt-4 flex items-end justify-between gap-2 border-t border-zinc-100 pt-3">
                  <Link to={`/invoices?client=${c.id}`} className="text-sm text-zinc-500 hover:text-indigo-600">
                    {st?.count ?? 0} invoice{st?.count === 1 ? '' : 's'}
                    {st?.outstanding.length ? (
                      <span className="block font-medium text-amber-700">
                        {st.outstanding.map(([cur, amt]) => formatMoney(amt, cur)).join(' + ')} unpaid
                      </span>
                    ) : null}
                  </Link>
                  <span className="flex gap-1">
                    <Link to={`/quotes/new?client=${c.id}`} className={buttonClass('ghost', 'sm')}>Quote</Link>
                    <Link to={`/invoices/new?client=${c.id}`} className={buttonClass('secondary', 'sm')}>
                      <FilePlus2 className="size-3.5" /> Invoice
                    </Link>
                  </span>
                </div>
              </Card>
            )
          })}
          {filtered.length === 0 && <p className="text-sm text-zinc-500">No clients match “{query}”.</p>}
        </div>
      )}

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing?.id ? 'Edit client' : 'Add client'}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
            <Button loading={saving} onClick={submit}>{editing?.id ? 'Save changes' : 'Add client'}</Button>
          </>
        }
      >
        {editing && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void submit()
            }}
            className="grid gap-4 sm:grid-cols-2"
          >
            <Field label="Name">
              {(id) => <input id={id} autoFocus value={editing.name} onChange={(e) => setField('name', e.target.value)} className={inputClass} />}
            </Field>
            <Field label="Company">
              {(id) => <input id={id} value={editing.company ?? ''} onChange={(e) => setField('company', e.target.value)} className={inputClass} />}
            </Field>
            <Field label="Email">
              {(id) => <input id={id} type="email" value={editing.email ?? ''} onChange={(e) => setField('email', e.target.value)} className={inputClass} />}
            </Field>
            <Field label="Phone">
              {(id) => <input id={id} type="tel" value={editing.phone ?? ''} onChange={(e) => setField('phone', e.target.value)} className={inputClass} />}
            </Field>
            <Field label="Address" className="sm:col-span-2">
              {(id) => <textarea id={id} rows={3} value={editing.address ?? ''} onChange={(e) => setField('address', e.target.value)} className={inputClass} />}
            </Field>
            <Field label="Private notes" hint="Only you see these." className="sm:col-span-2">
              {(id) => <textarea id={id} rows={2} value={editing.notes ?? ''} onChange={(e) => setField('notes', e.target.value)} className={inputClass} />}
            </Field>
            <details
              className="rounded-lg ring-1 ring-zinc-200 sm:col-span-2"
              open={hasDefaults(editing)}
            >
              <summary className="cursor-pointer px-3 py-2.5 text-sm font-medium text-zinc-700 select-none">
                Invoice defaults <span className="font-normal text-zinc-500">(optional)</span>
              </summary>
              <div className="grid gap-4 border-t border-zinc-100 p-3 sm:grid-cols-2">
                <p className="text-xs text-zinc-500 sm:col-span-2">
                  Used when you pick this client on a new invoice. Leave blank to use your business defaults
                  ({profile.default_currency}, {profile.default_tax_label} {Number(profile.default_tax_rate)}%, due in{' '}
                  {profile.default_due_days} days).
                </p>
                <Field label="Currency">
                  {(id) => (
                    <select id={id} value={editing.default_currency ?? ''} className={inputClass}
                      onChange={(e) => setField('default_currency', e.target.value || null)}>
                      <option value="">Business default ({profile.default_currency})</option>
                      <optgroup label="Common">
                        {COMMON_CURRENCIES.map((c) => <option key={c} value={c}>{c} – {currencyName(c)}</option>)}
                      </optgroup>
                      <optgroup label="All currencies">
                        {allCurrencies().filter((c) => !COMMON_CURRENCIES.includes(c)).map((c) => (
                          <option key={c} value={c}>{c} – {currencyName(c)}</option>
                        ))}
                      </optgroup>
                    </select>
                  )}
                </Field>
                <Field label="Due in (days)">
                  {(id) => (
                    <input id={id} inputMode="numeric" value={editing.default_due_days ?? ''} className={inputClass}
                      placeholder={String(profile.default_due_days)}
                      onChange={(e) => {
                        const n = optNumber(e.target.value)
                        setField('default_due_days', n === null ? null : Math.min(Math.max(Math.round(n), 0), 365))
                      }} />
                  )}
                </Field>
                <Field label="Tax name">
                  {(id) => (
                    <input id={id} value={editing.default_tax_label ?? ''} className={inputClass}
                      placeholder={profile.default_tax_label}
                      onChange={(e) => setField('default_tax_label', e.target.value || null)} />
                  )}
                </Field>
                <Field label="Tax rate %">
                  {(id) => (
                    <input id={id} inputMode="decimal" value={rateText} className={inputClass}
                      placeholder={String(Number(profile.default_tax_rate))}
                      onChange={(e) => {
                        setRateText(e.target.value)
                        const n = optNumber(e.target.value)
                        setField('default_tax_rate', n === null ? null : Math.min(Math.max(n, 0), 100))
                      }} />
                  )}
                </Field>
              </div>
            </details>
            {formError && <p className="text-sm text-red-600 sm:col-span-2">{formError}</p>}
            <button type="submit" hidden />
          </form>
        )}
      </Modal>

    </>
  )
}

/** Small badge: icon + label (status is never shown by colour alone). */
function HealthBadge({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-surface px-1.5 py-0.5 text-[11px] font-medium text-zinc-700 ring-1 ring-zinc-200">
      {icon}
      {label}
    </span>
  )
}

function hasDefaults(c: ClientInput): boolean {
  return !!(c.default_currency || c.default_tax_label || c.default_tax_rate !== null && c.default_tax_rate !== undefined
    || c.default_due_days !== null && c.default_due_days !== undefined)
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('')
}
