# Invoice App

Quotes, invoices and receipts for freelance work. Quote a price, send the invoice, record the payment, and send a receipt.

- **Quotes:** clients accept (with their name) or decline on a link; an accepted quote becomes an invoice in one click
- **Send from the app:** email invoices, receipts, reminders and quotes to the client, or send them on WhatsApp
- **Invoices:** line items, tax (VAT / SST / GST…), % or fixed discounts, any currency, automatic numbering (`INV-0001`…)
- **Receipts:** mark an invoice paid (date, method, reference) and switch it to a receipt with a PAID stamp
- **Partial payments:** record deposits and instalments; invoices show *Part-paid* and a balance due (on the PDF and share link too)
- **Payment QR:** upload your DuitNow (or any) QR; it shows on unpaid invoices with the amount and reference beside it
- **"I've paid":** a client can say so on the share link. You get told; nothing is marked paid until you record it
- **Expenses:** what you spend, by category, with a photo or PDF of the receipt
- **PDF:** **Download PDF** builds a crisp vector A4 file in the browser; **Print** gives a print-ready page (or *Save as PDF*)
- **Clients:** address book with lifetime value, last invoiced, payment habit and *Top client / Pays late / Dormant* badges
- **Dashboard:** outstanding, overdue, paid this month / this year, monthly goal progress and tax set-aside (on income minus expenses)
- **Insights:** income invoiced vs received, expenses and profit, income by client (dependency warning), who pays late, unpaid by age,
  90-day cash-flow forecast, rate helper
- **Recurring invoices:** "Make recurring" on any invoice; Supabase creates it every month on schedule (`pg_cron`),
  with `{month}` / `{year}` placeholders, and can email it to the client
- **Share links:** a private link your client opens to view and download the invoice or quote (no sign-in)
- **Alerts & reminders:** Telegram alerts for you, automatic payment-reminder emails for clients (see below)
- **Fast editing:** searchable client picker with per-client defaults (currency, tax, due days), line-item suggestions
  from past invoices, unsaved-changes protection (local autosave + restore), keyboard shortcuts (press `?`)
