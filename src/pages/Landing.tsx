import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import {
  ArrowRight,
  BellRing,
  ChartColumn,
  Check,
  ChevronDown,
  FileText,
  Link2,
  Mail,
  Printer,
  QrCode,
  Receipt,
  Repeat,
  ScrollText,
  Send,
  ShieldCheck,
  Users,
  Wallet,
} from 'lucide-react'
import { Logo, ThemeToggle } from '../components/AppLayout'
import { InvoiceDocument, PaperPreview } from '../components/InvoiceDocument'
import { buttonClass, cx } from '../components/ui'
import { PAYMENT_LOGOS } from '../lib/branding'
import { PAYMENT_LOGO_URLS } from '../lib/paymentLogoUrls'
import { SAMPLE_PROFILE, sampleDoc } from '../lib/sampleInvoice'
import type { DocMode } from '../lib/types'

const SIGNUP = '/login?mode=signup'

const FEATURES = [
  { icon: ScrollText, title: 'Quotes clients accept online', text: 'Send a price. Your client accepts on their phone, and it becomes an invoice.' },
  { icon: FileText, title: 'Invoices in a minute', text: 'Line items, tax, discounts and any currency, numbered for you (INV-0001…).' },
  { icon: Receipt, title: 'Receipts in one click', text: 'Mark an invoice paid and it becomes a receipt with a PAID stamp.' },
  { icon: Printer, title: 'Crisp PDFs', text: 'Download a sharp A4 PDF or print it, straight from your browser.' },
  { icon: Mail, title: 'Send from the app', text: 'Email invoices, receipts and reminders, or send them on WhatsApp.' },
  { icon: Link2, title: 'Share links', text: 'Send a private link. Your client views and downloads it, no sign-up needed.' },
  { icon: QrCode, title: 'Pay by QR', text: 'Show your DuitNow QR on the invoice. Clients tap “I’ve paid” and you get told.' },
  { icon: Repeat, title: 'Recurring invoices', text: 'Monthly retainers are created and emailed on schedule, with the month filled in.' },
  { icon: BellRing, title: 'Reminders & alerts', text: 'Polite payment reminders to clients, and Telegram alerts for you.' },
  { icon: Wallet, title: 'Expenses & profit', text: 'Snap receipts, sort costs by category and see what you really earn.' },
  { icon: ChartColumn, title: 'Insights', text: 'Income by client, who pays late, unpaid by age and a 90-day forecast.' },
  { icon: Users, title: 'Clients that add up', text: 'Lifetime value, payment habits and badges like Top client or Pays late.' },
]

const STEPS = [
  { icon: FileText, title: 'Create', text: 'Pick a client, add your work. Your logo, tax and bank details are filled in.' },
  { icon: Send, title: 'Send', text: 'Email it from the app, or send the link on WhatsApp. Reminders follow up if it slips past the due date.' },
  { icon: Receipt, title: 'Get paid', text: 'Record the payment and send a receipt. Your dashboard updates itself.' },
]

const FAQ = [
  { q: 'Is it free?', a: 'Yes. Create an account with your email and start invoicing. No card needed.' },
  {
    q: 'Do my clients need an account?',
    a: 'No. They open the link you email or message them to view, print or download the invoice, or to accept a quote.',
  },
  {
    q: 'Which currencies and taxes does it support?',
    a: 'Any currency, and any tax you name: SST, VAT, GST or your own label, at the rate you set. Discounts can be a percentage or a fixed amount.',
  },
  {
    q: 'Can I add my logo and bank details?',
    a: 'Yes. Add your logo, business details, tax number and payment instructions once in Settings, plus logos for Maybank, CIMB, RHB, DuitNow or TNG eWallet. They appear on every invoice.',
  },
  { q: 'Does it work on my phone?', a: 'Yes. It works on phone, tablet and desktop, in light or dark mode.' },
  {
    q: 'Who can see my data?',
    a: 'Only you. Every account is sealed off at the database level (Postgres row-level security). A client sees only the invoice or quote you share with them.',
  },
]

