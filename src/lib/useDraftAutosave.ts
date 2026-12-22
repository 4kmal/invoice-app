import { useCallback, useEffect, useRef, useState } from 'react'

const PREFIX = 'invoice-draft:'
const MAX_AGE_MS = 30 * 86_400_000

export interface StoredDraft<F, I> {
  form: F
  items: I[]
  savedAt: number
}

export const serializeDraft = (form: unknown, items: unknown[]) => JSON.stringify({ form, items })

function read<F, I>(key: string): StoredDraft<F, I> | null {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const d = JSON.parse(raw) as StoredDraft<F, I>
    return d && typeof d === 'object' && d.form && Array.isArray(d.items) ? d : null
  } catch {
    return null
  }
}

function remove(key: string) {
  try {
    localStorage.removeItem(key)
  } catch {
    /* storage unavailable */
  }
}

/** Drop drafts nobody came back to. */
function pruneOld() {
  try {
    const now = Date.now()
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i)
      if (!k?.startsWith(PREFIX)) continue
      const d = read(k)
      if (!d || now - d.savedAt > MAX_AGE_MS) remove(k)
    }
  } catch {
    /* storage unavailable */
  }
}

/**
 * Keeps an unsaved copy of the editor in localStorage and warns before the tab closes.
 *
 * `baseline` is serializeDraft() of what was loaded (null while loading). `items` must not contain
 * per-render keys, so the copy compares equal when nothing really changed.
 */
export function useDraftAutosave<F, I>({
  userId,
  docId,
  form,
  items,
  baseline,
}: {
  userId: string
  docId: string | undefined
  form: F | null
  items: I[]
  baseline: string | null
}) {
  const key = `${PREFIX}${userId}:${docId ?? 'new'}`
  const current = form ? serializeDraft(form, items) : null
  const dirty = baseline !== null && current !== null && current !== baseline

  const [checked, setChecked] = useState(false)
  const [pending, setPending] = useState<StoredDraft<F, I> | null>(null)
  const finished = useRef(false)

  // Once loaded: is there a copy from an earlier visit that differs from the saved invoice?
  useEffect(() => {
    if (baseline === null || checked) return
    pruneOld()
    const stored = read<F, I>(key)
    if (stored && serializeDraft(stored.form, stored.items) !== baseline) setPending(stored)
    else remove(key)
    setChecked(true)
  }, [baseline, checked, key])

  // Save the copy (debounced) while there are changes; forget it when they're undone.
  useEffect(() => {
    if (!checked || pending || finished.current || current === null) return
    if (!dirty) {
      remove(key)
      return
    }
    const t = window.setTimeout(() => {
      if (finished.current) return
      try {
        localStorage.setItem(key, JSON.stringify({ form, items, savedAt: Date.now() }))
      } catch {
        /* full or unavailable: the beforeunload warning still protects */
      }
    }, 800)
    return () => window.clearTimeout(t)
    // `current` captures form + items
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checked, pending, dirty, current, key])

  // Browser warning when closing / reloading the tab with unsaved changes.
  useEffect(() => {
    if (!dirty) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (finished.current) return
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  /** Take the earlier copy (the caller puts it into the form). */
  const restore = useCallback(() => {
    const d = pending
    setPending(null)
    return d
  }, [pending])

  const discard = useCallback(() => {
    remove(key)
    setPending(null)
  }, [key])

  /** Call after a successful save: forget the copy and stop warning. */
  const finish = useCallback(() => {
    finished.current = true
    remove(key)
  }, [key])

  return { dirty, pending, restore, discard, finish }
}