- **Lists:** sortable columns, multi-select (mark sent / mark paid / export / delete), per-row quick actions, Undo on delete
- **Invoice design:** accent colour and Classic / Bold / Minimal layouts for the page, PDF and share link
- **Backup:** full JSON backup and restore (adds, never overwrites; receipt files are not in it), clients CSV export/import
- **Ideas (optional, owner only):** tabs of cards with notes, links, pictures and due dates; turn a card into a quote.
  Hidden unless [set up](#ideas-optional)
- **CSV export**, bold text (`**like this**`), payment logos (CIMB, Maybank, RHB, DuitNow, TNG eWallet)
- **Your branding:** logo, business details and bank/payment info on every invoice
- **Accounts:** Better Auth on the app's own domain: email + password (with email confirmation and reset) and "Continue with Google";
  every user only ever sees their own data (Postgres Row Level Security)
- Responsive: works on phone, tablet and desktop

**Stack:** Vite + React + TypeScript + Tailwind CSS · Recharts · Better Auth · Supabase (Postgres + pg_cron + Edge Functions + Storage) ·
`@react-pdf/renderer` · Cloudflare Workers (static assets + `worker/` for `/api/*`) · Hyperdrive

## Run locally

```bash
npm install
npm run dev        # http://localhost:5173 (the Vite app and the Worker together)
```

The Worker needs secrets: run `powershell -ExecutionPolicy Bypass -File scripts\setup-auth.ps1` once (see **Sign-in** below).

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
| `payments` | money received; keeps the invoice's `amount_paid` and status right |
| `quotes` | quotes with their items (JSON), the client's answer, and the invoice made from it |
| `expenses` | money spent; `receipt_path` points at a file in Storage |
| `recurring_invoices` | monthly templates |
| `notification_settings` | alert and reminder choices |
| `notification_outbox` | queue and log of every alert and client email |

Receipt files are in the private Storage bucket `invoice-receipts` (created by `schema.sql`): one folder per user id, 2 MB
per file, 500 files per user. Deleting a user removes their rows, but not these files: delete the folder named after their id
in **Supabase → Storage** too.

### Ideas (optional)

The **Ideas** page belongs to one person. It uses two tables that are not in `schema.sql`, so a new project simply doesn't
have the page:

| Table | Purpose |
| --- | --- |
| `tabcard` | the tabs, in order |
| `ideas` | the cards; each card's notes are JSON in the card |

[`supabase/migrations/ideas.sql`](supabase/migrations/ideas.sql) updates an existing idea bank with those tables: it backs
them up first, locks them to the project's only `auth.users` account with Row Level Security, and is safe to re-run. The app
shows the page to whoever the database returns tabs to. Pictures go in the same private bucket as receipts.

Free-tier friendly: logos and QR codes are resized in the browser (≤ 200 KB), receipt photos are shrunk to a few hundred KB,
and text fields have length limits.

## Sign-in (Better Auth)

Sign-in runs in the Worker (`worker/auth.ts`, routes under `/api/auth/*`), so Google's account picker says
"continue to Invoice App" instead of the Supabase project address. Users and sessions live in `public.ba_*`
(RLS on, no grants: the browser can't read them). After sign-in, `GET /api/supabase-token` gives the browser a
one-hour Supabase token (`sub` = user id, signed with the project's legacy JWT secret), so every RLS policy and
`auth.uid()` works as before.

**One-time setup** (`scripts/setup-auth.ps1` asks for each value with hidden input, writes `.dev.vars`,
creates the Hyperdrive connection and stores the Worker secrets):

| Secret | Where it comes from |
| --- | --- |
| Session pooler URI | Supabase → **Connect** → Session pooler, with the database password |
| `GOOGLE_CLIENT_SECRET` | Google Cloud → project `invoice-app-518512` → Clients → **Invoice App (Better Auth)** |
| `SUPABASE_JWT_SECRET` | Supabase → Settings → JWT Keys → **Legacy JWT Secret** |
| `RESEND_API_KEY` | Resend (optional: without it, account emails are only logged and the app can't email clients) |
| `BETTER_AUTH_SECRET` | generated by the script |

The Google client's redirect URIs are `https://invoice-app.iamaleep.workers.dev/api/auth/callback/google` and
`http://localhost:5173/api/auth/callback/google`. The Google app is in **Testing**: only listed test users can use
Google sign-in until you click **Publish app** (Google Auth Platform → Audience).

Moving an existing project from Supabase Auth: run `supabase/migrations/better-auth.sql` once. It copies users who
own invoice-app data (same ids, their bcrypt passwords and Google links) and points the `user_id` foreign keys at
`ba_user`. `auth.users` is left alone (the other app in this Supabase project still uses it).

> Before Supabase retires the legacy JWT secret, move the token signing to Supabase's JWT signing keys.

### Switch to the new publishable key (before early 2027)

`.env` currently uses the legacy `anon` key. Supabase is retiring legacy keys, so replace `VITE_SUPABASE_PUBLISHABLE_KEY`
with the project's publishable key (**Settings → API Keys**, starts with `sb_publishable_`), then redeploy.

## Email

The Worker sends all email through Resend, from the verified domain in `EMAIL_FROM` (`wrangler.jsonc`):

- **Account emails** (confirm address, reset password): `worker/auth.ts`.
- **Client emails** (invoice, receipt, reminder, quote): `worker/clientEmail.ts`. **Send** in the app calls `POST /api/email`;
  automatic reminders and recurring invoices are queued in `notification_outbox` and sent by the Worker's own cron, every
  5 minutes. The client sees "*Your business* via Invoice App", and replies go to your business email. Emails link to the
  share page, where the client downloads the PDF; there are no attachments.
- **Alerts to you** ("client says paid", quote answered) when Telegram isn't connected.

Resend's free plan allows 100 emails a day and 3,000 a month. `EMAIL_DAILY_LIMIT` (80) and `EMAIL_DAILY_PER_USER` (30) in
`wrangler.jsonc` keep room for account emails. Past the limit, **Send** says so and queued emails wait for the next day (UTC).

With no `RESEND_API_KEY` (as in local dev), the app says email isn't set up and offers WhatsApp or your own mail app.

## Scheduled jobs and Edge Functions

`schema.sql` schedules three `pg_cron` jobs (see them with `select * from cron.job`):

| Job | When | What |
| --- | --- | --- |
| `invoice-app-recurring` | hourly at :05 | creates due recurring invoices |
| `invoice-app-due-alerts` | hourly at :10 | queues overdue alerts and client reminders |
| `invoice-app-notify` | every 5 min | calls `notify-dispatch` when a Telegram alert is queued |

Edge Functions live in `supabase/functions` (`telegram-webhook` must have **JWT verification off**, see `supabase/config.toml`):

```bash
npx supabase functions deploy notify-dispatch --project-ref pojgvkyzeyqpmsbimgcv
npx supabase functions deploy telegram-webhook --project-ref pojgvkyzeyqpmsbimgcv --no-verify-jwt
```

### Turning on Telegram alerts (one-time)

1. In Telegram, message **@BotFather** → `/newbot` → copy the bot token.
2. Supabase → **Edge Functions → Secrets** → add `TELEGRAM_BOT_TOKEN`.
3. In the app: **Settings → Notifications → Connect Telegram**, press **Start** in the bot, then **Send test**.

### Updating a project from before emails were sent by the Worker

Deploy in this order. The old `notify-dispatch` would pick up queued client emails and mark them "skipped".

1. `npx supabase functions deploy notify-dispatch --project-ref pojgvkyzeyqpmsbimgcv`
2. Run `supabase/schema.sql` in the SQL Editor.
3. `npm run deploy`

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