/** Public home page for signed-out visitors (signed-in users get the Dashboard at /). */
export default function Landing() {
  return (
    <div className="min-h-dvh bg-zinc-50">
      <header className="sticky top-0 z-30 border-b border-zinc-200/70 bg-zinc-50/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link to="/" aria-label="Invoice App home">
            <Logo />
          </Link>
          <nav className="flex items-center gap-1 sm:gap-2">
            <ThemeToggle />
            <Link to="/login" className={buttonClass('ghost', 'md', 'max-sm:hidden')}>
              Sign in
            </Link>
            <Link to={SIGNUP} className={buttonClass('primary', 'md')}>
              Get started free
            </Link>
          </nav>
        </div>
      </header>

      <main>
        <Hero />

        <section id="features" aria-labelledby="features-title" className="border-t border-zinc-200 bg-surface py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <SectionTitle id="features-title" kicker="Everything in one place" title="From first quote to final receipt" />
            <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {FEATURES.map(({ icon: Icon, title, text }) => (
                <div key={title} className="rounded-xl p-5 ring-1 ring-zinc-200">
                  <span className="flex size-9 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                    <Icon className="size-5" />
                  </span>
                  <h3 className="mt-4 font-semibold text-zinc-900">{title}</h3>
                  <p className="mt-1 text-sm text-zinc-500">{text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section aria-labelledby="how-title" className="py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <SectionTitle id="how-title" kicker="How it works" title="Three steps to getting paid" />
            <ol className="mt-12 grid gap-8 md:grid-cols-3">
              {STEPS.map(({ icon: Icon, title, text }, i) => (
                <li key={title} className="relative">
                  <div className="flex items-center gap-3">
                    <span className="flex size-10 items-center justify-center rounded-full bg-indigo-600 text-sm font-semibold text-white">
                      {i + 1}
                    </span>
                    <Icon className="size-5 text-zinc-400" />
                  </div>
                  <h3 className="mt-4 text-lg font-semibold text-zinc-900">{title}</h3>
                  <p className="mt-1 text-sm text-zinc-500">{text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section aria-labelledby="local-title" className="border-y border-zinc-200 bg-surface py-16">
          <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-2">
            <div>
              <h2 id="local-title" className="text-2xl font-semibold tracking-tight text-zinc-900">
                Made for how you get paid
              </h2>
              <p className="mt-3 text-zinc-500">
                Show your bank, DuitNow QR or e-wallet right on the invoice, charge SST (or VAT, GST, anything you name), and bill
                in ringgit or any other currency.
              </p>
            </div>
            <ul className="flex flex-wrap items-center gap-3" aria-label="Payment logos you can show on invoices">
              {PAYMENT_LOGOS.map((l) => (
                <li key={l.key} className="flex h-14 items-center rounded-xl bg-white px-4 ring-1 ring-zinc-200">
                  <img
                    src={PAYMENT_LOGO_URLS[l.key]}
                    alt={l.name}
                    className={cx('w-auto object-contain', l.shape === 'square' ? 'h-9' : 'h-6')}
                  />
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section aria-labelledby="privacy-title" className="py-20">
          <div className="mx-auto flex max-w-3xl flex-col items-center px-4 text-center sm:px-6">
            <span className="flex size-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
              <ShieldCheck className="size-6" />
            </span>
            <h2 id="privacy-title" className="mt-5 text-2xl font-semibold tracking-tight text-zinc-900">
              Your numbers stay yours
            </h2>
            <p className="mt-3 text-zinc-500">
              Every account is sealed off at the database level, so only you ever see your clients, invoices and income. A
              client sees only the invoice or quote you choose to share.
            </p>
          </div>
        </section>

        <section aria-labelledby="faq-title" className="border-t border-zinc-200 bg-surface py-20">
          <div className="mx-auto max-w-3xl px-4 sm:px-6">
            <SectionTitle id="faq-title" kicker="FAQ" title="Questions, answered" />
            <div className="mt-10 divide-y divide-zinc-200 rounded-xl ring-1 ring-zinc-200">
              {FAQ.map(({ q, a }) => (
                <details key={q} className="group px-5">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 font-medium text-zinc-900 [&::-webkit-details-marker]:hidden">
                    {q}
                    <ChevronDown className="size-4 shrink-0 text-zinc-400 transition-transform group-open:rotate-180" />
                  </summary>
                  <p className="pb-5 text-sm text-zinc-500">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="px-4 py-20 sm:px-6">
          <div className="relative mx-auto max-w-6xl overflow-hidden rounded-2xl bg-indigo-600 px-6 py-14 text-center sm:px-12">
            <div
              aria-hidden
              className="absolute inset-0 opacity-30"
              style={{ backgroundImage: 'radial-gradient(circle at 15% 20%, #a5b4fc 0, transparent 40%), radial-gradient(circle at 85% 80%, #312e81 0, transparent 45%)' }}
            />
            <div className="relative">
              <h2 className="text-3xl font-semibold tracking-tight text-white">Send your next invoice in minutes</h2>
              <p className="mx-auto mt-3 max-w-xl text-white/80">Free to use. Set up your business details once and you're ready.</p>
              <Link
                to={SIGNUP}
                className="mt-8 inline-flex h-11 items-center gap-2 rounded-lg bg-white px-5 text-sm font-semibold text-[#4338ca] shadow-sm transition-colors hover:bg-[#eef2ff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                Create your free account <ArrowRight className="size-4" />
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-200">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-8 text-sm text-zinc-500 sm:flex-row sm:px-6">
          <div className="flex items-center gap-3">
            <Logo />
            <span className="hidden sm:inline">· Built for freelancers</span>
          </div>
          <div className="flex items-center gap-5">
            <Link to="/login" className="hover:text-zinc-900">
              Sign in
            </Link>
            <Link to={SIGNUP} className="hover:text-zinc-900">
              Create account
            </Link>
            <span>© {new Date().getFullYear()}</span>
          </div>
        </div>
      </footer>
    </div>
  )
}

function Hero() {
  return (
    <section aria-labelledby="hero-title" className="relative overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-60"
        style={{ backgroundImage: 'radial-gradient(circle at 85% 10%, rgb(99 102 241 / 0.18) 0, transparent 45%)' }}
      />
      <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 pt-14 pb-20 sm:px-6 lg:grid-cols-2 lg:pt-20">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700">
            Quotes, invoices & receipts for freelancers
          </p>
          <h1 id="hero-title" className="mt-5 text-4xl font-semibold tracking-tight text-zinc-900 sm:text-5xl">
            Get paid for your work, without the paperwork.
          </h1>
          <p className="mt-5 max-w-lg text-lg text-zinc-500">
            Make a professional invoice in a minute, send it by email or WhatsApp, and turn it into a receipt when the money lands.
            Reminders and recurring invoices do the chasing for you.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to={SIGNUP} className={buttonClass('primary', 'md', 'h-11 px-5')}>
              Create free account <ArrowRight className="size-4" />
            </Link>
            <Link to="/login" className={buttonClass('secondary', 'md', 'h-11 px-5')}>
              Sign in
            </Link>
          </div>
          <ul className="mt-8 flex flex-wrap gap-x-5 gap-y-2 text-sm text-zinc-500">
            {['Free', 'No card needed', 'Works on your phone'].map((t) => (
              <li key={t} className="flex items-center gap-1.5">
                <Check className="size-4 text-emerald-600" /> {t}
              </li>
            ))}
          </ul>
        </div>

        <SamplePreview />
      </div>
    </section>
  )
}

/** The real invoice renderer with demo data; flip between the invoice and its paid receipt. */
function SamplePreview() {
  const [mode, setMode] = useState<DocMode>('invoice')
  const data = useMemo(() => sampleDoc(mode === 'receipt'), [mode])

  return (
    // min-w-0: the A4 paper is 794px wide before scaling; without this it stretches the grid column.
    <div className="mx-auto w-full max-w-[540px] min-w-0">
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-sm text-zinc-500">Live example</p>
        <div role="group" aria-label="Show as" className="inline-flex rounded-lg bg-zinc-100 p-1 text-sm font-medium">
          {(['invoice', 'receipt'] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={cx(
                'rounded-md px-3 py-1 transition-colors',
                mode === m ? 'bg-surface text-zinc-900 shadow-sm' : 'text-zinc-500 hover:text-zinc-900',
              )}
            >
              {m === 'receipt' ? 'Paid receipt' : 'Invoice'}
            </button>
          ))}
        </div>
      </div>
      <div
        role="img"
        aria-label={mode === 'receipt' ? 'Sample receipt marked PAID' : 'Sample invoice'}
        className="overflow-hidden rounded-xl shadow-xl shadow-zinc-900/10"
      >
        <div aria-hidden className="pointer-events-none select-none">
          <PaperPreview>
            <InvoiceDocument data={data} profile={SAMPLE_PROFILE} mode={mode} />
          </PaperPreview>
        </div>
      </div>
    </div>
  )
}

function SectionTitle({ id, kicker, title }: { id: string; kicker: string; title: string }) {
  return (
    <div className="text-center">
      <p className="text-sm font-semibold text-indigo-600">{kicker}</p>
      <h2 id={id} className="mt-2 text-3xl font-semibold tracking-tight text-zinc-900">
        {title}
      </h2>
    </div>
  )
}
