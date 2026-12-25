import { useRef, useState, type ReactNode } from 'react'
import { Check, ImagePlus, LogOut, Monitor, Moon, Sun, Trash2 } from 'lucide-react'
import { updateProfile } from '../lib/api'
import { PAYMENT_LOGOS } from '../lib/branding'
import { PAYMENT_LOGO_URLS } from '../lib/paymentLogoUrls'
import { allCurrencies, COMMON_CURRENCIES, currencyName } from '../lib/format'
import { fileToDataUrl } from '../lib/image'
import { errorMessage } from '../lib/supabase'
import { authClient, authErrorMessage } from '../lib/authClient'
import type { BusinessProfile } from '../lib/types'
import { ACCENT_PRESETS, invoiceTheme, isHexColor, LAYOUTS, type InvoiceLayout } from '../lib/invoiceTheme'
import { sampleDoc } from '../lib/sampleInvoice'
import { InvoiceDocument, PaperPreview } from '../components/InvoiceDocument'
import { useAuth } from '../context/AuthProvider'
import { useLoadedProfile, useProfile } from '../context/ProfileProvider'
import { useToast } from '../context/ToastProvider'
import { NotificationsSection } from '../components/NotificationsSection'
import { DataSection } from '../components/DataSection'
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
        next_quote_number: Math.max(Math.round(Number(form.next_quote_number) || 1), 1),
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


  const currencies = allCurrencies().filter((c) => !COMMON_CURRENCIES.includes(c))
  const preview = (prefix: string, next: number) => `${prefix}${String(Number(next) || 1).padStart(4, '0')}`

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
            <ImagePicker className="sm:col-span-2" label="Logo" use="logo" value={form.logo_data} onChange={(v) => set('logo_data', v)}
              hint="PNG with a transparent background works best. It's resized automatically." />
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
          <ImagePicker className="mt-5" label="Payment QR" use="qr" value={form.payment_qr} onChange={(v) => set('payment_qr', v)}
            hint={form.payment_qr
              ? `Scan this preview with your own banking app to check it works. It appears on unpaid ${form.default_currency} invoices, with the amount and invoice number beside it.`
              : 'Your DuitNow QR from your banking app, or any other payment QR. Crop the picture to just the code so that it’s easy to scan.'} />
        </Section>

        <Section title="Invoice design" description="Colour and layout of your invoices, receipts, PDFs and share links. Saved with your settings.">
          <InvoiceDesign
            accent={form.invoice_accent}
            layout={form.invoice_layout}
            onAccent={(v) => set('invoice_accent', v)}
            onLayout={(v) => set('invoice_layout', v)}
            profile={{ ...profile, ...form }}
          />
        </Section>

        <Section title="Invoice defaults" description="Pre-filled on every new invoice and quote. You can still change them each time.">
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
            <Field label="Invoice prefix">
              {(id) => <input id={id} {...text('invoice_prefix')} className={inputClass} />}
            </Field>
            <Field label="Next invoice number" hint={`Next invoice: ${preview(form.invoice_prefix, form.next_invoice_number)}`}>
              {(id) => (
                <input id={id} type="number" min={1} value={form.next_invoice_number}
                  onChange={(e) => set('next_invoice_number', e.target.value as unknown as number)} className={inputClass} />
              )}
            </Field>
            <Field label="Quote prefix">
              {(id) => <input id={id} {...text('quote_prefix')} className={inputClass} />}
            </Field>
            <Field label="Next quote number" hint={`Next quote: ${preview(form.quote_prefix, form.next_quote_number)}`}>
              {(id) => (
                <input id={id} type="number" min={1} value={form.next_quote_number}
                  onChange={(e) => set('next_quote_number', e.target.value as unknown as number)} className={inputClass} />
              )}
            </Field>
            <div className="hidden lg:col-span-2 lg:block" />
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

        <Section title="Data" description="Back up everything, restore from a backup, or move clients in and out with a spreadsheet.">
          <DataSection />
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

