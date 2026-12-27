import { useEffect, useState } from 'react'
import { ImageOff } from 'lucide-react'
import { receiptUrl } from '../lib/api'
import { noteBlocks, runs } from '../lib/noteText'
import { cx, focusRing } from './ui'

function Line({ line }: { line: string }) {
  return runs(line).map((r, i) => {
    const text = r.bold ? <strong className="font-semibold text-zinc-900">{r.text}</strong> : r.text
    return r.href ? (
      <a key={i} href={r.href} target="_blank" rel="noopener noreferrer" title={r.href}
        className={cx('rounded-sm wrap-anywhere text-indigo-600 underline decoration-indigo-300 underline-offset-2 hover:decoration-indigo-600', focusRing)}>
        {text}
      </a>
    ) : (
      <span key={i}>{text}</span>
    )
  })
}

/** An idea note: bold, lists and links, drawn as text. */
export function NoteText({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cx('space-y-1 text-sm break-words text-zinc-700', className)}>
      {noteBlocks(text).map((b, i) =>
        b.kind === 'gap' ? (
          <div key={i} className="h-1.5" aria-hidden />
        ) : (
          <p key={i} className="flex gap-2 whitespace-pre-wrap" style={b.depth ? { marginLeft: `${b.depth * 1.25}rem` } : undefined}>
            {b.kind !== 'text' && <span className="shrink-0 text-zinc-400 tabular-nums select-none">{b.marker ?? '•'}</span>}
            <span className="min-w-0 flex-1"><Line line={b.line} /></span>
          </p>
        ),
      )}
    </div>
  )
}

// Links to private pictures last an hour; reuse them so a re-render doesn't download a picture again.
const links = new Map<string, { url: Promise<string>; until: number }>()

function pictureUrl(path: string): Promise<string> {
  const known = links.get(path)
  if (known && known.until > Date.now()) return known.url
  const url = receiptUrl(path, 3600)
  links.set(path, { url, until: Date.now() + 50 * 60_000 })
  url.catch(() => links.delete(path))
  return url
}

/** A picture in a note: `src` is a path in private storage, or a data/blob address that can be shown as it is. `full` shows all of it, not a square. */
export function NotePicture({ src, className, full }: { src: string; className?: string; full?: boolean }) {
  const direct = /^(data:image\/|blob:)/.test(src)
  const [url, setUrl] = useState<string | null>(direct ? src : null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (direct) return setUrl(src)
    let active = true
    pictureUrl(src).then((u) => active && setUrl(u), () => active && setFailed(true))
    return () => {
      active = false
    }
  }, [src, direct])

  const box = cx('flex items-center justify-center overflow-hidden rounded-lg bg-zinc-100 ring-1 ring-zinc-200', full ? 'w-fit max-w-full' : (className ?? 'size-24'))
  const waiting = full && 'aspect-video w-full max-w-sm'
  if (failed) return <span className={cx(box, waiting, 'text-zinc-400')} title="This picture couldn’t be loaded"><ImageOff className="size-5" /></span>
  if (!url) return <span className={cx(box, waiting, 'animate-pulse')} />
  const img = <img src={url} alt="Picture in this note" className={full ? 'max-h-[36rem] max-w-full' : 'size-full object-cover'} onError={() => setFailed(true)} />
  // Browsers refuse to open data: addresses in a new tab.
  return direct ? (
    <span className={box}>{img}</span>
  ) : (
    <a href={url} target="_blank" rel="noopener noreferrer" title="Open the picture" className={cx(box, focusRing)}>{img}</a>
  )
}
