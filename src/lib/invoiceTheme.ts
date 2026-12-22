import type { BusinessProfile } from './types'

export type InvoiceLayout = 'classic' | 'bold' | 'minimal'

export const DEFAULT_ACCENT = '#4f46e5'

export const ACCENT_PRESETS: { name: string; hex: string }[] = [
  { name: 'Indigo', hex: '#4f46e5' },
  { name: 'Blue', hex: '#2563eb' },
  { name: 'Teal', hex: '#0d9488' },
  { name: 'Green', hex: '#15803d' },
  { name: 'Amber', hex: '#b45309' },
  { name: 'Red', hex: '#dc2626' },
  { name: 'Rose', hex: '#be185d' },
  { name: 'Charcoal', hex: '#27272a' },
]

export const LAYOUTS: { key: InvoiceLayout; label: string; description: string }[] = [
  { key: 'classic', label: 'Classic', description: 'Clean lines, coloured title' },
  { key: 'bold', label: 'Bold', description: 'Coloured header band and total' },
  { key: 'minimal', label: 'Minimal', description: 'No rules, light type' },
]

const HEX = /^#[0-9a-f]{6}$/i

export const isHexColor = (s: string | null | undefined): s is string => !!s && HEX.test(s)

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

const toHex = (c: number[]) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`

/** `amount` of the way from `a` to white. */
function towardWhite(hex: string, amount: number): string {
  return toHex(rgb(hex).map((v) => v + (255 - v) * amount))
}

/** Relative luminance (WCAG). */
function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export interface InvoiceTheme {
  layout: InvoiceLayout
  /** Title, highlights and (Bold) header band. */
  accent: string
  /** Text on an accent background: white, or near-black for light accents. */
  onAccent: string
  /** A pale wash of the accent (amount-due box in Bold). */
  tint: string
  /** Accent darkened enough to read as text on white (light custom colours). */
  accentText: string
}

export function invoiceTheme(p: Partial<Pick<BusinessProfile, 'invoice_accent' | 'invoice_layout'>>): InvoiceTheme {
  const accent = isHexColor(p.invoice_accent) ? p.invoice_accent.toLowerCase() : DEFAULT_ACCENT
  const layout: InvoiceLayout = p.invoice_layout === 'bold' || p.invoice_layout === 'minimal' ? p.invoice_layout : 'classic'
  const light = luminance(accent) > 0.45
  return {
    layout,
    accent,
    onAccent: light ? '#18181b' : '#ffffff',
    tint: towardWhite(accent, 0.9),
    accentText: light ? toHex(rgb(accent).map((v) => v * 0.55)) : accent,
  }
}
