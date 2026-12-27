import { useEffect, useLayoutEffect, useRef, type ClipboardEvent, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { Bold, Image, Italic, Link, List, ListOrdered, TextAlignCenter, TextAlignEnd, TextAlignStart } from 'lucide-react'
import { boxText, readLine, runs, SAFE_URL } from '../lib/noteText'
import { useToast } from '../context/ToastProvider'
import { bankButton } from './bank'
import { cx } from './ui'

// Editing a note as it looks, like the old idea bank did. The page draws the lines itself and reads them back as
// note text (lib/noteText.ts): nothing stored, pasted or dropped goes in as HTML.

const tag = (name: string, child: Node) => {
  const el = document.createElement(name)
  el.append(child)
  return el
}

function fill(box: HTMLElement, text: string) {
  box.replaceChildren(
    ...text.split('\n').map((raw) => {
      const { line, align } = readLine(raw)
      const div = document.createElement('div')
      if (align) div.style.textAlign = align
      for (const r of runs(line)) {
        let node: Node = document.createTextNode(r.bare ? r.href! : r.text)
        // An address on its own stays plain text, so that changing it changes where it goes.
        if (r.href && !r.bare) {
          node = tag('a', node)
          ;(node as HTMLAnchorElement).href = r.href
        }
        if (r.href) (node = tag('span', node) as HTMLElement).className = 'break-all underline'
        if (r.italic) node = tag('i', node)
        if (r.bold) node = tag('b', node)
        div.append(node)
      }
      if (!div.firstChild) div.append(document.createElement('br'))
      return div
    }),
  )
}

export function NoteBox({
  boxRef,
  start,
  onText,
  onPictures,
  onKeyDown,
  children,
}: {
  boxRef: RefObject<HTMLDivElement | null>
  start: string
  onText: (text: string) => void
  onPictures: (files: File[]) => void
  onKeyDown: (e: KeyboardEvent) => void
  /** Below the text, inside the box. */
  children?: ReactNode
}) {
  const first = useRef(start)
  useLayoutEffect(() => {
    const box = boxRef.current!
    fill(box, first.current)
    document.execCommand('defaultParagraphSeparator', false, 'div')
    box.focus()
    getSelection()?.selectAllChildren(box)
    getSelection()?.collapseToEnd()
  }, [boxRef])

  const paste = (e: ClipboardEvent) => {
    e.preventDefault()
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'))
    if (files.length) onPictures(files)
    else document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\r/g, ''))
  }

  return (
    <div className="min-h-[100px] cursor-text rounded-md border border-bank-line p-2" onClick={(e) => e.target === e.currentTarget && boxRef.current?.focus()}>
      <div
        ref={boxRef}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label="Note"
        className="min-h-6 text-base break-words whitespace-pre-wrap outline-none [&_b]:font-bold [&>div]:mb-1"
        onInput={(e) => onText(boxText(e.currentTarget))}
        onKeyDown={onKeyDown}
        onPaste={paste}
        onDrop={(e) => {
          e.preventDefault()
          onPictures([...e.dataTransfer.files].filter((f) => f.type.startsWith('image/')))
        }}
      />
      {children}
    </div>
  )
}

const MARKER = /^\s*(?:[-•]|\d+[.)])\s+/

function select(line: Element, length: number) {
  const range = document.createRange()
  range.setStart(line, 0)
  range.collapse(true)
  const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
  for (let left = length, node = walker.nextNode(); node && left > 0; node = walker.nextNode()) {
    const take = Math.min(left, node.textContent!.length)
    range.setEnd(node, take)
    left -= take
  }
  const selection = getSelection()!
  selection.removeAllRanges()
  selection.addRange(range)
}

/** Starts the selected lines with "- " or "1. ", or takes that off again. Typed, so Ctrl+Z works. */
function toggleList(box: HTMLElement, numbered: boolean) {
  if ([...box.childNodes].some((n) => n.nodeType === Node.TEXT_NODE)) document.execCommand('formatBlock', false, 'div')
  const range = getSelection()!.getRangeAt(0)
  const lines = [...box.children].filter((el) => range.intersectsNode(el))
  const have = numbered ? /^\s*\d+[.)]\s/ : /^\s*[-•]\s/
  const off = lines.every((el) => have.test(el.textContent ?? ''))
  lines.forEach((el, i) => {
    select(el, MARKER.exec(el.textContent ?? '')?.[0].length ?? 0)
    if (off) document.execCommand('delete')
    else document.execCommand('insertText', false, numbered ? `${i + 1}. ` : '- ')
  })
  getSelection()?.modify('move', 'forward', 'lineboundary')
}

export function NoteTools({ boxRef, onPicture }: { boxRef: RefObject<HTMLDivElement | null>; onPicture: () => void }) {
  const toast = useToast()
  // Phones drop the selection when the question for the address opens.
  const kept = useRef<Range | null>(null)
  useEffect(() => {
    const keep = () => {
      const s = getSelection()
      if (s?.rangeCount && boxRef.current?.contains(s.anchorNode)) kept.current = s.getRangeAt(0).cloneRange()
    }
    document.addEventListener('selectionchange', keep)
    return () => document.removeEventListener('selectionchange', keep)
  }, [boxRef])

  function focus() {
    const box = boxRef.current!
    const lost = !box.contains(getSelection()?.anchorNode ?? null)
    box.focus()
    if (!lost || !kept.current) return
    getSelection()?.removeAllRanges()
    getSelection()?.addRange(kept.current)
  }

  function addLink() {
    const typed = window.prompt('Enter the link URL')?.trim()
    if (!typed) return
    const url = /^[a-z][a-z\d+.-]*:/i.test(typed) ? typed : `https://${typed}`
    if (!SAFE_URL.test(url) || !URL.canParse(url)) return toast.error('That doesn’t look like a web address.')
    focus()
    if (getSelection()?.isCollapsed) document.execCommand('insertText', false, url)
    else document.execCommand('createLink', false, url)
  }

  const command = (name: string) => () => {
    focus()
    document.execCommand(name)
  }
  const list = (numbered: boolean) => () => {
    focus()
    toggleList(boxRef.current!, numbered)
  }
  const tools = [
    { label: 'Bold', icon: Bold, run: command('bold') },
    { label: 'Italic', icon: Italic, run: command('italic') },
    { label: 'Bulleted list', icon: List, run: list(false) },
    { label: 'Numbered list', icon: ListOrdered, run: list(true) },
    { label: 'Align left', icon: TextAlignStart, run: command('justifyLeft') },
    { label: 'Align centre', icon: TextAlignCenter, run: command('justifyCenter') },
    { label: 'Align right', icon: TextAlignEnd, run: command('justifyRight') },
    { label: 'Add picture', icon: Image, run: onPicture },
    { label: 'Link', icon: Link, run: addLink },
  ]
  return (
    <div role="toolbar" aria-label="Formatting" className="flex flex-wrap gap-2">
      {tools.map(({ label, icon: Icon, run }) => (
        // Pressing one keeps the text selected.
        <button key={label} type="button" title={label} aria-label={label} onMouseDown={(e) => e.preventDefault()} onClick={run} className={cx(bankButton('solid', 'sm'))}>
          <Icon />
        </button>
      ))}
    </div>
  )
}
