import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { flushSync } from 'react-dom'

/** Reordering by dragging a handle (mouse or touch) or with the arrow keys on it. */
export function useDragSort(
  ids: string[],
  onSort: (ids: string[]) => void,
  /** Rows are much taller than the screen, so the caller folds them up while `dragging`. */
  { fold = false } = {},
) {
  const rows = useRef(new Map<string, HTMLElement>())
  const [drag, setDrag] = useState<{ id: string; order: string[] } | null>(null)

  const swap = (list: string[], a: number, b: number) => {
    const next = [...list]
    ;[next[a], next[b]] = [next[b], next[a]]
    return next
  }

  function start(id: string, e: PointerEvent<HTMLElement>) {
    if (e.button !== 0) return
    e.preventDefault() // no text selection
    e.currentTarget.focus()
    let order = ids
    let folded = false
    const from = e.clientY
    const scroller = e.currentTarget.closest<HTMLElement>('.overflow-y-auto')
    if (!fold) setDrag({ id, order })
    const middle = (x: string) => {
      const r = rows.current.get(x)!.getBoundingClientRect()
      return r.top + r.height / 2
    }
    const move = (ev: globalThis.PointerEvent) => {
      if (fold && !folded) {
        if (Math.abs(ev.clientY - from) < 5) return // only a click
        folded = true
        const top = () => rows.current.get(id)!.getBoundingClientRect().top
        const was = top()
        flushSync(() => setDrag({ id, order }))
        window.scrollBy(0, top() - was) // back to where it was picked up
      }
      // On the page itself, stay clear of the phone's top bar and bottom tabs.
      const { top, bottom } = scroller?.getBoundingClientRect() ?? { top: 56, bottom: window.innerHeight - 64 }
      if (ev.clientY < top + 40) (scroller ?? window).scrollBy(0, -12)
      else if (ev.clientY > bottom - 40) (scroller ?? window).scrollBy(0, 12)
      // A fast drag can pass several rows between two moves. At most one trip through the list.
      for (let steps = order.length; steps > 0; steps--) {
        const i = order.indexOf(id)
        const to = i > 0 && ev.clientY < middle(order[i - 1]) ? i - 1 : i < order.length - 1 && ev.clientY > middle(order[i + 1]) ? i + 1 : i
        if (to === i) return
        order = swap(order, i, to)
        flushSync(() => setDrag({ id, order })) // measured again on the next step
      }
    }
    const end = (ev: globalThis.PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      flushSync(() => {
        setDrag(null)
        if (ev.type === 'pointerup' && order.some((x, i) => x !== ids[i])) onSort(order)
      })
      if (folded) rows.current.get(id)?.scrollIntoView({ block: 'start' })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  function onKey(id: string, e: KeyboardEvent) {
    const i = ids.indexOf(id)
    const to = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : -1
    if (to < 0 || to >= ids.length) return
    e.preventDefault()
    onSort(swap(ids, i, to))
  }

  return {
    dragging: drag?.id ?? null,
    /** For the row: rows keep their place in the page while dragging and only trade `order`. */
    row: (id: string) => ({
      ref: (el: HTMLElement | null) => {
        if (el) rows.current.set(id, el)
        else rows.current.delete(id)
      },
      style: { order: (drag?.order ?? ids).indexOf(id) },
    }),
    handle: (id: string) => ({ onPointerDown: (e: PointerEvent<HTMLElement>) => start(id, e), onKeyDown: (e: KeyboardEvent) => onKey(id, e) }),
  }
}

export type DragSort = ReturnType<typeof useDragSort>
