import type { ReactNode, SelectHTMLAttributes } from 'react'
import { ChevronDown } from 'lucide-react'
import type { Priority } from '../lib/ideas'
import { IDEA_ICONS, iconName } from './ideaIcons'
import { cx, touchTarget, useDialog } from './ui'

// The look of the idea bank the Ideas page replaced: its buttons, boxes, menus and dialogs. Colours: bank-* in index.css.

export const bankRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bank-ink'

const VARIANTS = {
  solid: 'bg-bank-strong text-bank-on-strong hover:bg-bank-strong/90',
  outline: 'border border-bank-line bg-bank text-bank-ink hover:bg-bank-muted',
  ghost: 'text-bank-ink hover:bg-bank-muted',
}
const SIZES = { md: 'h-10 px-4', sm: `relative h-9 px-3 ${touchTarget}`, icon: 'size-10', small: `relative size-8 ${touchTarget}` }

export const bankButton = (variant: keyof typeof VARIANTS, size: keyof typeof SIZES = 'md', className?: string) =>
  cx(
    'inline-flex shrink-0 items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap transition-colors',
    'disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
    bankRing, VARIANTS[variant], SIZES[size], className,
  )

export const bankInput = cx(
  'block min-h-10 w-full rounded-md border border-bank-line bg-bank px-3 text-base text-bank-ink placeholder:text-bank-faint md:text-sm',
  'focus:outline-2 focus:outline-offset-2 focus:outline-bank-ink',
)

/** For <Menu look={bankMenu}>. */
export const bankMenu = {
  panel: 'w-max min-w-32 rounded-md border border-bank-line bg-bank p-1 text-sm text-bank-ink shadow-md',
  item: 'rounded-sm px-2 py-1.5 hover:bg-bank-muted focus-visible:bg-bank-muted [&_svg]:size-4',
}

const PRIORITY_INK: Record<Priority, string> = {
  Important: 'text-[#ef4444] dark:text-[#f87171]', Medium: 'text-[#eab308] dark:text-[#facc15]', Maybe: 'text-[#22c55e] dark:text-[#4ade80]',
}

export function PrioritySelect({ value, className, ...rest }: Omit<SelectHTMLAttributes<HTMLSelectElement>, 'value'> & { value: Priority }) {
  return (
    <span className={cx('relative block h-8 shrink-0 rounded-md border border-bank-line bg-bank outline-offset-2 outline-bank-ink has-focus-visible:outline-2', PRIORITY_INK[value], className)}>
      {/* Taller than its box, so it's easy to hit on a phone. */}
      <select value={value} {...rest} className="absolute inset-x-0 -inset-y-[7px] w-full cursor-pointer appearance-none bg-transparent pr-7 pl-2 text-sm outline-none sm:pl-3">
        {Object.keys(PRIORITY_INK).map((p) => <option key={p} className="bg-bank text-bank-ink">{p}</option>)}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-2 size-4 -translate-y-1/2 opacity-50 sm:right-3" />
    </span>
  )
}

export function BankDialog({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useDialog(true, onClose)
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 print:hidden" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title}
        className="max-h-full w-full max-w-[308px] overflow-y-auto rounded-md bg-white p-6 text-bank-ink shadow-lg dark:bg-[#1f2937]">
        <h2 className="mb-4 text-lg font-semibold">{title}</h2>
        {children}
        {footer && <div className="flex justify-end gap-2">{footer}</div>}
      </div>
    </div>
  )
}

export function IconGrid({ value, onPick }: { value: string; onPick: (name: string) => void }) {
  const picked = iconName(value)
  return (
    <>
      <div className="mb-4 grid max-h-[300px] [scrollbar-width:thin] grid-cols-6 gap-2 overflow-y-auto p-2">
        {Object.entries(IDEA_ICONS).map(([name, Icon]) => (
          <button key={name} type="button" onClick={() => onPick(name)} aria-pressed={picked === name} title={name} aria-label={name}
            className={bankButton('outline', 'md', cx('min-w-0 px-0', picked === name && 'scale-110 border-transparent bg-bank-strong/20 ring-2 ring-bank-strong hover:bg-bank-strong/20'))}>
            <Icon />
          </button>
        ))}
      </div>
      <p className="mb-4 text-center text-bank-faint">Selected: {picked || 'none'}</p>
    </>
  )
}
