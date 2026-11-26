// Platform branding and bank detection shared by the on-screen invoice and the PDF.
// Each renderer imports the image files itself: the HTML version uses normal asset URLs,
// the PDF version inlines them (?inline) so they also work when rendering outside the browser.

/** Shown subtly in every invoice/receipt footer. */
export const POWERED_BY = {
  name: 'EXEPERT AI',
  url: 'https://www.exepert.com',
  site: 'exepert.com',
}

export type BankKey = 'cimb'

const BANKS: { key: BankKey; name: string; pattern: RegExp }[] = [
  { key: 'cimb', name: 'CIMB Bank', pattern: /\bCIMB\b/i },
]

/** Finds a known bank mentioned in the payment details, to show its logo. */
export function detectBank(paymentDetails?: string | null) {
  if (!paymentDetails) return null
  return BANKS.find((b) => b.pattern.test(paymentDetails)) ?? null
}
