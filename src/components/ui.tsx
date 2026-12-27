import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react'
import { Bold, Eye, EyeOff, Loader2, MoreHorizontal, X } from 'lucide-react'
import type { DisplayStatus, QuoteDisplayStatus } from '../lib/types'
import { toggleBold } from '../lib/richtext'

export function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(' ')
}

// ---------------------------------------------------------------------------
// Accessibility helpers
// ---------------------------------------------------------------------------

/** Keyboard focus ring: indigo outline with a gap, lighter on dark backgrounds. */
export const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 dark:focus-visible:outline-indigo-400'

/** Same ring drawn inside the element, for controls flush against an edge or in a scrolling list. */
export const focusRingInset =
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-600 dark:focus-visible:outline-indigo-400'

/**
 * Grows a small icon button's hit area to at least 44px on touch screens with an
 * invisible ::after, so the visible button (and desktop layouts) stay the same size.
 * The element needs to be positioned (relative/absolute) for the ::after to anchor to it.
 */
export const touchTarget =
  "pointer-coarse:after:absolute pointer-coarse:after:top-1/2 pointer-coarse:after:left-1/2 pointer-coarse:after:size-11 pointer-coarse:after:-translate-1/2 pointer-coarse:after:content-['']"

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success'
type Size = 'sm' | 'md'

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-indigo-600 text-white shadow-sm hover:bg-indigo-500 disabled:bg-indigo-400',
  secondary: 'bg-surface text-zinc-700 shadow-sm ring-1 ring-inset ring-zinc-300 hover:bg-zinc-50 disabled:text-zinc-400',
  ghost: 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 disabled:text-zinc-400',
  danger: 'bg-red-600 text-white shadow-sm hover:bg-red-500 disabled:bg-red-400',
  success: 'bg-emerald-600 text-white shadow-sm hover:bg-emerald-500 disabled:bg-emerald-400',
}
const SIZES: Record<Size, string> = {
  // On touch screens min-height wins over h-*, giving a 44px target; mouse layouts keep their size.
  sm: 'h-8 gap-1.5 rounded-lg px-2.5 text-xs pointer-coarse:min-h-11',
  md: 'h-10 gap-2 rounded-lg px-3.5 text-sm pointer-coarse:min-h-11',
}

export function buttonClass(variant: Variant = 'primary', size: Size = 'md', className?: string): string {
  return cx(
    'inline-flex shrink-0 items-center justify-center font-medium whitespace-nowrap transition-colors',
    focusRing,
    'disabled:cursor-not-allowed',
    VARIANTS[variant],
    SIZES[size],
    className,
  )
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  loading?: boolean
}

export function Button({ variant, size, loading, className, children, disabled, type, ...rest }: ButtonProps) {
  return (
    <button
      type={type ?? 'button'}
      className={buttonClass(variant, size, className)}
      disabled={disabled || loading}
      {...rest}
    >
      {loading && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  )
}

// ---------------------------------------------------------------------------
// Form controls
// ---------------------------------------------------------------------------

export const inputClass = cx(
  'block w-full rounded-lg border-0 bg-surface px-3 py-2 text-sm text-zinc-900 shadow-sm',
  'ring-1 ring-inset ring-zinc-300 placeholder:text-zinc-400',
  'focus:ring-2 focus:ring-inset focus:ring-indigo-600 focus:outline-none dark:focus:ring-indigo-400',
  'disabled:bg-zinc-50 disabled:text-zinc-500',
  'pointer-coarse:min-h-11',
)

/** Password field with a show/hide (eye) toggle. */
export function PasswordInput({ className, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const [visible, setVisible] = useState(false)
  return (
    <div className="relative">
      <input {...rest} type={visible ? 'text' : 'password'} className={cx(className, 'pr-11')} />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
        title={visible ? 'Hide password' : 'Show password'}
        className={cx(
          'absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-lg text-zinc-400 hover:text-zinc-700 focus-visible:text-zinc-700 pointer-coarse:w-11',
          focusRingInset,
        )}
      >
        {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  )
}

interface RichTextareaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> {
  value: string
  onValueChange: (value: string) => void
  /** Show the floating B button (Ctrl/Cmd+B works either way). */
  toolbar?: boolean
}

/** Textarea where **double asterisks** mean bold: B button / Ctrl+B wraps the selection. */
export function RichTextarea({ value, onValueChange, toolbar = true, className, onKeyDown, ...rest }: RichTextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null)

  const applyBold = () => {
    const el = ref.current
    if (!el) return
    const next = toggleBold(value, el.selectionStart, el.selectionEnd)
    onValueChange(next.value)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(next.start, next.end)
    })
  }

  const textarea = (
    <textarea
      ref={ref}
      value={value}
      onChange={(e) => onValueChange(e.target.value)}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
          e.preventDefault()
          applyBold()
        }
        onKeyDown?.(e)
      }}
      className={cx(className, toolbar && 'pr-10')}
      {...rest}
    />
  )
  if (!toolbar) return textarea
  return (
    <div className="relative">
      {textarea}
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()} // keep the textarea's selection
        onClick={applyBold}
        title="Bold (Ctrl+B)"
        aria-label="Make selected text bold"
        className={cx(
          'absolute top-1.5 right-1.5 flex size-7 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900',
          focusRing,
          touchTarget,
        )}
      >
        <Bold className="size-4" />
      </button>
    </div>
  )
}

