import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BellRing, CheckCircle2, Mail, Send, TriangleAlert, Unlink } from 'lucide-react'
import {
  createTelegramLink, disconnectTelegram, getNotificationSettings, notificationChannels, saveNotificationPrefs, sendTestNotification,
} from '../lib/api'
import { errorMessage } from '../lib/supabase'
import type { NotificationPrefs, NotificationSettings } from '../lib/types'
import { useToast } from '../context/ToastProvider'
import { Button, cx, Field, inputClass, Spinner } from './ui'

const DEFAULTS: NotificationPrefs = {
  notify_created: true,
  notify_overdue: true,
  notify_paid: false,
  client_reminders: false,
  remind_days_before: 3,
  remind_days_after: 3,
}

/** Telegram alerts for you + email reminders for clients. Saves on every change. */
export function NotificationsSection({ userId }: { userId: string }) {
  const toast = useToast()
  const [settings, setSettings] = useState<NotificationSettings | null>(null)
  const [prefs, setPrefs] = useState<NotificationPrefs>(DEFAULTS)
  const [channels, setChannels] = useState<{ telegram: boolean; email: boolean; botUsername: string | null } | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [waitingForTelegram, setWaitingForTelegram] = useState(false)
  const poll = useRef<number | null>(null)

  const connected = !!settings?.telegram_chat_id

  async function load() {
    const s = await getNotificationSettings()
    setSettings(s)
    if (s) {
      const { user_id: _u, telegram_chat_id: _c, ...p } = s
      setPrefs(p)
    }
    return s
  }

  useEffect(() => {
    Promise.all([load(), notificationChannels().then(setChannels)])
      .catch((err) => toast.error(errorMessage(err)))
      .finally(() => setLoading(false))
    return () => {
      if (poll.current) window.clearInterval(poll.current)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function update(patch: Partial<NotificationPrefs>) {
    const next = { ...prefs, ...patch }
    setPrefs(next)
    try {
      await saveNotificationPrefs(userId, !!settings, next)
      if (!settings) await load()
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }

  async function connect() {
    // Open the tab now (inside the click) so pop-up blockers allow it; fill the URL once we have a code.
    const tab = window.open('', '_blank')
    setBusy('connect')
    try {
      const code = await createTelegramLink()
      const url = `https://t.me/${channels?.botUsername}?start=${code}`
      if (tab) tab.location.href = url
      else window.location.href = url
      setWaitingForTelegram(true)
      let tries = 0
      if (poll.current) window.clearInterval(poll.current)
      poll.current = window.setInterval(async () => {
        tries++
        const s = await load().catch(() => null)
        if (s?.telegram_chat_id || tries > 60) {
          if (poll.current) window.clearInterval(poll.current)
          setWaitingForTelegram(false)
          if (s?.telegram_chat_id) toast.success('Telegram connected.')
        }
      }, 3000)
    } catch (err) {
      tab?.close()
      toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  async function act(key: string, fn: () => Promise<void>) {
    setBusy(key)
    try {
      await fn()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-zinc-500">
        <Spinner className="size-4" /> Loading notification settings…
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Telegram */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="flex items-center gap-2 text-sm font-medium text-zinc-900">
            <BellRing className="size-4 text-indigo-500" /> Telegram alerts for you
          </p>
          {connected ? (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
              <CheckCircle2 className="size-3.5" /> Connected
            </span>
          ) : null}
        </div>

        {!channels?.telegram ? (
          <Notice>
            Telegram isn’t set up on this server yet. The app owner needs to add a bot token in Supabase (Edge Functions →
            Secrets → <code className="rounded bg-amber-100 px-1">TELEGRAM_BOT_TOKEN</code>).
          </Notice>
        ) : (
          <>
            <p className="mt-1 text-sm text-zinc-500">
              {connected
                ? 'You’ll get a message for the events you switch on below.'
                : 'Connect your Telegram to get a message when invoices are created, overdue or paid.'}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {connected ? (
                <>
                  <Button variant="secondary" size="sm" loading={busy === 'test'}
                    onClick={() => act('test', async () => {
                      const ok = await sendTestNotification()
                      if (ok) toast.success('Test message sent. Check Telegram.')
                      else toast.error('Telegram isn’t connected.')
                    })}>
                    <Send className="size-3.5" /> Send test
                  </Button>
                  <Button variant="ghost" size="sm" loading={busy === 'disconnect'}
                    onClick={() => act('disconnect', async () => { await disconnectTelegram(); await load(); toast.success('Telegram disconnected.') })}>
                    <Unlink className="size-3.5" /> Disconnect
                  </Button>
                </>
              ) : (
                <Button size="sm" loading={busy === 'connect'} onClick={connect}>
                  <Send className="size-3.5" /> Connect Telegram
                </Button>
              )}
            </div>
            {waitingForTelegram && !connected && (
              <p className="mt-2 flex items-center gap-2 text-xs text-zinc-500">
                <Spinner className="size-3.5" /> Waiting for you to press <strong>Start</strong> in Telegram…
              </p>
            )}
          </>
        )}

        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          <Toggle label="Recurring invoice created" checked={prefs.notify_created} onChange={(v) => update({ notify_created: v })} />
          <Toggle label="Invoice becomes overdue" checked={prefs.notify_overdue} onChange={(v) => update({ notify_overdue: v })} />
          <Toggle label="Invoice marked paid" checked={prefs.notify_paid} onChange={(v) => update({ notify_paid: v })} />
        </div>
      </div>

      {/* Client reminders */}
      <div className="border-t border-zinc-100 pt-5">
        <p className="flex items-center gap-2 text-sm font-medium text-zinc-900">
          <Mail className="size-4 text-indigo-500" /> Payment reminders to clients
        </p>
        <p className="mt-1 text-sm text-zinc-500">
          Emails the client a friendly reminder with a link to view and download the invoice. Only for unpaid invoices that have a
          client email. Replies go to your business email.
        </p>
        {!channels?.email && (
          <Notice>
            Email sending isn’t set up on this server yet. The app owner needs to add a Resend API key in Supabase (Edge Functions →
            Secrets → <code className="rounded bg-amber-100 px-1">RESEND_API_KEY</code>). Reminders switched on now will be skipped
            until then.
          </Notice>
        )}
        <div className="mt-3">
          <Toggle label="Send reminders automatically" checked={prefs.client_reminders} onChange={(v) => update({ client_reminders: v })} />
        </div>
        {prefs.client_reminders && (
          <div className="mt-3 grid max-w-md grid-cols-2 gap-3">
            <Field label="Days before due date">
              {(id) => (
                <input id={id} type="number" min={0} max={30} value={prefs.remind_days_before}
                  onChange={(e) => setPrefs((p) => ({ ...p, remind_days_before: Number(e.target.value) }))}
                  onBlur={() => update({ remind_days_before: Math.min(30, Math.max(0, Math.round(prefs.remind_days_before) || 0)) })}
                  className={inputClass} />
              )}
            </Field>
            <Field label="Days after (if unpaid)">
              {(id) => (
                <input id={id} type="number" min={1} max={60} value={prefs.remind_days_after}
                  onChange={(e) => setPrefs((p) => ({ ...p, remind_days_after: Number(e.target.value) }))}
                  onBlur={() => update({ remind_days_after: Math.min(60, Math.max(1, Math.round(prefs.remind_days_after) || 1)) })}
                  className={inputClass} />
              )}
            </Field>
          </div>
        )}
      </div>
    </div>
  )
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className={cx('flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm ring-1',
      checked ? 'bg-indigo-50/50 ring-indigo-200' : 'ring-zinc-200')}>
      <span className="text-zinc-700">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cx('relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors', checked ? 'bg-indigo-600' : 'bg-zinc-300')}
      >
        <span className={cx('absolute top-0.5 size-4 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-4.5' : 'translate-x-0.5')} />
      </button>
    </label>
  )
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="mt-3 flex gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-900 ring-1 ring-amber-200">
      <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-amber-600" />
      <p>{children}</p>
    </div>
  )
}
