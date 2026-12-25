// Chart colours (dataviz reference palette, validated on the app's white card surface).
// Neutrals are CSS variables (index.css) so charts follow light/dark mode; series colours read on both.
// Series colours are for marks only — text always uses the ink tokens.
export const VIZ = {
  surface: 'var(--viz-surface)',
  /** Categorical slot 1 — "Received" / single-series bars. */
  series1: '#2a78d6',
  /** Categorical slot 2 — "Invoiced". */
  series2: '#eb6834',
  /** Categorical slot 3 — "Expenses". */
  series3: '#00a888',
  /** Diverging poles for early (−) vs late (+) payment. */
  early: '#2a78d6',
  late: '#e34948',
  /** Lighter step of the blue ramp, for meter tracks. */
  track: 'var(--viz-track)',
  grid: 'var(--viz-grid)',
  axis: 'var(--viz-axis)',
  muted: 'var(--viz-muted)',
  ink: 'var(--viz-ink)',
  ink2: 'var(--viz-ink2)',
  /** Status palette — always shown with an icon + label, never colour alone. */
  status: { good: '#0ca30c', warning: '#fab219', serious: '#ec835a', critical: '#d03b3b' },
} as const
