// Chart colours (dataviz reference palette, validated on the app's white card surface).
// Series colours are for marks only — text always uses the ink tokens.
export const VIZ = {
  surface: '#ffffff',
  /** Categorical slot 1 — "Received" / single-series bars. */
  series1: '#2a78d6',
  /** Categorical slot 2 — "Invoiced". */
  series2: '#eb6834',
  /** Diverging poles for early (−) vs late (+) payment. */
  early: '#2a78d6',
  late: '#e34948',
  /** Lighter step of the blue ramp, for meter tracks. */
  track: '#cde2fb',
  grid: '#e1e0d9',
  axis: '#c3c2b7',
  muted: '#898781',
  ink: '#0b0b0b',
  ink2: '#52514e',
  /** Status palette — always shown with an icon + label, never colour alone. */
  status: { good: '#0ca30c', warning: '#fab219', serious: '#ec835a', critical: '#d03b3b' },
} as const
