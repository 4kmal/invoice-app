// Platform branding and the payment-logo registry shared by the on-screen invoice, the PDF and Settings.
// Each renderer imports the image files itself (see paymentLogoUrls.ts and InvoicePdf.tsx):
// the HTML version uses normal asset URLs, the PDF inlines them so they also work outside the browser.
//
// To add a logo: put a PNG in src/assets/payments/<key>.png, add an entry below, and add the
// import to both src/lib/paymentLogoUrls.ts and src/components/InvoicePdf.tsx.

import type { BusinessProfile, DocMode, InvoiceStatus } from './types'

/** What each document is called: on the page, in the PDF and in file names. */
export const DOC_TITLES: Record<DocMode, string> = { invoice: 'Invoice', receipt: 'Receipt', quote: 'Quote' }

/** Shown subtly in every invoice/receipt footer. */
export const POWERED_BY = {
  name: 'EXEPERT AI',
  url: 'https://www.exepert.com',
  site: 'exepert.com',
}

/**
 * The payment QR, when it belongs on this invoice: only while money is owed, and only in the business's own
 * currency, which is all its bank's QR can take.
 */
export function paymentQr(
  profile: Pick<BusinessProfile, 'payment_qr' | 'default_currency'>,
  invoice: { status: InvoiceStatus; currency: string },
  owed: number,
): string | null {
  return invoice.status !== 'paid' && owed > 0 && invoice.currency === profile.default_currency ? profile.payment_qr || null : null
}

export type PaymentLogoKey = 'cimb' | 'maybank' | 'rhb' | 'duitnow' | 'tng'

export interface PaymentLogo {
  key: PaymentLogoKey
  name: string
  kind: 'Bank' | 'E-wallet' | 'Transfer'
  /** Square/stacked logos are drawn taller than wide wordmarks so both read at a similar size. */
  shape: 'wide' | 'square'
}

/** Logos people can pick in Settings → Getting paid. Order here is the order they appear on invoices. */
export const PAYMENT_LOGOS: PaymentLogo[] = [
  { key: 'cimb', name: 'CIMB Bank', kind: 'Bank', shape: 'wide' },
  { key: 'maybank', name: 'Maybank', kind: 'Bank', shape: 'wide' },
  { key: 'rhb', name: 'RHB Bank', kind: 'Bank', shape: 'wide' },
  { key: 'duitnow', name: 'DuitNow', kind: 'Transfer', shape: 'square' },
  { key: 'tng', name: "Touch 'n Go eWallet", kind: 'E-wallet', shape: 'square' },
]

/** The chosen logos, in registry order, ignoring unknown keys. */
export function selectedPaymentLogos(keys?: readonly string[] | null): PaymentLogo[] {
  if (!keys?.length) return []
  return PAYMENT_LOGOS.filter((l) => keys.includes(l.key))
}