interface FieldProps {
  label: string
  hint?: ReactNode
  className?: string
  children: (id: string) => ReactNode
}

/** Label + control wrapper. `children` receives the id to put on the control. */
export function Field({ label, hint, className, children }: FieldProps) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-zinc-700">
        {label}
      </label>
      {children(id)}
      {hint && <p className="mt-1.5 text-xs text-zinc-500">{hint}</p>}
    </div>
  )
}

/** A checkbox to tick something off. `label` is for screen readers. */
export function Tick({ checked, label, onChange }: { checked: boolean; label: string; onChange: (done: boolean) => void }) {
  return (
    <label className={cx('relative mt-0.5 flex size-4 shrink-0 cursor-pointer', touchTarget)}>
      <input type="checkbox" checked={checked} aria-label={label} onChange={(e) => onChange(e.target.checked)}
        className={cx('size-4 cursor-pointer rounded accent-indigo-600', focusRing)} />
    </label>
  )
}

/** A labelled on/off switch row. */
export function Toggle({
  label,
  description,
  checked,
  onChange,
}: {
  label: string
  description?: ReactNode
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <label className={cx('flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm ring-1 pointer-coarse:min-h-11',
      checked ? 'bg-indigo-50/50 ring-indigo-200' : 'ring-zinc-200')}>
      <span className="min-w-0">
        <span className="block text-zinc-700">{label}</span>
        {description && <span className="mt-0.5 block text-xs text-zinc-500">{description}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cx('relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors', focusRing, checked ? 'bg-indigo-600' : 'bg-zinc-300')}
      >
        <span className={cx('absolute top-0.5 size-4 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-4.5' : 'translate-x-0.5')} />
      </button>
    </label>
  )
}

// ---------------------------------------------------------------------------
// Layout bits
// ---------------------------------------------------------------------------

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx('rounded-xl bg-surface shadow-sm ring-1 ring-zinc-200', className)}>{children}</div>
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between print:hidden">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">{title}</h1>
        {description && <p className="mt-1 text-sm text-zinc-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('size-5 animate-spin text-zinc-400', className)} />
}

export function PageLoader() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      <Spinner className="size-6" />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Skeletons (first load)
// ---------------------------------------------------------------------------

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cx('animate-pulse rounded-md bg-zinc-200/70 dark:bg-zinc-200/40', className)} />
}

/** Page title + a card of list rows. */
export function ListSkeleton({ rows = 6, header = true }: { rows?: number; header?: boolean }) {
  return (
    <div role="status" aria-label="Loading">
      {header && (
        <div className="mb-6 space-y-2">
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-4 w-64" />
        </div>
      )}
      <Card className="divide-y divide-zinc-100">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center gap-4 px-5 py-4">
            <Skeleton className="h-4 w-20" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-3 w-1/5" />
            </div>
            <Skeleton className="h-5 w-14" />
            <Skeleton className="h-4 w-20" />
          </div>
        ))}
      </Card>
    </div>
  )
}

/** Page title + a row of stat tiles + a large card. */
export function StatSkeleton({ tiles = 4 }: { tiles?: number }) {
  return (
    <div role="status" aria-label="Loading">
      <div className="mb-6 space-y-2">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-4 w-64" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: tiles }, (_, i) => (
          <Card key={i} className="space-y-3 p-5">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-7 w-32" />
          </Card>
        ))}
      </div>
      <Card className="mt-6 space-y-3 p-5">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-48 w-full" />
      </Card>
    </div>
  )
}

