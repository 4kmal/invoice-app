import { useCallback, useSyncExternalStore } from 'react'
import { useToast } from '../context/ToastProvider'
import { errorMessage } from './supabase'

// Ids that are deleted, or waiting to be (Undo still possible). Lists filter these out, so a row
// disappears at once and stays gone even if the page reloads its data before the delete runs.
let hidden: ReadonlySet<string> = new Set()
const listeners = new Set<() => void>()

function setHidden(next: Set<string>) {
  hidden = next
  for (const l of listeners) l()
}
const hide = (ids: string[]) => setHidden(new Set([...hidden, ...ids]))
const unhide = (ids: string[]) => setHidden(new Set([...hidden].filter((id) => !ids.includes(id))))

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** Ids to leave out of lists (deleted, or about to be). */
export function useHiddenIds(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => hidden)
}

const UNDO_MS = 6000

/**
 * Delete with Undo: the rows disappear now, a toast offers Undo for a few seconds, and only then is
 * `run` called. Lives outside any page, so it still completes after navigating away.
 */
export function useUndoableDelete() {
  const toast = useToast()
  return useCallback(
    ({ ids, message, run, onUndo }: { ids: string[]; message: string; run: () => Promise<void>; onUndo?: () => void }) => {
      hide(ids)
      toast.success(message, {
        duration: UNDO_MS,
        action: {
          label: 'Undo',
          onClick: () => {
            unhide(ids)
            onUndo?.()
          },
        },
        onExpire: () => {
          run().catch((err) => {
            unhide(ids)
            toast.error(`Couldn't delete: ${errorMessage(err)}`)
          })
        },
      })
    },
    [toast],
  )
}
