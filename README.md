# Invoice App

Invoices and receipts for freelance work. Create an invoice, send it as a PDF, record the payment, and send a receipt.

- **Invoices:** line items, tax (VAT / SST / GST…), % or fixed discounts, any currency, automatic numbering (`INV-0001`…)
- **Receipts:** mark an invoice paid (date, method, reference) and switch it to a receipt with a PAID stamp
- **PDF:** **Download PDF** builds a crisp vector A4 file in the browser; **Print** gives a print-ready page (or *Save as PDF*)
- **Clients:** address book with per-client invoice history and unpaid totals
- **Dashboard:** outstanding, overdue, paid this month / this year
- **Your branding:** logo, business details and bank/payment info on every invoice
- **Accounts:** email + password sign-up; every user only ever sees their own data (Postgres Row Level Security)
- Responsive: works on phone, tablet and desktop

**Stack:** Vite + React + TypeScript + Tailwind CSS · Supabase (Postgres + Auth) · `@react-pdf/renderer` · Cloudflare Workers (static assets)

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
