import { useEffect, useState, type ReactNode } from 'react'
import { Download, FileX2, Printer } from 'lucide-react'
import { downloadPdf, docFileName } from '../lib/pdf'
import { errorMessage } from '../lib/supabase'
import type { BusinessProfile, DocData, DocMode } from '../lib/types'
import { useToast } from '../context/ToastProvider'
import { InvoiceDocument, PaperPreview } from './InvoiceDocument'
import { Button } from './ui'

/** The page a client opens from a share link: a bar with Print and PDF, something to do, and the document. */
export function SharedPage({
  title,
  subtitle,
  data,
  profile,
  mode,
  children,
}: {
  title: string
  subtitle: string
  data: DocData
  profile: BusinessProfile
  mode: DocMode
  /** Shown above the document, not printed. */
  children?: ReactNode
}) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const previous = document.title
    document.title = docFileName(data, mode)
    return () => {
      document.title = previous
    }
  }, [data.number, mode]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="min-h-dvh bg-zinc-100 print:bg-white">
      <header className="border-b border-zinc-200 bg-surface print:hidden">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-zinc-900">{title}</p>
            <p className="text-xs text-zinc-500">{subtitle}</p>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => window.print()}>
              <Printer className="size-4" /> Print
            </Button>
            <Button
              size="sm"
              loading={busy}
              onClick={async () => {
                setBusy(true)
                try {
                  await downloadPdf(data, profile, mode)
                } catch (err) {
                  toast.error(errorMessage(err))
                } finally {
                  setBusy(false)
                }
              }}
            >
              <Download className="size-4" /> Download PDF
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-6 print:m-0 print:max-w-none print:p-0">
        {children && <div className="mb-6 print:hidden">{children}</div>}
        <PaperPreview>
          <InvoiceDocument data={data} profile={profile} mode={mode} />
        </PaperPreview>
      </main>
    </div>
  )
}

/** The profile fields a share link gives, completed with neutral values for the renderers. */
export function sharedProfile(profile: Partial<BusinessProfile>, currency: string): BusinessProfile {
  return {
    user_id: '',
    business_name: null,
    email: null,
    phone: null,
    website: null,
    address: null,
    tax_id: null,
    logo_data: null,
    payment_details: null,
    default_tax_label: 'Tax',
    default_tax_rate: 0,
    default_due_days: 14,
    default_notes: null,
    default_terms: null,
    invoice_prefix: '',
    next_invoice_number: 1,
    quote_prefix: '',
    next_quote_number: 1,
    monthly_goal: null,
    tax_reserve_pct: 0,
    billable_hours: null,
    timezone: 'UTC',
    invoice_accent: '#4f46e5',
    invoice_layout: 'classic',
    ...profile,
    default_currency: profile.default_currency ?? currency,
    payment_logos: profile.payment_logos ?? [],
    payment_qr: profile.payment_qr ?? null,
  }
}

export function SharedNotFound({ word, message }: { word: 'Invoice' | 'Quote'; message?: string }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-zinc-100 px-4">
      <div className="max-w-sm rounded-xl bg-surface p-8 text-center shadow-sm ring-1 ring-zinc-200">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-zinc-100 text-zinc-500">
          <FileX2 className="size-5" />
        </div>
        <h1 className="text-base font-semibold text-zinc-900">{word} not available</h1>
        <p className="mt-1 text-sm text-zinc-500">
          {message ?? 'This link is invalid or has been replaced. Please ask the sender for a new link.'}
        </p>
      </div>
    </div>
  )
}
