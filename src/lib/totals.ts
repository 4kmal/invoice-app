import type { DiscountType, LineItem } from './types'

/** First line of an item description is its name; any further lines are smaller detail text. */
export function splitDescription(description: string): [string, string] {
  const [title = '', ...rest] = (description ?? '').split('\n')
  return [title.trim(), rest.join('\n').trim()]
}

/**
 * To 2 decimals, halves away from zero, exactly like Postgres round(n, 2). The toPrecision step removes the
 * float error that would otherwise round 3.3 × 1242.05 = 4098.765 down to 4098.76.
 */
export const round2 = (n: number) => (Math.sign(n) * Math.round(Number((Math.abs(n) * 100).toPrecision(15)))) / 100 || 0

export function lineAmount(item: Pick<LineItem, 'quantity' | 'unit_price'>): number {
  return round2((Number(item.quantity) || 0) * (Number(item.unit_price) || 0))
}

export interface Totals {
  subtotal: number
  discount: number
  tax: number
  total: number
}

/** Must match the totals block in supabase/schema.sql (save_invoice). */
export function computeTotals(
  items: Pick<LineItem, 'quantity' | 'unit_price'>[],
  discountType: DiscountType,
  discountValue: number,
  taxRate: number,
): Totals {
  const subtotal = round2(items.reduce((sum, item) => sum + lineAmount(item), 0))
  const value = Math.max(Number(discountValue) || 0, 0)
  let discount = discountType === 'percent' ? round2((subtotal * Math.min(value, 100)) / 100) : round2(value)
  discount = Math.min(Math.max(discount, 0), Math.max(subtotal, 0))
  const tax = round2(((subtotal - discount) * (Number(taxRate) || 0)) / 100)
  const total = round2(subtotal - discount + tax)
  return { subtotal, discount, tax, total }
}
