// The text format of idea notes: plain text with **bold**, *italic*, ->centred<- and ->right-aligned-> lines,
// [names](https://…) and bare web addresses. "- " and "1. " are just typed. Notes from the old Idea Bank app are
// HTML and are converted here. They are only ever drawn as text (components/NoteText.tsx), never put into the
// page as HTML.

export const SAFE_URL = /^(https?:\/\/|mailto:)/i
const BLOCKS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE', 'SECTION', 'ARTICLE', 'UL', 'OL', 'LI'])
const IGNORED = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'IFRAME', 'OBJECT', 'NOSCRIPT', 'TITLE'])

interface Piece {
  text: string
  bold: boolean
  italic: boolean
}

/** "" when it can't be a link. */
function link(el: Element): string {
  const raw = (el.textContent ?? '').replace(/\s+/g, ' ')
  const href = (el.getAttribute('href') ?? '').trim()
  const text = raw.trim()
  if (!SAFE_URL.test(href)) return ''
  const url = href.replace(/\s/g, '%20')
  const named = text && text.replace(/\/$/, '') !== href.replace(/\/$/, '')
  // A bracket in the address would end [name](address) early.
  const out = named ? `[${text.replace(/\[/g, '(').replace(/\]/g, ')')}](${url.replace(/\(/g, '%28').replace(/\)/g, '%29')})` : url
  return `${/^\s/.test(raw) ? ' ' : ''}${out}${/\s$/.test(raw) ? ' ' : ''}`
}

function collect(node: Node, bold: boolean, italic: boolean, out: Piece[]) {
  if (node.nodeType === Node.TEXT_NODE) return void out.push({ text: (node.textContent ?? '').replace(/\u00a0/g, ' '), bold, italic })
  if (node.nodeType !== Node.ELEMENT_NODE || IGNORED.has(node.nodeName)) return
  const el = node as Element
  const name = el.nodeName
  if (name === 'BR') return void out.push({ text: '\n', bold, italic })
  if (name === 'IMG') {
    const src = el.getAttribute('src') ?? ''
    if (SAFE_URL.test(src)) out.push({ text: src, bold, italic })
    return
  }
  const url = name === 'A' && link(el)
  if (url) return void out.push({ text: url, bold: bold || !!el.querySelector('b, strong'), italic: italic || !!el.querySelector('i, em') })
  for (const child of el.childNodes) collect(child, bold || name === 'B' || name === 'STRONG', italic || name === 'I' || name === 'EM', out)
}

const WORD = /^[\p{L}\p{N}]{2}$/u

/** The pieces as one text, with the asterisks around the words and not around the spaces. */
function join(pieces: Piece[]): string {
  const merged: Piece[] = []
  for (const p of pieces) {
    const last = merged.at(-1)
    if (last && last.bold === p.bold && last.italic === p.italic) last.text += p.text
    else merged.push({ ...p })
  }
  return merged
    .map(({ text, bold, italic }, i) => {
      const stars = `${bold ? '**' : ''}${italic ? '*' : ''}`
      // *Part* of a word can't be italic: "5*3*2" must stay what it is.
      const inWord = WORD.test(`${merged[i - 1]?.text.at(-1)}${text[0]}`) || WORD.test(`${text.at(-1)}${merged[i + 1]?.text[0]}`)
      if (!stars || (stars === '*' && inWord)) return text
      return text
        .split('\n')
        .map((line) => {
          const [, lead, core, trail] = /^(\s*)(.*?)(\s*)$/s.exec(line)!
          return core && !core.includes('*') ? `${lead}${stars}${core}${stars}${trail}` : line
        })
        .join('\n')
    })
    .join('')
}

type Align = 'center' | 'right'
const ALIGNED = /^->(.*\S.*)(<-|->)$/

/** "->Title<-" → "Title", centred. */
export function readLine(raw: string): { line: string; align?: Align } {
  const m = ALIGNED.exec(raw)
  return m ? { line: m[1], align: m[2] === '<-' ? 'center' : 'right' } : { line: raw }
}

function align(block: Node, line: string): string {
  const side = (block as HTMLElement).style.textAlign || (block as Element).getAttribute('align')
  if (!line.trim() || (side !== 'center' && side !== 'right') || ALIGNED.test(line)) return line
  return side === 'center' ? `->${line}<-` : `->${line}->`
}