/** Two-column document page (invoice view). */
export function DocSkeleton() {
  return (
    <div role="status" aria-label="Loading">
      <div className="mb-6 flex items-end justify-between gap-4">
        <div className="space-y-2">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-32" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-10 w-24" />
          <Skeleton className="h-10 w-24" />
        </div>
      </div>
      <Card className="space-y-4 p-8">
        <div className="flex justify-between">
          <Skeleton className="h-10 w-32" />
          <Skeleton className="h-10 w-40" />
        </div>
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-40 w-full" />
      </Card>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Suggestions list, combobox and menu
// ---------------------------------------------------------------------------

/** A floating list of choices; keyboard state is owned by the caller. */
export function SuggestionList<T>({
  items,
  active,
  onPick,
  onHover,
  render,
  getKey,
  className,
  id,
}: {
  items: T[]
  active: number
  onPick: (item: T) => void
  onHover?: (index: number) => void
  render: (item: T, active: boolean) => ReactNode
  getKey: (item: T) => string
  className?: string
  id?: string
}) {
  const listRef = useRef<HTMLUListElement>(null)
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])
  if (items.length === 0) return null
  return (
    <ul
      ref={listRef}
      id={id}
      role="listbox"
      className={cx(
        'absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-lg bg-surface py-1 text-sm shadow-lg ring-1 ring-zinc-200',
        className,
      )}
    >
      {items.map((item, i) => (
        <li
          key={getKey(item)}
          data-index={i}
          role="option"
          aria-selected={i === active}
          onMouseDown={(e) => e.preventDefault()} // keep focus in the input
          onMouseEnter={() => onHover?.(i)}
          onClick={() => onPick(item)}
          className={cx('cursor-pointer px-3 py-2 pointer-coarse:py-3', i === active ? 'bg-indigo-50 text-indigo-900' : 'text-zinc-700')}
        >
          {render(item, i === active)}
        </li>
      ))}
    </ul>
  )
}

/** Arrow-key / Enter / Escape handling for a SuggestionList. Returns true when the key was used. */
export function listKeyDown(
  e: { key: string; preventDefault: () => void; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean },
  count: number,
  active: number,
  setActive: (i: number) => void,
  pick: () => void,
  close: () => void,
): boolean {
  if (count === 0 || e.ctrlKey || e.metaKey || e.altKey) return false
  if (e.key === 'ArrowDown') setActive((active + 1) % count)
  else if (e.key === 'ArrowUp') setActive((active - 1 + count) % count)
  else if (e.key === 'Enter') pick()
  else if (e.key === 'Escape') close()
  else return false
  e.preventDefault()
  return true
}