/** Upload, preview and remove one of the profile's images. */
function ImagePicker({
  label,
  hint,
  use,
  value,
  onChange,
  className,
}: {
  label: string
  hint: string
  use: 'logo' | 'qr'
  value: string | null
  onChange: (dataUrl: string | null) => void
  className?: string
}) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  async function pick(file: File | undefined) {
    if (!file) return
    setBusy(true)
    try {
      onChange(await fileToDataUrl(file, use))
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  return (
    <div className={className}>
      <p className="mb-1.5 text-sm font-medium text-zinc-700">{label}</p>
      <div className="flex items-center gap-4">
        <div className={cx('flex w-40 items-center justify-center overflow-hidden rounded-lg ring-1 ring-zinc-200',
          use === 'logo' ? 'h-16 bg-zinc-50' : value ? 'bg-white p-1.5' : 'h-24 bg-zinc-50')}>
          {value ? (
            <img src={value} alt={`${label} preview`} className={cx('object-contain', use === 'logo' ? 'max-h-14 max-w-36' : 'max-h-56 w-full')} />
          ) : (
            <span className="text-xs text-zinc-400">{use === 'logo' ? 'No logo' : 'No QR'}</span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" loading={busy} onClick={() => input.current?.click()}>
            <ImagePlus className="size-4" /> {value ? 'Replace' : 'Upload'}
          </Button>
          {value && (
            <Button variant="ghost" size="sm" onClick={() => onChange(null)}>
              <Trash2 className="size-4" /> Remove
            </Button>
          )}
        </div>
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden
          onChange={(e) => void pick(e.target.files?.[0])} />
      </div>
      <p className="mt-1.5 text-xs text-zinc-500">{hint}</p>
    </div>
  )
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

function InvoiceDesign({
  accent,
  layout,
  onAccent,
  onLayout,
  profile,
}: {
  accent: string
  layout: InvoiceLayout
  onAccent: (hex: string) => void
  onLayout: (l: InvoiceLayout) => void
  profile: BusinessProfile
}) {
  const [custom, setCustom] = useState(accent)
  const current = invoiceTheme({ invoice_accent: accent, invoice_layout: layout })
  const preset = ACCENT_PRESETS.some((p) => p.hex === current.accent)
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_16rem]">
      <div className="space-y-5">
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-zinc-700">Accent colour</legend>
          <div className="flex flex-wrap items-center gap-2">
            {ACCENT_PRESETS.map((p) => {
              const on = current.accent === p.hex
              return (
                <button
                  key={p.hex}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={p.name}
                  title={p.name}
                  onClick={() => {
                    onAccent(p.hex)
                    setCustom(p.hex)
                  }}
                  className={cx(
                    'flex size-8 items-center justify-center rounded-full ring-offset-2 ring-offset-surface',
                    on ? 'ring-2 ring-zinc-900' : 'hover:ring-2 hover:ring-zinc-300',
                  )}
                  style={{ background: p.hex }}
                >
                  {on && <Check className="size-4 text-white" />}
                </button>
              )
            })}
            <label
              className={cx(
                'flex h-8 items-center gap-2 rounded-full py-1 pr-3 pl-1 text-xs text-zinc-600 ring-1',
                preset ? 'ring-zinc-200' : 'ring-2 ring-zinc-900',
              )}
            >
              <input
                type="color"
                value={current.accent}
                onChange={(e) => {
                  onAccent(e.target.value)
                  setCustom(e.target.value)
                }}
                className="size-6 cursor-pointer rounded-full border-0 bg-transparent p-0"
                aria-label="Custom colour"
              />
              <input
                value={custom}
                onChange={(e) => {
                  setCustom(e.target.value)
                  if (isHexColor(e.target.value)) onAccent(e.target.value)
                }}
                className="w-16 bg-transparent font-mono text-xs text-zinc-700 outline-none"
                aria-label="Custom colour hex code"
                spellCheck={false}
              />
            </label>
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-zinc-700">Layout</legend>
          <div role="radiogroup" aria-label="Layout" className="grid grid-cols-3 gap-2">
            {LAYOUTS.map((l) => {
              const on = current.layout === l.key
              return (
                <button
                  key={l.key}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => onLayout(l.key)}
                  className={cx(
                    'flex flex-col items-start gap-2 rounded-lg bg-surface p-2.5 text-left ring-1 transition',
                    on ? 'ring-2 ring-indigo-600' : 'ring-zinc-200 hover:ring-zinc-300',
                  )}
                >
                  <LayoutThumb layout={l.key} accent={current.accent} />
                  <span>
                    <span className="block text-sm font-medium text-zinc-900">{l.label}</span>
                    <span className="hidden text-xs text-zinc-500 sm:block">{l.description}</span>
                  </span>
                </button>
              )
            })}
          </div>
        </fieldset>
      </div>
      <div>
        <p className="mb-1.5 text-sm font-medium text-zinc-700">Preview</p>
        <PaperPreview>
          <InvoiceDocument
            data={sampleDoc(false)}
            profile={{ ...profile, invoice_accent: current.accent, invoice_layout: current.layout }}
            mode="invoice"
          />
        </PaperPreview>
      </div>
    </div>
  )
}

/** A tiny sketch of each layout for the picker. */
function LayoutThumb({ layout, accent }: { layout: InvoiceLayout; accent: string }) {
  const bar = 'h-1 rounded-full bg-zinc-200'
  return (
    <span aria-hidden className="flex h-16 w-full flex-col gap-1 overflow-hidden rounded-md bg-white p-2 ring-1 ring-zinc-200">
      {layout === 'bold' ? (
        <span className="-mx-2 -mt-2 mb-0.5 flex h-4 items-center justify-end px-2" style={{ background: accent }}>
          <span className="h-1.5 w-6 rounded-full bg-white/80" />
        </span>
      ) : (
        <span className="flex justify-end">
          <span className={cx('h-1.5 w-6 rounded-full', layout === 'minimal' && 'opacity-60')} style={{ background: accent }} />
        </span>
      )}
      <span className={cx(bar, 'w-1/2')} />
      {layout === 'classic' && <span className="h-px bg-zinc-300" />}
      <span className={cx(bar, 'w-full')} />
      <span className={cx(bar, 'w-5/6')} />
      <span className="mt-auto flex justify-end">
        <span
          className={cx('h-1.5 w-8 rounded-full', layout !== 'bold' && 'bg-zinc-400')}
          style={layout === 'bold' ? { background: accent } : undefined}
        />
      </span>
    </span>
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
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  async function change() {
    if (password.length < 8) return toast.error('Use at least 8 characters.')
    setBusy(true)
    const { error } = await authClient.changePassword({
      currentPassword: current,
      newPassword: password,
      revokeOtherSessions: true,
    })
    setBusy(false)
    if (error) return toast.error(authErrorMessage(error))
    setCurrent('')
    setPassword('')
    toast.success('Password changed. Other devices were signed out.')
  }

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
      <Field label="Current password" className="flex-1">
        {(id) => (
          <PasswordInput id={id} autoComplete="current-password" value={current}
            onChange={(e) => setCurrent(e.target.value)} className={inputClass} />
        )}
      </Field>
      <Field label="New password" className="flex-1">
        {(id) => (
          <PasswordInput id={id} autoComplete="new-password" value={password}
            onChange={(e) => setPassword(e.target.value)} className={inputClass} />
        )}
      </Field>
      <Button variant="secondary" loading={busy} onClick={change} disabled={!current || !password}>
        {busy ? 'Changing…' : 'Change password'}
      </Button>
    </div>
  )
}
