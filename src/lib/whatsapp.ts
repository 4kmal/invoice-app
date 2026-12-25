/**
 * The number as WhatsApp wants it: digits with the country code, no "+". Null when the country isn't clear,
 * because a guess could open a chat with a stranger. Malaysian businesses can write 012-345 6789.
 */
export function whatsappNumber(phone: string | null | undefined, businessCurrency: string): string | null {
  const raw = (phone ?? '').trim()
  let digits = raw.replace(/\D/g, '')
  const international = raw.startsWith('+') || digits.startsWith('00')
  if (digits.startsWith('00')) digits = digits.slice(2)
  if (!international) {
    if (businessCurrency !== 'MYR') return null
    if (/^0\d{8,10}$/.test(digits)) digits = `6${digits}`
    else if (/^1\d{8,9}$/.test(digits)) digits = `60${digits}`
    else if (!/^60\d{8,10}$/.test(digits)) return null
  }
  // "+60 (0)12-345 6789" keeps the trunk 0 that must go.
  if (digits.startsWith('600')) digits = `60${digits.slice(3)}`
  return digits.length >= 8 && digits.length <= 15 ? digits : null
}

/** Opens WhatsApp with the message ready to send; without a usable number, WhatsApp asks who to send it to. */
export function whatsappUrl(phone: string | null | undefined, text: string, businessCurrency: string): string {
  return `https://wa.me/${whatsappNumber(phone, businessCurrency) ?? ''}?text=${encodeURIComponent(text)}`
}
