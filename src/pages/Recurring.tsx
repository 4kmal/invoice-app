import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ArrowLeft, CalendarClock, OctagonAlert, Pause, Pencil, Play, Plus, Repeat, Send, Trash2 } from 'lucide-react'
import { deleteRecurring, listInvoices, listRecurring, runRecurringNow, updateRecurring } from '../lib/api'
import { formatDate, formatMoney, relativeDays, todayISO } from '../lib/format'
import { dueDateFor, nextRunOnOrAfter, scheduleLabel, templateTotal } from '../lib/recurring'
import { errorMessage } from '../lib/supabase'
import { useAsync } from '../lib/useAsync'
import type { RecurringInput, RecurringTemplate } from '../lib/types'
import { useLoadedProfile } from '../context/ProfileProvider'
import { useToast } from '../context/ToastProvider'
import { RecurringEditor } from '../components/RecurringEditor'
import { Button, Card, ConfirmDialog, cx, EmptyState, ErrorBox, ListSkeleton, PageHeader } from '../components/ui'
import { VIZ } from '../lib/viz'

export default function Recurring() {
  const profile = useLoadedProfile()
  const toast = useToast()
  const navigate = useNavigate()
  const today = todayISO()
  const { data, setData, error, loading, reload } = useAsync(
    () => Promise.all([listRecurring(), listInvoices()]).then(([templates, invoices]) => ({ templates, invoices })),
    [],
  )
  const [editing, setEditing] = useState<RecurringInput | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [toDelete, setToDelete] = useState<RecurringTemplate | null>(null)
  const [toRun, setToRun] = useState<RecurringTemplate | null>(null)

  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const i of data?.invoices ?? []) if (i.recurring_id) m.set(i.recurring_id, (m.get(i.recurring_id) ?? 0) + 1)
    return m
  }, [data])

  if (loading && !data) return <ListSkeleton rows={3} />
  if (error) return <ErrorBox message={error} onRetry={reload} />
  const templates = data?.templates ?? []

  const replace = (t: RecurringTemplate) =>
    setData((d) => (d ? { ...d, templates: [...d.templates.filter((x) => x.id !== t.id), t].sort((a, b) => a.next_run_date.localeCompare(b.next_run_date)) } : d))

  async function run<T>(key: string, fn: () => Promise<T>) {
    setBusy(key)
    try {
      return await fn()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  const blank = (): RecurringInput => ({
    name: '', client_id: null, client_name: '', client_company: null, client_email: null, client_phone: null, client_address: null,
    currency: profile.default_currency, tax_label: profile.default_tax_label, tax_rate: Number(profile.default_tax_rate) || 0,
    discount_type: 'percent', discount_value: 0, notes: profile.default_notes, terms: profile.default_terms,
    items: [], day_of_month: 1, due_mode: 'end_of_month', due_days: profile.default_due_days, auto_send: true, email_client: false,
    next_run_date: nextRunOnOrAfter(today, 1), active: true,
  })

  const toInput = (t: RecurringTemplate): RecurringInput => {
    const { user_id: _u, last_run_at: _r, last_error: _e, created_at: _c, ...rest } = t
    return rest
  }

  return (
    <>
      <Link to="/invoices" className="mb-3 inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-900">
        <ArrowLeft className="size-4" /> Invoices
      </Link>
      <PageHeader
        title="Recurring invoices"
        description="Invoices that create themselves every month, even when you're offline."
        actions={
          <Button onClick={() => setEditing(blank())}>
            <Plus className="size-4" /> New recurring invoice
          </Button>
        }
      />

      {templates.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Repeat className="size-5" />}
            title="Nothing scheduled yet"
            description="Open an invoice you send every month and click “Make recurring”, or create one from scratch."
            action={<Button onClick={() => setEditing(blank())}><Plus className="size-4" /> New recurring invoice</Button>}
          />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {templates.map((t) => {
            const due = dueDateFor(t.next_run_date, t.due_mode, t.due_days)
            const made = counts.get(t.id) ?? 0
            return (
              <Card key={t.id} className={cx('flex flex-col p-5', !t.active && 'opacity-75')}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-zinc-900">{t.name || t.client_name}</p>
                    <p className="truncate text-sm text-zinc-500">{t.name ? t.client_name : t.client_company || 'Monthly invoice'}</p>
                  </div>
                  <span className={cx('inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset',
                    t.active ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20' : 'bg-zinc-100 text-zinc-600 ring-zinc-500/20')}>
                    {t.active ? <Repeat className="size-3" /> : <Pause className="size-3" />}
                    {t.active ? 'Active' : 'Paused'}
                  </span>
                </div>

                <p className="mt-3 text-2xl font-semibold tracking-tight text-zinc-900">
                  {formatMoney(templateTotal(t), t.currency)} <span className="text-sm font-normal text-zinc-500">/ month</span>
                </p>
                <p className="mt-1 text-sm text-zinc-600">{scheduleLabel(t)}</p>

                <div className="mt-3 flex items-start gap-2 rounded-lg bg-zinc-50 px-3 py-2 text-sm text-zinc-700">
                  <CalendarClock className="mt-0.5 size-4 shrink-0 text-zinc-400" />
                  {t.active ? (
                    <span>
                      Next: <strong className="text-zinc-900">{formatDate(t.next_run_date)}</strong> ({relativeDays(t.next_run_date, today)})
                      {due ? `, due ${formatDate(due)}` : ''} · {!t.auto_send ? 'saved as draft' : t.email_client ? 'emailed to the client' : 'marked as sent'}
                    </span>
                  ) : (
                    <span>Paused. Nothing will be created until you resume it.</span>
                  )}
                </div>

                {t.last_error && (
                  <div className="mt-3 flex gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 ring-1 ring-red-200">
                    <OctagonAlert className="mt-0.5 size-4 shrink-0" style={{ color: VIZ.status.critical }} />
                    <span>Last attempt failed: {t.last_error}. Edit the template to fix it; it will retry within the hour.</span>
                  </div>
                )}

                <p className="mt-3 text-xs text-zinc-500">
                  {made} invoice{made === 1 ? '' : 's'} created so far{t.last_run_at ? ` · last ${relativeDays(t.last_run_at.slice(0, 10), today)}` : ''}
                </p>

                <div className="mt-4 flex flex-wrap gap-2 border-t border-zinc-100 pt-3">
                  <Button variant="secondary" size="sm" onClick={() => setEditing(toInput(t))}>
                    <Pencil className="size-3.5" /> Edit
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={busy === `toggle:${t.id}`}
                    onClick={() =>
                      run(`toggle:${t.id}`, async () => {
                        // Resuming never back-fills missed months: start from the next date on/after today.
                        const patch = t.active
                          ? { active: false }
                          : { active: true, next_run_date: t.next_run_date < today ? nextRunOnOrAfter(today, t.day_of_month) : t.next_run_date }
                        replace(await updateRecurring(t.id, patch))
                        toast.success(t.active ? 'Paused.' : 'Resumed.')
                      })
                    }
                  >
                    {t.active ? <><Pause className="size-3.5" /> Pause</> : <><Play className="size-3.5" /> Resume</>}
                  </Button>
                  {t.active && (
                    <Button variant="secondary" size="sm" onClick={() => setToRun(t)}>
                      <Send className="size-3.5" /> Create next now
                    </Button>
                  )}
                  <Button variant="ghost" size="sm" className="ml-auto text-red-600 hover:bg-red-50 hover:text-red-700" onClick={() => setToDelete(t)}>
                    <Trash2 className="size-3.5" /> Delete
                  </Button>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      <RecurringEditor
        open={!!editing}
        initial={editing}
        onClose={() => setEditing(null)}
        onSaved={(t) => {
          replace(t)
          setEditing(null)
        }}
      />

      <ConfirmDialog
        open={!!toRun}
        onClose={() => setToRun(null)}
        title="Create the next invoice now?"
        message={
          toRun && (
            <>
              This creates the invoice scheduled for <strong>{formatDate(toRun.next_run_date)}</strong> right away (with that date), and the
              schedule moves on to the following month.
              {toRun.auto_send && toRun.email_client && toRun.client_email && <> It’s emailed to <strong>{toRun.client_email}</strong> within a few minutes.</>}
            </>
          )
        }
        confirmLabel="Create invoice"
        busy={!!toRun && busy === `run:${toRun.id}`}
        onConfirm={() =>
          toRun &&
          run(`run:${toRun.id}`, async () => {
            const id = await runRecurringNow(toRun.id)
            toast.success('Invoice created.')
            setToRun(null)
            navigate(`/invoices/${id}`)
          })
        }
      />

      <ConfirmDialog
        open={!!toDelete}
        onClose={() => setToDelete(null)}
        title="Delete recurring invoice?"
        message={<>No more invoices will be created from <strong>{toDelete?.name || toDelete?.client_name}</strong>. Invoices it already created are kept.</>}
        confirmLabel="Delete"
        busy={!!toDelete && busy === `del:${toDelete.id}`}
        onConfirm={() =>
          toDelete &&
          run(`del:${toDelete.id}`, async () => {
            await deleteRecurring(toDelete.id)
            setData((d) => (d ? { ...d, templates: d.templates.filter((x) => x.id !== toDelete.id) } : d))
            toast.success('Deleted.')
            setToDelete(null)
          })
        }
      />
    </>
  )
}
