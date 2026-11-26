// Minimal rich text for free-text fields: **double asterisks** make text bold.

export interface TextSegment {
  text: string
  bold: boolean
}

const BOLD = /(\*\*[^*\n]+?\*\*)/g

/** Splits text into plain and bold runs. Bold never spans lines. */
export function boldSegments(input: string | null | undefined): TextSegment[] {
  if (!input) return []
  // split() with a capture group puts the matches at odd indexes.
  return input
    .split(BOLD)
    .map((part, i) => (i % 2 === 1 ? { text: part.slice(2, -2), bold: true } : { text: part, bold: false }))
    .filter((seg) => seg.text !== '')
}

/** Plain text with the bold markers removed (for titles, emails, etc.). */
export function stripBold(input: string | null | undefined): string {
  return (input ?? '').replace(BOLD, (m) => m.slice(2, -2))
}

/**
 * Wraps the selected text in ** (or removes it if already wrapped).
 * Returns the new value and the selection to restore.
 */
export function toggleBold(value: string, start: number, end: number): { value: string; start: number; end: number } {
  const before = value.slice(0, start)
  const selected = value.slice(start, end)
  const after = value.slice(end)

  // Already bold around the selection → unwrap.
  if (before.endsWith('**') && after.startsWith('**')) {
    return { value: before.slice(0, -2) + selected + after.slice(2), start: start - 2, end: end - 2 }
  }
  // Selection includes the markers → unwrap.
  if (selected.length > 4 && selected.startsWith('**') && selected.endsWith('**')) {
    const inner = selected.slice(2, -2)
    return { value: before + inner + after, start, end: start + inner.length }
  }
  // Keep surrounding spaces outside the markers ("  1234 " → "  **1234** ").
  const lead = selected.match(/^\s*/)![0]
  const trail = selected.match(/\s*$/)![0]
  const core = selected.slice(lead.length, selected.length - trail.length)
  if (!core) {
    const placeholder = 'bold text'
    const next = `${before}${selected}**${placeholder}**${after}`
    const s = before.length + selected.length + 2
    return { value: next, start: s, end: s + placeholder.length }
  }
  const next = `${before}${lead}**${core}**${trail}${after}`
  const s = before.length + lead.length + 2
  return { value: next, start: s, end: s + core.length }
}
