import { useEffect, useRef } from 'react'

export interface Hotkey {
  /** e.g. 'n', '/', '?', 'mod+s', 'mod+enter' ('mod' = Ctrl on Windows/Linux, Cmd on Mac). */
  combo: string
  handler: (e: KeyboardEvent) => void
  /** Also fire while typing in an input/textarea/select. Combos with 'mod' always do. */
  inInputs?: boolean
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

function matches(e: KeyboardEvent, combo: string): boolean {
  const parts = combo.toLowerCase().split('+')
  const key = parts.pop()!
  const mod = parts.includes('mod')
  const shift = parts.includes('shift')
  if (mod !== (e.ctrlKey || e.metaKey)) return false
  if (e.altKey) return false
  const k = e.key.toLowerCase()
  // '?' and '/' depend on the keyboard layout's shift state, so don't check shift for them.
  if (key === '?' || key === '/') return k === key
  if (shift !== e.shiftKey) return false
  return k === key
}

/** Page or app-wide keyboard shortcuts. Ignored while a modal dialog is open. */
export function useHotkeys(hotkeys: Hotkey[], enabled = true) {
  const ref = useRef(hotkeys)
  ref.current = hotkeys

  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return
      for (const hk of ref.current) {
        if (!matches(e, hk.combo)) continue
        const modCombo = hk.combo.toLowerCase().includes('mod+')
        if (!modCombo && !hk.inInputs && isTyping(e.target)) continue
        if (!modCombo && document.querySelector('[role="dialog"]')) continue
        e.preventDefault()
        hk.handler(e)
        return
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [enabled])
}

export const MOD_LABEL = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'