/** Searchable picker: type to filter, arrows to move, Enter to pick. */
export function Combobox<T>({
  id,
  items,
  selected,
  onSelect,
  getKey,
  getLabel,
  matches,
  render,
  placeholder,
  clearLabel,
}: {
  id?: string
  items: T[]
  selected: T | null
  onSelect: (item: T | null) => void
  getKey: (item: T) => string
  getLabel: (item: T) => string
  matches: (item: T, query: string) => boolean
  render?: (item: T) => ReactNode
  placeholder?: string
  /** Shown as the first option when something is selected, to clear it. */
  clearLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const q = query.trim().toLowerCase()
  const filtered = (q ? items.filter((i) => matches(i, q)) : items).slice(0, 50)
  type Opt = { kind: 'clear' } | { kind: 'item'; item: T }
  const options: Opt[] = [
    ...(selected && clearLabel ? [{ kind: 'clear' as const }] : []),
    ...filtered.map((item) => ({ kind: 'item' as const, item })),
  ]

  const choose = (opt: Opt | undefined) => {
    if (!opt) return
    onSelect(opt.kind === 'clear' ? null : opt.item)
    setOpen(false)
    setQuery('')
  }

  return (
    <div className="relative">
      <input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        autoComplete="off"
        value={open ? query : selected ? getLabel(selected) : ''}
        placeholder={selected ? getLabel(selected) : placeholder}
        onFocus={() => {
          setOpen(true)
          setActive(0)
        }}
        onBlur={() => {
          setOpen(false)
          setQuery('')
        }}
        onChange={(e) => {
          setQuery(e.target.value)
          setActive(0)
          setOpen(true)
        }}
        onKeyDown={(e) => {
          if (!open && e.key === 'ArrowDown') return setOpen(true)
          listKeyDown(e, options.length, active, setActive, () => choose(options[active]), () => setOpen(false))
        }}
        className={inputClass}
      />
      {open && (
        <SuggestionList
          items={options}
          active={active}
          onHover={setActive}
          onPick={choose}
          getKey={(o) => (o.kind === 'clear' ? '__clear' : getKey(o.item))}
          render={(o) =>
            o.kind === 'clear' ? <span className="text-zinc-500">{clearLabel}</span> : render ? render(o.item) : getLabel(o.item)
          }
        />
      )}
      {open && options.length === 0 && (
        <p className="absolute z-30 mt-1 w-full rounded-lg bg-surface px-3 py-2 text-sm text-zinc-500 shadow-lg ring-1 ring-zinc-200">
          No matches.
        </p>
      )}
    </div>
  )
}

export interface MenuItem {
  label: string
  icon?: ReactNode
  onClick: () => void
  danger?: boolean
  hidden?: boolean
}

/** A ⋯ button that opens a small list of actions. */
export function Menu({
  items,
  label = 'More actions',
  className,
  asButton,
  trigger,
  look,
}: {
  items: MenuItem[]
  label?: string
  className?: string
  /** Style the trigger like a secondary button (for toolbars), not a faint row icon. */
  asButton?: boolean
  /** Its own button instead of the ⋯. */
  trigger?: { className: string; children: ReactNode }
  /** Its own style for the list. */
  look?: { panel: string; item: string }
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  const shown = items.filter((i) => !i.hidden)
  return (
    <div ref={ref} className={cx('relative', className)}>
      <button
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        title={label}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setOpen((o) => !o)
        }}
        className={
          trigger
            ? trigger.className
            : asButton
              ? buttonClass('secondary', 'md', 'px-2.5')
              : cx(
                  'relative flex size-8 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700',
                  focusRing,
                  touchTarget,
                )
        }
      >
        {trigger?.children ?? <MoreHorizontal className="size-4" />}
      </button>
      {open && (
        <div
          role="menu"
          className={cx('absolute right-0 z-30 mt-1', look?.panel ?? 'w-48 rounded-lg bg-surface py-1 text-sm shadow-lg ring-1 ring-zinc-200')}
        >
          {shown.map((item) => (
            <button
              key={item.label}
              role="menuitem"
              type="button"
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                setOpen(false)
                item.onClick()
              }}
              className={cx(
                'flex w-full items-center gap-2 text-left pointer-coarse:py-3',
                focusRingInset,
                look?.item ?? 'px-3 py-2',
                look ? item.danger && 'text-red-600' : item.danger ? 'text-red-600 hover:bg-red-50 focus-visible:bg-red-50' : 'text-zinc-700 hover:bg-zinc-50 focus-visible:bg-zinc-50',
              )}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="rounded-xl bg-red-50 p-4 text-sm text-red-700 ring-1 ring-red-200">
      <p>{message}</p>
      {onRetry && (
        <button onClick={onRetry} className={cx('relative mt-2 rounded-sm font-medium underline underline-offset-2', focusRing, touchTarget)}>
          Try again
        </button>
      )}
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode
  title: string
  description: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-indigo-50 text-indigo-600">
        {icon}
      </div>
      <h3 className="text-base font-semibold text-zinc-900">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-zinc-500">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

const STATUS_STYLES: Record<DisplayStatus | QuoteDisplayStatus, string> = {
  draft: 'bg-zinc-100 text-zinc-700 ring-zinc-500/20',
  unpaid: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  overdue: 'bg-red-50 text-red-700 ring-red-600/20',
  partial: 'bg-sky-50 text-sky-800 ring-sky-600/20',
  paid: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  sent: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  expired: 'bg-zinc-100 text-zinc-600 ring-zinc-500/20',
  accepted: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  declined: 'bg-red-50 text-red-700 ring-red-600/20',
  invoiced: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
}
const STATUS_LABELS: Record<DisplayStatus | QuoteDisplayStatus, string> = {
  draft: 'Draft',
  unpaid: 'Unpaid',
  overdue: 'Overdue',
  partial: 'Part-paid',
  paid: 'Paid',
  sent: 'Sent',
  expired: 'Expired',
  accepted: 'Accepted',
  declined: 'Declined',
  invoiced: 'Invoiced',
}

export function StatusBadge({ status, className }: { status: DisplayStatus | QuoteDisplayStatus; className?: string }) {
  return (
    <span
      className={cx(
        'inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset',
        STATUS_STYLES[status],
        className,
      )}
    >
      {STATUS_LABELS[status]}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

/** Escape closes it, and the page behind it stays put. */
export function useDialog(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [open, onClose])
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  size = 'md',
}: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  footer?: ReactNode
  size?: 'md' | 'lg'
}) {
  useDialog(open, onClose)
  if (!open) return null
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center sm:items-center sm:p-4 print:hidden">
      <div className="absolute inset-0 bg-zinc-950/40 backdrop-blur-[2px] dark:bg-black/60" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cx(
          'relative flex max-h-[92dvh] w-full flex-col rounded-t-2xl bg-surface shadow-xl dark:ring-1 dark:ring-zinc-200 sm:rounded-2xl',
          size === 'lg' ? 'sm:max-w-2xl' : 'sm:max-w-md',
        )}
      >
        <div className="flex items-center justify-between border-b border-zinc-100 px-5 py-4">
          <h2 className="text-base font-semibold text-zinc-900">{title}</h2>
          <button
            onClick={onClose}
            className={cx('relative rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600', focusRing, touchTarget)}
            aria-label="Close"
          >
            <X className="size-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-zinc-100 px-5 py-3">{footer}</div>}
      </div>
    </div>
  )
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  busy,
  onConfirm,
  onClose,
}: {
  open: boolean
  title: string
  message: ReactNode
  confirmLabel: string
  busy?: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" loading={busy} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-sm text-zinc-600">{message}</div>
    </Modal>
  )
}
