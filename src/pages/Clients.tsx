import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Clock, Crown, FilePlus2, Mail, Moon, Pencil, Phone, Search, Trash2, UserPlus, Users } from 'lucide-react'
import type { ReactNode } from 'react'
import { deleteClient, listClients, listInvoices, saveClient } from '../lib/api'
import { clientHealth } from '../lib/analytics'
import { formatMoney, formatMoneyWhole, relativeDays, sumByCurrency, todayISO } from '../lib/format'
import { VIZ } from '../lib/viz'
import { useLoadedProfile } from '../context/ProfileProvider'
import { errorMessage } from '../lib/supabase'
import { useAsync } from '../lib/useAsync'
import type { Client, ClientInput } from '../lib/types'
import { useToast } from '../context/ToastProvider'
import {
  Button, buttonClass, Card, ConfirmDialog, cx, EmptyState, ErrorBox, Field, inputClass, Modal, PageHeader, PageLoader,
} from '../components/ui'

const EMPTY: ClientInput = { name: '', company: '', email: '', phone: '', address: '', notes: '' }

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
  const [toDelete, setToDelete] = useState<Client | null>(null)
  const [deleting, setDeleting] = useState(false)

  const clients = data?.clients ?? []
  const invoices = data?.invoices ?? []

  const stats = useMemo(() => {
    const map = new Map<string, { count: number; outstanding: [string, number][] }>()
    for (const c of clients) {
      const mine = invoices.filter((i) => i.client_id === c.id)
      map.set(c.id, { count: mine.length, outstanding: sumByCurrency(mine.filter((i) => i.status === 'unpaid')) })
    }
    return map
  }, [clients, invoices])

  // Lifetime value, payment habit and badges, in the default currency.
  const currency = profile.default_currency
  const health = useMemo(() => clientHealth(clients, invoices, todayISO(), currency), [clients, invoices, currency])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return clients
    return clients.filter((c) => [c.name, c.company, c.email].some((v) => v?.toLowerCase().includes(q)))
  }, [clients, query])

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

  async function confirmDelete() {
    if (!toDelete) return
    setDeleting(true)
    try {
      await deleteClient(toDelete.id)
      setData((d) => (d ? { ...d, clients: d.clients.filter((c) => c.id !== toDelete.id) } : d))
      toast.success(`${toDelete.name} removed.`)
      setToDelete(null)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setDeleting(false)
    }
  }

  const open = (c?: Client) => {
    setFormError(null)
    setEditing(c ? { id: c.id, name: c.name, company: c.company, email: c.email, phone: c.phone, address: c.address, notes: c.notes } : { ...EMPTY })
  }
  const setField = (k: keyof ClientInput, v: string) => setEditing((e) => (e ? { ...e, [k]: v } : e))

  if (loading && !data) return <PageLoader />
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
        <div className="relative mb-4 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search clients…"
            className={cx(inputClass, 'pl-9')} aria-label="Search clients" />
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
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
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
                    <button onClick={() => setToDelete(c)} className="rounded-md p-1.5 text-zinc-400 hover:bg-red-50 hover:text-red-600" aria-label={`Delete ${c.name}`}>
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
                  <Link to={`/invoices/new?client=${c.id}`} className={buttonClass('secondary', 'sm')}>
                    <FilePlus2 className="size-3.5" /> Invoice
                  </Link>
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
            {formError && <p className="text-sm text-red-600 sm:col-span-2">{formError}</p>}
            <button type="submit" hidden />
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={!!toDelete}
        onClose={() => setToDelete(null)}
        title="Delete client?"
        message={
          <>
            <strong>{toDelete?.name}</strong> will be removed from your address book. Existing invoices keep their billing
            details.
          </>
        }
        confirmLabel="Delete client"
        busy={deleting}
        onConfirm={confirmDelete}
      />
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

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('')
}
