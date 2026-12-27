// The text format of idea notes: plain text with **bold**, "- " and "1. " lists, [names](https://…) and bare
// web addresses. Notes from the old Idea Bank app are HTML and are converted here. They are only ever drawn
// as text (components/NoteText.tsx), never put into the page as HTML.

const SAFE_URL = /^(https?:\/\/|mailto:)/i
const BLOCKS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE', 'SECTION', 'ARTICLE', 'LI'])
const IGNORED = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'IFRAME', 'OBJECT', 'NOSCRIPT', 'TITLE'])

// The old app didn't show a list's own numbers and dots, so some were typed in as well.
const TYPED_MARKER = /^([-•*]|\d+[.)-])\s/

const bare = (url: string) => url.trim().replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')

function boldLine(line: string): string {
  const [, lead, core, trail] = /^(\s*)(.*?)(\s*)$/s.exec(line)!
  return core && !core.includes('**') ? `${lead}**${core}**${trail}` : line
}

function link(el: Element): string {
  const raw = (el.textContent ?? '').replace(/\s+/g, ' ')
  const href = (el.getAttribute('href') ?? '').trim()
  const text = raw.trim()
  if (!SAFE_URL.test(href)) return inside(el)
  const url = href.replace(/\s/g, '%20')
  const named = text && bare(text) !== bare(href)
  // A bracket in the address would end [name](address) early.
  const out = named ? `[${text.replace(/\[/g, '(').replace(/\]/g, ')')}](${url.replace(/\(/g, '%28').replace(/\)/g, '%29')})` : url
  return `${/^\s/.test(raw) ? ' ' : ''}${out}${/\s$/.test(raw) ? ' ' : ''}`
}

const inside = (el: Node): string => [...el.childNodes].map(inline).join('')

function inline(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').replace(/\u00a0/g, ' ')
  if (node.nodeType !== Node.ELEMENT_NODE || IGNORED.has(node.nodeName)) return ''
  const el = node as Element
  switch (el.nodeName) {
    case 'BR':
      return '\n'
    case 'A':
      return link(el)
    case 'B':
    case 'STRONG':
      return inside(el).split('\n').map(boldLine).join('\n')
    case 'IMG': {
      const src = el.getAttribute('src') ?? ''
      return SAFE_URL.test(src) ? src : ''
    }
    default:
      return inside(el)
  }
}

function lines(el: Node): string[] {
  const out: string[] = []
  let run = ''
  const endRun = () => {
    if (run.trim()) out.push(...run.split('\n').map((s) => s.trim()))
    run = ''
  }
  for (const node of el.childNodes) {
    if (node.nodeName === 'UL' || node.nodeName === 'OL') {
      endRun()
      let n = Number((node as Element).getAttribute('start')) || 1
      for (const item of (node as Element).children) {
        const body = lines(item)
        const at = body.findIndex(Boolean)
        if (at < 0) continue // empty, or it only held a picture
        const [first, ...rest] = body.slice(at)
        const marker = node.nodeName === 'OL' ? `${n++}. ` : '- '
        out.push(TYPED_MARKER.test(first) ? first : marker + first, ...rest.map((r) => `  ${r}`))
      }
    } else if (BLOCKS.has(node.nodeName)) {
      endRun()
      const block = lines(node)
      out.push(...(block.length ? block : ['']))
    } else run += inline(node)
  }
  endRun()
  return out
}

/** The old app's HTML as note text. DOMParser documents are inert: scripts don't run and nothing is fetched. */
export function htmlToText(html: string): string {
  const body = new DOMParser().parseFromString(html, 'text/html').body
  return lines(body).join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\s+$/g, '')
}

// ---------------------------------------------------------------------------
// Reading note text
// ---------------------------------------------------------------------------

export interface Run {
  text: string
  bold?: boolean
  href?: string
}

const TOKEN = /\*\*([^*\n]+?)\*\*|\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^\s()]+)\)|(https?:\/\/[^\s<>"]+)/gi

/** "https://www.example.com/a/" → "example.com/a", shortened when long. */
export function prettyUrl(url: string): string {
  const s = bare(url.replace(/^mailto:/i, ''))
  return s.length > 60 ? `${s.slice(0, 57)}…` : s
}

/** One line split into plain, bold and link parts. A link is always http(s) or mailto. */
export function runs(line: string, bold = false): Run[] {
  const out: Run[] = []
  const push = (r: Run) => r.text && out.push(bold ? { ...r, bold } : r)
  let at = 0
  for (const m of line.matchAll(TOKEN)) {
    push({ text: line.slice(at, m.index) })
    at = m.index + m[0].length
    if (m[1] !== undefined) out.push(...runs(m[1], true))
    else if (m[2] !== undefined) push({ text: m[2], href: m[3] })
    else {
      // "(see https://a.com/x)." → the full stop and the bracket belong to the sentence.
      let url = m[4].replace(/[.,;:!?'*]+$/, '')
      if (url.endsWith(')') && !url.includes('(')) url = url.replace(/\)+$/, '').replace(/[.,;:!?]+$/, '')
      push({ text: prettyUrl(url), href: url })
      push({ text: m[4].slice(url.length) })
    }
  }
  push({ text: line.slice(at) })
  return out
}

export type Block = { kind: 'text' | 'bullet' | 'number'; marker?: string; depth: number; line: string } | { kind: 'gap' }

export function noteBlocks(text: string): Block[] {
  return text.split('\n').map((raw): Block => {
    if (!raw.trim()) return { kind: 'gap' }
    const [, space, marker, line] = /^(\s*)(?:([-•*]|\d+[.)])\s+)?(.*)$/.exec(raw)!
    const depth = Math.min(Math.floor(space.length / 2), 4)
    if (!marker) return { kind: 'text', depth, line }
    return /\d/.test(marker) ? { kind: 'number', marker, depth, line } : { kind: 'bullet', depth, line }
  })
}

/** Without the markers. `links: 'full'` keeps each address next to its name (for exports). */
export function plainText(text: string, links: 'name' | 'full' = 'name'): string {
  return text
    .replace(/\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^\s()]+)\)/gi, links === 'full' ? '$1 ($2)' : '$1')
    .replace(/\*\*([^*\n]+?)\*\*/g, '$1')
}
