import { useRef, useState, type ReactNode } from 'react'
import { Check, ImagePlus, LogOut, Monitor, Moon, Sun, Trash2 } from 'lucide-react'
import { updateProfile } from '../lib/api'
import { PAYMENT_LOGOS } from '../lib/branding'
import { PAYMENT_LOGO_URLS } from '../lib/paymentLogoUrls'
import { allCurrencies, COMMON_CURRENCIES, currencyName } from '../lib/format'
import { fileToLogoDataUrl } from '../lib/image'
import { errorMessage, supabase } from '../lib/supabase'
import type { BusinessProfile } from '../lib/types'
import { useAuth } from '../context/AuthProvider'
import { useLoadedProfile, useProfile } from '../context/ProfileProvider'
import { useToast } from '../context/ToastProvider'
import { NotificationsSection } from '../components/NotificationsSection'
import { SambalLogo } from '../components/SambalLogo'
import { useTheme, type ThemeChoice } from '../context/ThemeProvider'
import { Button, Card, cx, Field, inputClass, PageHeader, PasswordInput, RichTextarea, Toggle } from '../components/ui'

type Editable = Omit<BusinessProfile, 'user_id'>

export default function Settings() {
  const profile = useLoadedProfile()
  const { setProfile } = useProfile()
  const { user, signOut } = useAuth()
  const toast = useToast()
  const { user_id: _uid, ...initial } = profile
  const [form, setForm] = useState<Editable>(initial)
  const [saving, setSaving] = useState(false)
  const [logoBusy, setLogoBusy] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const set = <K extends keyof Editable>(k: K, v: Editable[K]) => setForm((f) => ({ ...f, [k]: v }))
  const text = (k: keyof Editable) => ({
    value: (form[k] as string | null) ?? '',
    onChange: (e: { target: { value: string } }) => set(k, e.target.value as never),
  })
  const rich = (k: 'payment_details' | 'default_notes' | 'default_terms') => ({
    value: form[k] ?? '',
    onValueChange: (v: string) => set(k, v),
  })

  async function save() {
    setSaving(true)
    try {
      const clean = (s: string | null) => (s && s.trim() ? s.trim() : null)
      const updated = await updateProfile(profile.user_id, {
        ...form,
        business_name: clean(form.business_name),
        email: clean(form.email),
        phone: clean(form.phone),
        website: clean(form.website),
        address: clean(form.address),
        tax_id: clean(form.tax_id),
        payment_details: clean(form.payment_details),
        default_notes: clean(form.default_notes),
        default_terms: clean(form.default_terms),
        default_tax_label: form.default_tax_label.trim() || 'Tax',
        default_tax_rate: Math.min(Math.max(Number(form.default_tax_rate) || 0, 0), 100),
        default_due_days: Math.min(Math.max(Math.round(Number(form.default_due_days) || 0), 0), 365),
        next_invoice_number: Math.max(Math.round(Number(form.next_invoice_number) || 1), 1),
        monthly_goal: optionalNumber(form.monthly_goal),
        tax_reserve_pct: Math.min(Math.max(Number(form.tax_reserve_pct) || 0, 0), 100),
        billable_hours: optionalNumber(form.billable_hours, 744),
        timezone: form.timezone || 'Asia/Kuala_Lumpur',
      })
      setProfile(updated)
      toast.success('Settings saved.')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  async function onLogo(file: File | undefined) {
    if (!file) return
    setLogoBusy(true)
    try {
      set('logo_data', await fileToLogoDataUrl(file))
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setLogoBusy(false)
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  const currencies = allCurrencies().filter((c) => !COMMON_CURRENCIES.includes(c))
  const preview = `${form.invoice_prefix}${String(Number(form.next_invoice_number) || 1).padStart(4, '0')}`

  return (
    <>
      <PageHeader
        title="Settings"
        description="Your business details and invoice defaults."
        actions={<Button loading={saving} onClick={save}>Save settings</Button>}
      />

      <div className="space-y-6">
        <Section title="Appearance" description="How the app looks on this device. Changes apply instantly.">
          <AppearanceSettings />
        </Section>

        <Section title="Business" description="Shown at the top of every invoice and receipt.">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <p className="mb-1.5 text-sm font-medium text-zinc-700">Logo</p>
              <div className="flex items-center gap-4">
                <div className="flex h-16 w-40 items-center justify-center overflow-hidden rounded-lg bg-zinc-50 ring-1 ring-zinc-200">
                  {form.logo_data ? (
                    <img src={form.logo_data} alt="Logo preview" className="max-h-14 max-w-36 object-contain" />
                  ) : (
                    <span className="text-xs text-zinc-400">No logo</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" loading={logoBusy} onClick={() => fileInput.current?.click()}>
                    <ImagePlus className="size-4" /> {form.logo_data ? 'Replace' : 'Upload'}
                  </Button>
                  {form.logo_data && (
                    <Button variant="ghost" size="sm" onClick={() => set('logo_data', null)}>
                      <Trash2 className="size-4" /> Remove
                    </Button>
                  )}
                </div>
                <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden
                  onChange={(e) => void onLogo(e.target.files?.[0])} />
              </div>
              <p className="mt-1.5 text-xs text-zinc-500">PNG with a transparent background works best. It's resized automatically.</p>
            </div>
            <Field label="Business or your name">
              {(id) => <input id={id} {...text('business_name')} className={inputClass} placeholder="e.g. Pixel & Code Studio" />}
            </Field>
            <Field label="Email">
              {(id) => <input id={id} type="email" {...text('email')} className={inputClass} />}
            </Field>
            <Field label="Phone">
              {(id) => <input id={id} type="tel" {...text('phone')} className={inputClass} />}
            </Field>
            <Field label="Website">
              {(id) => <input id={id} {...text('website')} className={inputClass} placeholder="yourdomain.com" />}
            </Field>
            <Field label="Address">
              {(id) => <textarea id={id} rows={3} {...text('address')} className={inputClass} />}
            </Field>
            <Field label="Registration / tax ID" hint="Printed as written, e.g. “SSM 202401234567” or “VAT GB123456789”.">
              {(id) => <input id={id} {...text('tax_id')} className={inputClass} />}
            </Field>
          </div>
        </Section>

        <Section title="Getting paid" description="Shown on unpaid invoices so clients know how to pay you.">
          <Field
            label="Payment details"
            hint={<>Bank name, account name and number, PayPal/Wise email, payment link… Select text and press <b>B</b> (or Ctrl+B) to make it <b>bold</b>, e.g. your account number.</>}
          >
            {(id) => (
              <RichTextarea id={id} rows={4} {...rich('payment_details')} className={inputClass}
                placeholder={'Bank: Example Bank\nAccount name: Your Name\nAccount no.: 1234 5678 90'} />
            )}
          </Field>
          <PaymentLogoPicker
            value={form.payment_logos ?? []}
            onChange={(keys) => set('payment_logos', keys)}
          />
        </Section>

        <Section title="Invoice defaults" description="Pre-filled on every new invoice. You can still change them per invoice.">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Currency" className="sm:col-span-2">
              {(id) => (
                <select id={id} value={form.default_currency} onChange={(e) => set('default_currency', e.target.value)} className={inputClass}>
                  <optgroup label="Common">
                    {COMMON_CURRENCIES.map((c) => <option key={c} value={c}>{c} – {currencyName(c)}</option>)}
                  </optgroup>
                  <optgroup label="All currencies">
                    {currencies.map((c) => <option key={c} value={c}>{c} – {currencyName(c)}</option>)}
                  </optgroup>
                </select>
              )}
            </Field>
            <Field label="Payment due (days)" hint="0 = due on receipt.">
              {(id) => (
                <input id={id} type="number" min={0} max={365} value={form.default_due_days}
                  onChange={(e) => set('default_due_days', e.target.value as unknown as number)} className={inputClass} />
              )}
            </Field>
            <div />
            <Field label="Tax name">
              {(id) => <input id={id} {...text('default_tax_label')} className={inputClass} placeholder="Tax / VAT / SST / GST" />}
            </Field>
            <Field label="Tax rate %" hint="0 if you don't charge tax.">
              {(id) => (
                <input id={id} type="number" min={0} max={100} step="0.01" value={form.default_tax_rate}
                  onChange={(e) => set('default_tax_rate', e.target.value as unknown as number)} className={inputClass} />
              )}
            </Field>
            <Field label="Number prefix">
              {(id) => <input id={id} {...text('invoice_prefix')} className={inputClass} />}
            </Field>
            <Field label="Next number" hint={`Next invoice: ${preview}`}>
              {(id) => (
                <input id={id} type="number" min={1} value={form.next_invoice_number}
                  onChange={(e) => set('next_invoice_number', e.target.value as unknown as number)} className={inputClass} />
              )}
            </Field>
            <Field label="Default notes" className="sm:col-span-2">
              {(id) => <RichTextarea id={id} rows={3} {...rich('default_notes')} className={inputClass} placeholder="Thank you for your business!" />}
            </Field>
            <Field label="Default terms" className="sm:col-span-2">
              {(id) => (
                <RichTextarea id={id} rows={3} {...rich('default_terms')} className={inputClass}
                  placeholder="Payment due within 14 days. Source files are handed over once paid in full." />
              )}
            </Field>
          </div>
        </Section>

        <Section title="Goals & tax" description="Used by the Dashboard and Insights to track progress and plan your rates.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={`Monthly income goal (${form.default_currency})`} hint="What you want to receive each month. Leave blank to hide goal tracking.">
              {(id) => (
                <input id={id} type="number" min={0} step="100" inputMode="decimal" value={form.monthly_goal ?? ''}
                  onChange={(e) => set('monthly_goal', e.target.value === '' ? null : (e.target.value as unknown as number))}
                  className={inputClass} placeholder="e.g. 5000" />
              )}
            </Field>
            <Field label="Tax set-aside %" hint="Share of each payment to keep aside for income tax. 0 hides it.">
              {(id) => (
                <input id={id} type="number" min={0} max={100} step="0.5" inputMode="decimal" value={form.tax_reserve_pct}
                  onChange={(e) => set('tax_reserve_pct', e.target.value as unknown as number)} className={inputClass} />
              )}
            </Field>
            <Field label="Billable hours per month" hint="Hours you can actually bill clients, for the rate helper on Insights.">
              {(id) => (
                <input id={id} type="number" min={0} max={744} step="1" inputMode="decimal" value={form.billable_hours ?? ''}
                  onChange={(e) => set('billable_hours', e.target.value === '' ? null : (e.target.value as unknown as number))}
                  className={inputClass} placeholder="e.g. 100" />
              )}
            </Field>
            <Field label="Time zone" hint="Decides what “today” is for due dates and scheduled invoices.">
              {(id) => (
                <select id={id} value={form.timezone} onChange={(e) => set('timezone', e.target.value)} className={inputClass}>
                  {timeZones(form.timezone).map((tz) => <option key={tz} value={tz}>{tz.replace(/_/g, ' ')}</option>)}
                </select>
              )}
            </Field>
          </div>
        </Section>

        <div className="flex justify-end">
          <Button loading={saving} onClick={save}>Save settings</Button>
        </div>

        <Section title="Notifications" description="Telegram alerts for you and automatic payment reminders for clients. Changes save instantly.">
          <NotificationsSection userId={profile.user_id} />
        </Section>

        <Section title="Account" description={`Signed in as ${user?.email ?? ''}`}>
          <PasswordChange />
          <div className="mt-6 border-t border-zinc-100 pt-4">
            <Button variant="secondary" onClick={() => void signOut()}>
              <LogOut className="size-4" /> Sign out
            </Button>
          </div>
        </Section>
      </div>
    </>
  )
}

/** Blank → null; otherwise a non-negative number (optionally capped). */
function optionalNumber(v: number | string | null, max = Number.MAX_SAFE_INTEGER): number | null {
  if (v === null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), max) : null
}

/** All IANA time zones the browser knows, keeping the current value even if unknown. */
function timeZones(current: string): string[] {
  let zones: string[] = []
  try {
    zones = Intl.supportedValuesOf('timeZone')
  } catch {
    zones = ['Asia/Kuala_Lumpur', 'Asia/Singapore', 'Asia/Jakarta', 'Asia/Bangkok', 'Europe/London', 'America/New_York', 'UTC']
  }
  return zones.includes(current) ? zones : [current, ...zones]
}

/** Toggle cards for the bank / e-wallet logos shown above the payment instructions. */
function PaymentLogoPicker({ value, onChange }: { value: string[]; onChange: (keys: string[]) => void }) {
  const toggle = (key: string) =>
    onChange(value.includes(key) ? value.filter((k) => k !== key) : [...value, key])
  return (
    <fieldset className="mt-5">
      <legend className="mb-1.5 text-sm font-medium text-zinc-700">Payment logos</legend>
      <p className="mb-3 text-xs text-zinc-500">Shown above your payment details so clients spot how to pay. Pick any that apply.</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {PAYMENT_LOGOS.map((logo) => {
          const on = value.includes(logo.key)
          return (
            <button
              key={logo.key}
              type="button"
              role="checkbox"
              aria-checked={on}
              onClick={() => toggle(logo.key)}
              className={cx(
                'relative flex flex-col items-center gap-2 rounded-lg bg-surface px-3 pt-4 pb-2.5 text-center ring-1 transition',
                on ? 'ring-2 ring-indigo-600' : 'ring-zinc-200 hover:ring-zinc-300',
              )}
            >
              {on && (
                <span className="absolute top-1.5 right-1.5 flex size-4 items-center justify-center rounded-full bg-indigo-600 text-white">
                  <Check className="size-3" />
                </span>
              )}
              <span className="flex h-9 max-w-full items-center rounded-md bg-white px-1.5">
                <img src={PAYMENT_LOGO_URLS[logo.key]} alt="" className="h-7 w-auto max-w-full object-contain" />
              </span>
              <span className="text-xs leading-tight text-zinc-700">
                {logo.name}
                <span className="block text-[10px] text-zinc-400">{logo.kind}</span>
              </span>
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

const THEME_OPTIONS: { value: ThemeChoice; label: string; hint: string; icon: typeof Sun }[] = [
  { value: 'system', label: 'System', hint: 'Match this device', icon: Monitor },
  { value: 'light', label: 'Light', hint: 'Always light', icon: Sun },
  { value: 'dark', label: 'Dark', hint: 'Easy on the eyes', icon: Moon },
]

function AppearanceSettings() {
  const { appearance, resolved, setAppearance } = useTheme()
  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-zinc-700">Theme</legend>
        <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-2">
          {THEME_OPTIONS.map(({ value, label, hint, icon: Icon }) => {
            const on = appearance.theme === value
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setAppearance({ theme: value })}
                className={cx(
                  'flex flex-col items-center gap-1.5 rounded-lg bg-surface px-2 py-3 text-center ring-1 transition',
                  on ? 'ring-2 ring-indigo-600' : 'ring-zinc-200 hover:ring-zinc-300',
                )}
              >
                <Icon className={cx('size-5', on ? 'text-indigo-600' : 'text-zinc-500')} />
                <span className="text-sm font-medium text-zinc-900">{label}</span>
                <span className="hidden text-xs text-zinc-500 sm:block">{hint}</span>
              </button>
            )
          })}
        </div>
        {appearance.theme === 'system' && (
          <p className="mt-1.5 text-xs text-zinc-500">This device is using {resolved} mode right now.</p>
        )}
      </fieldset>

      <div className="flex items-center gap-3">
        <span className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-zinc-100 ring-1 ring-zinc-200">
          <SambalLogo className="size-10" title="Sambal logo preview" />
        </span>
        <div className="flex-1">
          <Toggle
            label="Animate logo"
            description="Steam rises from the sambal. Stays still if your device asks for reduced motion."
            checked={appearance.animateLogo}
            onChange={(v) => setAppearance({ animateLogo: v })}
          />
        </div>
      </div>

      <p className="text-xs text-zinc-500">
        Saved on this device only. Invoices, share links, prints and PDFs always stay on white paper.
      </p>
    </div>
  )
}

function Section({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <Card className="grid gap-6 p-5 lg:grid-cols-[16rem_minmax(0,1fr)] lg:p-6">
      <div>
        <h2 className="font-semibold text-zinc-900">{title}</h2>
        <p className="mt-1 text-sm text-zinc-500">{description}</p>
      </div>
      <div>{children}</div>
    </Card>
  )
}

function PasswordChange() {
  const toast = useToast()
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  async function change() {
    if (password.length < 8) return toast.error('Use at least 8 characters.')
    setBusy(true)
    try {
      const { error } = await supabase.auth.updateUser({ password })
      if (error) throw error
      setPassword('')
      toast.success('Password changed.')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
      <Field label="New password" className="flex-1">
        {(id) => (
          <PasswordInput id={id} autoComplete="new-password" value={password}
            onChange={(e) => setPassword(e.target.value)} className={inputClass} />
        )}
      </Field>
      <Button variant="secondary" loading={busy} onClick={change} disabled={!password}>
        Change password
      </Button>
    </div>
  )
}
