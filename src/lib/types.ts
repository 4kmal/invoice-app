export type InvoiceStatus = 'draft' | 'unpaid' | 'paid'
export type DisplayStatus = InvoiceStatus | 'overdue'
export type DiscountType = 'percent' | 'amount'
export type DocMode = 'invoice' | 'receipt'

export interface BusinessProfile {
  user_id: string
  business_name: string | null
  email: string | null
  phone: string | null
  website: string | null
  address: string | null
  tax_id: string | null
  logo_data: string | null
  payment_details: string | null
  /** Keys from PAYMENT_LOGOS (lib/branding.ts) shown above the payment instructions. */
  payment_logos: string[]
  default_currency: string
  default_tax_label: string
  default_tax_rate: number
  default_due_days: number
  default_notes: string | null
  default_terms: string | null
  invoice_prefix: string
  next_invoice_number: number
  /** Planning: monthly income target in the default currency (null = not set). */
  monthly_goal: number | null
  /** Planning: % of received income to set aside for tax (0 = off). */
  tax_reserve_pct: number
  /** Planning: billable hours per month, for the rate helper (null = not set). */
  billable_hours: number | null
  /** IANA time zone, e.g. Asia/Kuala_Lumpur (used for "today" in schedules). */
  timezone: string
}

export interface Client {
  id: string
  user_id: string
  name: string
  company: string | null
  email: string | null
  phone: string | null
  address: string | null
  notes: string | null
  created_at: string
}

export type ClientInput = Pick<Client, 'name' | 'company' | 'email' | 'phone' | 'address' | 'notes'> & {
  id?: string
}

export interface LineItem {
  description: string
  quantity: number
  unit_price: number
}

export interface Invoice {
  id: string
  user_id: string
  client_id: string | null
  client_name: string | null
  client_company: string | null
  client_email: string | null
  client_phone: string | null
  client_address: string | null
  number: string
  status: InvoiceStatus
  issue_date: string
  due_date: string | null
  currency: string
  tax_label: string
  tax_rate: number
  discount_type: DiscountType
  discount_value: number
  notes: string | null
  terms: string | null
  paid_at: string | null
  payment_method: string | null
  payment_reference: string | null
  subtotal: number
  total: number
  created_at: string
  updated_at: string
}

export interface InvoiceWithItems extends Invoice {
  invoice_items: (LineItem & { id: string; position: number })[]
}

export type InvoiceSummary = Pick<
  Invoice,
  | 'id'
  | 'number'
  | 'status'
  | 'issue_date'
  | 'due_date'
  | 'currency'
  | 'total'
  | 'client_id'
  | 'client_name'
  | 'client_company'
  | 'paid_at'
  | 'created_at'
>

/** Fields sent to the save_invoice RPC. Blank `number` = auto-assign. */
export type InvoiceDraft = Pick<
  Invoice,
  | 'client_id'
  | 'client_name'
  | 'client_company'
  | 'client_email'
  | 'client_phone'
  | 'client_address'
  | 'number'
  | 'status'
  | 'issue_date'
  | 'due_date'
  | 'currency'
  | 'tax_label'
  | 'tax_rate'
  | 'discount_type'
  | 'discount_value'
  | 'notes'
  | 'terms'
  | 'paid_at'
  | 'payment_method'
  | 'payment_reference'
> & { id?: string }

/** Everything the invoice/receipt renderers need. */
export interface DocData extends Omit<InvoiceDraft, 'id' | 'client_id'> {
  items: LineItem[]
}
