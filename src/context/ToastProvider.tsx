import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'
import { CheckCircle2, Info, TriangleAlert, XCircle, X, type LucideIcon } from 'lucide-react'

/** success / info are polite status updates; warning / error interrupt as alerts. */
export type ToastKind = 'success' | 'info' | 'warning' | 'error'

/** Each tone has its own icon shape, so the kind of message never rests on colour alone. */
const TONES: Record<ToastKind, { icon: LucideIcon; iconClass: string; role: 'status' | 'alert'; label?: string }> = {
  success: { icon: CheckCircle2, iconClass: 'text-emerald-400', role: 'status' },
  info: { icon: Info, iconClass: 'text-sky-400', role: 'status' },
  warning: { icon: TriangleAlert, iconClass: 'text-amber-400', role: 'alert', label: 'Warning' },
  error: { icon: XCircle, iconClass: 'text-red-400', role: 'alert', label: 'Error' },
}

export interface ToastOptions {
  /** A button in the toast, e.g. Undo. Clicking it runs onClick and closes the toast. */
  action?: { label: string; onClick: () => void }
  /** How long it stays, in ms. */
  duration?: number
  /** Runs when the toast closes on its own or is dismissed (not when the action is clicked). */
  onExpire?: () => void
}

interface Toast {
  id: number
  kind: ToastKind
  message: string
  options?: ToastOptions
}

interface ToastApi {
  success: (message: string, options?: ToastOptions) => void
  info: (message: string, options?: ToastOptions) => void
  warning: (message: string, options?: ToastOptions) => void
  error: (message: string, options?: ToastOptions) => void
  /** Same as the four above, with the tone as an argument. */
  show: (kind: ToastKind, message: string, options?: ToastOptions) => void
}

const ToastContext = createContext<ToastApi | null>(null)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextId = useRef(1)
  const live = useRef(new Map<number, Toast>())

  /** Close a toast; `expired` runs its onExpire (closing without the action). */
  const close = useCallback((id: number, expired: boolean) => {
    const t = live.current.get(id)
    if (!t) return
    live.current.delete(id)
    setToasts((all) => all.filter((x) => x.id !== id))
    if (expired) t.options?.onExpire?.()
  }, [])

  const push = useCallback(
    (kind: ToastKind, message: string, options?: ToastOptions) => {
      const id = nextId.current++
      const toast: Toast = { id, kind, message, options }
      live.current.set(id, toast)
      setToasts((all) => {
        // Keep at most 3; a toast pushed out still counts as expired.
        const kept = all.slice(-2)
        for (const old of all.slice(0, -2)) window.setTimeout(() => close(old.id, true))
        return [...kept, toast]
      })
      window.setTimeout(() => close(id, true), options?.duration ?? (TONES[kind].role === 'alert' ? 7000 : options?.action ? 6000 : 3500))
    },
    [close],
  )

  const api = useRef<ToastApi>({
    success: (m, o) => push('success', m, o),
    info: (m, o) => push('info', m, o),
    warning: (m, o) => push('warning', m, o),
    error: (m, o) => push('error', m, o),
    show: push,
  })

  return (
    <ToastContext.Provider value={api.current}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2 px-4 sm:bottom-6 sm:items-end print:hidden"
      >
        {toasts.map((t) => {
          const tone = TONES[t.kind]
          const Icon = tone.icon
          return (
          <div
            key={t.id}
            role={tone.role}
            data-tone={t.kind}
            className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl bg-[#18181b] px-4 py-3 text-sm text-white shadow-lg dark:bg-[#3a3a42] dark:ring-1 dark:ring-white/10"
          >
            <Icon className={`mt-0.5 size-4 shrink-0 ${tone.iconClass}`} aria-hidden="true" />
            <p className="flex-1">
              {tone.label && <span className="sr-only">{tone.label}: </span>}
              {t.message}
            </p>
            {t.options?.action && (
              <button
                onClick={() => {
                  t.options!.action!.onClick()
                  close(t.id, false)
                }}
                className="-my-0.5 rounded-md px-2 py-0.5 font-semibold text-indigo-300 hover:bg-white/10 hover:text-indigo-200"
              >
                {t.options.action.label}
              </button>
            )}
            <button onClick={() => close(t.id, true)} className="text-white/60 hover:text-white" aria-label="Dismiss">
              <X className="size-4" />
            </button>
          </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>')
  return ctx
}
