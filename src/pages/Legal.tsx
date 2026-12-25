import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ArrowLeft } from 'lucide-react'
import { Logo } from '../components/AppLayout'

const CONTACT = 'iamaleep@gmail.com'
const UPDATED = '26 December 2026'

function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
      <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-zinc-500 hover:text-zinc-900">
        <ArrowLeft className="size-4" /> Back to home
      </Link>
      <Logo className="mt-8" />
      <h1 className="mt-8 text-3xl font-semibold tracking-tight text-zinc-900">{title}</h1>
      <p className="mt-2 text-sm text-zinc-500">Last updated {UPDATED}</p>
      <div className="mt-8 space-y-6 text-sm leading-relaxed text-zinc-700 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-zinc-900 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
        {children}
      </div>
    </div>
  )
}

export function Privacy() {
  return (
    <LegalPage title="Privacy Policy">
      <p>
        Invoice App helps freelancers create quotes, invoices and receipts. This page explains what we collect, why, and who
        processes it for us.
      </p>
      <section className="space-y-2">
        <h2>What we collect</h2>
        <ul>
          <li>Your account: email address, a hashed password, and, if you sign in with Google, your name, email and profile picture from Google.</li>
          <li>What you enter: business details, clients, quotes, invoices, payments, expenses and settings.</li>
          <li>Files you add: your logo, payment QR code, and photos or PDFs of expense receipts.</li>
          <li>Emails sent to your clients from the app: the address, what it was about, and whether it was sent.</li>
          <li>
            What your clients enter on a link you shared: a payment reference when they tell you they’ve paid, and their name
            and message when they accept or decline a quote. We pass it on to you.
          </li>
          <li>Basic technical logs (such as IP address and browser) kept by our hosting providers for security.</li>
        </ul>
      </section>
      <section className="space-y-2">
        <h2>How we use it</h2>
        <p>
          Only to run the app: signing you in, storing and showing your records, sending the emails you send or schedule
          and the alerts you turn on, and keeping the service secure. We don’t sell your data or use it for advertising.
        </p>
      </section>
      <section className="space-y-2">
        <h2>Who processes it</h2>
        <ul>
          <li>Supabase stores the database and your receipt files. Each account can only read its own.</li>
          <li>Cloudflare hosts the app, handles sign-in and prepares the emails.</li>
          <li>Google, if you choose to sign in with Google.</li>
          <li>
            Resend delivers account emails, and the quotes, invoices, receipts and reminders you email to clients. It gets
            the client’s name and email address and the text of the email.
          </li>
          <li>Telegram delivers your alerts if you connect it. WhatsApp opens only when you choose to send a message with it.</li>
        </ul>
      </section>
      <section className="space-y-2">
        <h2>Sharing invoices and quotes</h2>
        <p>
          A share link shows that one invoice or quote to anyone who has the link. Reset the link at any time and the old
          one stops working. Expenses and receipt files are never on a share link.
        </p>
      </section>
      <section className="space-y-2">
        <h2>Your choices</h2>
        <p>
          You can export your data from Settings at any time, and open or save each receipt file from Expenses. To delete your account and all its data, email{' '}
          <a href={`mailto:${CONTACT}`} className="text-indigo-600 underline underline-offset-2">{CONTACT}</a>.
        </p>
      </section>
    </LegalPage>
  )
}

export function Terms() {
  return (
    <LegalPage title="Terms of Service">
      <p>By using Invoice App you agree to these terms.</p>
      <section className="space-y-2">
        <h2>The service</h2>
        <p>
          Invoice App is provided free of charge, as is, without warranties. We may change or stop features, and will
          try to give notice before removing anything you rely on.
        </p>
      </section>
      <section className="space-y-2">
        <h2>Your account and content</h2>
        <ul>
          <li>Keep your sign-in details safe; you’re responsible for activity on your account.</li>
          <li>You own the invoices and data you create. You’re responsible for their accuracy and for the taxes on them.</li>
          <li>Don’t use the app for fraud, spam, or anything unlawful. We may suspend accounts that do.</li>
        </ul>
      </section>
      <section className="space-y-2">
        <h2>Liability</h2>
        <p>
          We aren’t liable for indirect losses, lost income, or errors in invoices you create. Keep your own copies of
          important records (Settings → Data lets you export everything).
        </p>
      </section>
      <section className="space-y-2">
        <h2>Contact</h2>
        <p>
          Questions:{' '}
          <a href={`mailto:${CONTACT}`} className="text-indigo-600 underline underline-offset-2">{CONTACT}</a>.
        </p>
      </section>
    </LegalPage>
  )
}
