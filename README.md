# Invoice App

Invoices and receipts for freelance work. Create an invoice, send it as a PDF, record the payment, and send a receipt.

- **Invoices:** line items, tax (VAT / SST / GST…), % or fixed discounts, any currency, automatic numbering (`INV-0001`…)
- **Receipts:** mark an invoice paid (date, method, reference) and switch it to a receipt with a PAID stamp
- **PDF:** **Download PDF** builds a crisp vector A4 file in the browser; **Print** gives a print-ready page (or *Save as PDF*)
- **Clients:** address book with lifetime value, last invoiced, payment habit and *Top client / Pays late / Dormant* badges
- **Dashboard:** outstanding, overdue, paid this month / this year, monthly goal progress and tax set-aside
- **Insights:** income invoiced vs received, income by client (dependency warning), who pays late, unpaid by age,
  90-day cash-flow forecast, rate helper
- **Recurring invoices:** "Make recurring" on any invoice; Supabase creates it every month on schedule (`pg_cron`),
  with `{month}` / `{year}` placeholders
- **Share links:** a private link your client opens to view and download the invoice (no sign-in)
- **Alerts & reminders:** Telegram alerts for you, automatic payment-reminder emails for clients (see below)
- **CSV export**, bold text (`**like this**`), payment logos (CIMB, Maybank, RHB, DuitNow, TNG eWallet)
- **Your branding:** logo, business details and bank/payment info on every invoice
- **Accounts:** email + password sign-up; every user only ever sees their own data (Postgres Row Level Security)
- Responsive: works on phone, tablet and desktop

**Stack:** Vite + React + TypeScript + Tailwind CSS · Recharts · Supabase (Postgres + Auth + pg_cron + Edge Functions) ·
`@react-pdf/renderer` · Cloudflare Workers (static assets)

## Run locally

```bash
npm install
npm run dev        # http://localhost:5173
```

`.env` holds the Supabase URL and the public browser key. Both are safe to commit because all tables use RLS.
To use a different Supabase project, copy `.env.example` and fill in your own values.

## Database

The whole schema is in [`supabase/schema.sql`](supabase/schema.sql): tables, RLS policies, auto-numbering trigger,
and the `save_invoice` function. It is safe to re-run. To set up a new project, paste it into
**Supabase → SQL Editor → Run**.

| Table | Purpose |
| --- | --- |
| `business_profiles` | one row per user: business details, logo, payment info, invoice defaults, numbering |
| `clients` | address book |
| `invoices` | invoice header, status (`draft` / `unpaid` / `paid`), payment info, stored totals |
| `invoice_items` | line items |

Free-tier friendly: logos are resized in the browser (≤ 200 KB) and text fields have length limits.

## Supabase auth settings to check

In **Authentication → URL Configuration**:

- Add `http://localhost:5173/**` and your production URL (e.g. `https://invoice-app.<you>.workers.dev/**`) to **Redirect URLs**,
  so confirmation and password-reset emails link back to this app.

In **Authentication → Sign In / Providers → Email**:

- **Confirm email** is on. Supabase's built-in mailer only sends to your project's team members and is heavily
  rate-limited. If other people will sign up, either add custom SMTP (Authentication → Emails → SMTP, e.g. Resend's free tier)
  or turn off **Confirm email**.

> This Supabase project is shared with another app, so auth users are shared too: an account created in one app can sign in to the other.
> Each app's data stays separate (different tables).

### Switch to the new publishable key (before early 2027)

`.env` currently uses the legacy `anon` key. Supabase is retiring legacy keys, so replace `VITE_SUPABASE_PUBLISHABLE_KEY`
with the project's publishable key (**Settings → API Keys**, starts with `sb_publishable_`), then redeploy.

## Scheduled jobs and Edge Functions

`schema.sql` schedules three `pg_cron` jobs (see them with `select * from cron.job`):

| Job | When | What |
| --- | --- | --- |
| `invoice-app-recurring` | hourly at :05 | creates due recurring invoices |
| `invoice-app-due-alerts` | hourly at :10 | queues overdue alerts and client reminders |
| `invoice-app-notify` | every 5 min | calls `notify-dispatch` when something is queued |

Edge Functions live in `supabase/functions` (`telegram-webhook` must have **JWT verification off**, see `supabase/config.toml`):

```bash
npx supabase functions deploy notify-dispatch --project-ref pojgvkyzeyqpmsbimgcv
npx supabase functions deploy telegram-webhook --project-ref pojgvkyzeyqpmsbimgcv --no-verify-jwt
```

### Turning on Telegram alerts (one-time)

1. In Telegram, message **@BotFather** → `/newbot` → copy the bot token.
2. Supabase → **Edge Functions → Secrets** → add `TELEGRAM_BOT_TOKEN`.
3. In the app: **Settings → Notifications → Connect Telegram**, press **Start** in the bot, then **Send test**.

### Turning on client payment reminders (one-time)

1. Create a free [Resend](https://resend.com) account and verify your sending domain (e.g. `exepert.com`; it adds a few DNS records).
2. Supabase → **Edge Functions → Secrets** → add `RESEND_API_KEY` (optional: `EMAIL_FROM`, default `Invoices <invoices@exepert.com>`).
3. In the app: **Settings → Notifications → Send reminders automatically**.

## Deploy to Cloudflare

`wrangler.jsonc` serves `dist/` as a single-page app on Cloudflare Workers.

**Option A: automatic deploys from GitHub (recommended)**

1. Cloudflare dashboard → **Workers & Pages → Create → Import a repository** → pick `4kmal/invoice-app`.
2. Build command: `npm run build` · Deploy command: `npx wrangler deploy`.
3. Every push to `main` redeploys. Add the resulting `*.workers.dev` URL (or your custom domain) to Supabase Redirect URLs.

**Option B: deploy from your machine**

```bash
npx wrangler login
npm run deploy
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | dev server with hot reload |
| `npm run build` | typecheck + production build to `dist/` |
| `npm run preview` | serve the production build locally |
| `npm run deploy` | build and deploy to Cloudflare |
