// Demo data for the public landing page: a realistic invoice rendered with the real InvoiceDocument.
import { addDaysISO, todayISO } from './format'
import type { BusinessProfile, DocData } from './types'

export const SAMPLE_PROFILE: BusinessProfile = {
  user_id: 'sample',
  business_name: 'Aina Rahman Studio',
  email: 'hello@ainarahman.my',
  phone: '+60 12-345 6789',
  website: 'ainarahman.my',
  address: '12, Jalan Telawi 3\nBangsar Baru\n59100 Kuala Lumpur',
  tax_id: 'SST No. W10-1808-32000123',
  logo_data: null,
  payment_details: 'Maybank · **5141 2345 6789**\nAina Rahman Studio\nDuitNow / TNG: +60 12-345 6789',
  payment_logos: ['maybank', 'duitnow', 'tng'],
  payment_qr: null,
  default_currency: 'MYR',
  default_tax_label: 'SST',
  default_tax_rate: 8,
  default_due_days: 14,
  default_notes: null,
  default_terms: null,
  invoice_prefix: 'INV-',
  next_invoice_number: 43,
  quote_prefix: 'QUO-',
  next_quote_number: 1,
  monthly_goal: null,
  tax_reserve_pct: 0,
  billable_hours: null,
  timezone: 'Asia/Kuala_Lumpur',
  invoice_accent: '#4f46e5',
  invoice_layout: 'classic',
}

/** Dated from today so the demo never looks stale. */
export function sampleDoc(paid: boolean): DocData {
  const issue = todayISO()
  return {
    client_name: 'Daniel Lim',
    client_company: 'Kopi Kita Sdn. Bhd.',
    client_email: 'daniel@kopikita.com.my',
    client_phone: null,
    client_address: 'Lot 3A, Jalan Maarof\n59000 Kuala Lumpur',
    number: 'INV-0042',
    status: paid ? 'paid' : 'unpaid',
    issue_date: issue,
    due_date: addDaysISO(issue, 14),
    currency: 'MYR',
    tax_label: 'SST',
    tax_rate: 8,
    discount_type: 'percent',
    discount_value: 0,
    notes: 'Thank you for your business!',
    terms: null,
    paid_at: paid ? issue : null,
    payment_method: paid ? 'DuitNow' : null,
    payment_reference: paid ? 'DN-88213' : null,
    items: [
      { description: 'Brand identity\n**Logo**, colour palette and type system', quantity: 1, unit_price: 3800 },
      { description: 'Website design\nHome, menu and contact pages', quantity: 3, unit_price: 950 },
      { description: 'Social media templates', quantity: 10, unit_price: 45 },
    ],
  }
}