function lines(el: Node): string[] {
  const out: string[] = []
  let run: Piece[] = []
  const endRun = () => {
    const text = join(run).replace(/\n$/, '') // a last line break only ends the line, as in a browser
    if (text.trim()) out.push(...text.split('\n').map((s) => s.trimEnd()))
    run = []
  }
  for (const node of el.childNodes) {
    if (BLOCKS.has(node.nodeName)) {
      endRun()
      const block = lines(node)
      out.push(...(block.length ? block.map((l) => align(node, l)) : ['']))
    } else collect(node, false, false, run)
  }
  endRun()
  return out
}

/** What's in the note editor (components/NoteBox.tsx), as note text. */
export const boxText = (box: Element): string => lines(box).join('\n').replace(/^\n+|\s+$/g, '')

/** The old app's HTML as note text. DOMParser documents are inert: scripts don't run and nothing is fetched. */
export const htmlToText = (html: string): string => boxText(new DOMParser().parseFromString(html, 'text/html').body)

// ---------------------------------------------------------------------------
// Reading note text
// ---------------------------------------------------------------------------

export interface Run {
  text: string
  bold?: boolean
  italic?: boolean
  href?: string
  /** An address on its own: `text` is a shorter form of it. */
  bare?: boolean
}

const STARRED = /(\*{2,3})(?=[^\s*])([^*\n]*?[^\s*])\1|(?<![\p{L}\p{N}])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![\p{L}\p{N}])/gu
const NAMED = /\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^\s()]+)\)/giu
const TOKEN = new RegExp([STARRED, NAMED, /(https?:\/\/[^\s<>"]+)/].map((r) => r.source).join('|'), 'giu')

/** "https://www.example.com/a/" → "example.com/a", shortened when long. */
export function prettyUrl(url: string): string {
  const s = url.trim().replace(/^(https?:\/\/(www\.)?|mailto:)/i, '').replace(/\/$/, '')
  return s.length > 60 ? `${s.slice(0, 57)}…` : s
}

/** One line split into plain, bold, italic and link parts. A link is always http(s) or mailto. */
export function runs(line: string, style: Pick<Run, 'bold' | 'italic'> = {}): Run[] {
  const out: Run[] = []
  const push = (r: Run) => r.text && out.push({ ...r, ...style })
  let at = 0
  for (const m of line.matchAll(TOKEN)) {
    push({ text: line.slice(at, m.index) })
    at = m.index + m[0].length
    if (m[1]) out.push(...runs(m[2], { ...style, bold: true, ...(m[1] === '***' && { italic: true }) }))
    else if (m[3]) out.push(...runs(m[3], { ...style, italic: true }))
    else if (m[4]) push({ text: m[4], href: m[5] })
    else {
      // "(see https://a.com/x)." → the full stop and the bracket belong to the sentence.
      let url = m[6].replace(/[.,;:!?'*]+$/, '')
      if (url.endsWith(')') && !url.includes('(')) url = url.replace(/\)+$/, '').replace(/[.,;:!?]+$/, '')
      push({ text: prettyUrl(url), href: url, bare: true })
      push({ text: m[6].slice(url.length) })
    }
  }
  push({ text: line.slice(at) })
  return out
}

export type Block = { kind: 'text' | 'bullet' | 'number'; marker?: string; depth: number; line: string; align?: Align } | { kind: 'gap' }

export function noteBlocks(text: string): Block[] {
  return text.split('\n').map((raw): Block => {
    if (!raw.trim()) return { kind: 'gap' }
    const { line: whole, align } = readLine(raw)
    if (align) return { kind: 'text', depth: 0, line: whole, align }
    const [, space, marker, line] = /^(\s*)(?:([-•*]|\d+[.)])\s+)?(.*)$/.exec(whole)!
    const depth = Math.min(Math.floor(space.length / 2), 4)
    if (!marker) return { kind: 'text', depth, line }
    return /\d/.test(marker) ? { kind: 'number', marker, depth, line } : { kind: 'bullet', depth, line }
  })
}

/** Without the markers. `links: 'full'` keeps each address next to its name (for exports), `bold` keeps **bold**. */
export function plainText(text: string, { links = 'name', bold = false }: { links?: 'name' | 'full'; bold?: boolean } = {}): string {
  return text
    .split('\n')
    .map((raw) => readLine(raw).line)
    .join('\n')
    .replace(NAMED, links === 'full' ? '$1 ($2)' : '$1')
    .replace(STARRED, (_, stars: string | undefined, words: string, italic: string) => (stars ? (bold ? `**${words}**` : words) : italic))
}
