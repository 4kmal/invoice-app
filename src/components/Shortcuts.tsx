import { useState } from 'react'
import { useNavigate } from 'react-router'
import { MOD_LABEL, useHotkeys } from '../lib/useHotkeys'
import { useIdeaBank } from '../lib/useIdeaBank'
import { Modal } from './ui'

const GROUPS: { title: string; keys: [string[], string][] }[] = [
  {
    title: 'Anywhere',
    keys: [
      [['N'], 'New invoice'],
      [['Q'], 'New quote'],
      [['E'], 'Add an expense'],
      [['I'], 'Add an idea'],
      [['/'], 'Search this page'],
      [['?'], 'Show keyboard shortcuts'],
    ],
  },
  {
    title: 'Invoice and quote editor',
    keys: [
      [[MOD_LABEL, 'S'], 'Save (draft, or changes)'],
      [[MOD_LABEL, 'Enter'], 'Add a line item'],
      [[MOD_LABEL, 'B'], 'Bold selected text'],
      [['↑', '↓', 'Enter'], 'Pick a suggestion'],
    ],
  },
]

/** App-wide shortcuts (N, /, ?) and the ? help sheet. Rendered once in the signed-in layout. */
export function GlobalShortcuts() {
  const navigate = useNavigate()
  const ideas = useIdeaBank()
  const [helpOpen, setHelpOpen] = useState(false)

  useHotkeys([
    { combo: 'n', handler: () => navigate('/invoices/new') },
    { combo: 'q', handler: () => navigate('/quotes/new') },
    { combo: 'e', handler: () => navigate('/expenses?new=1') },
    ...(ideas ? [{ combo: 'i', handler: () => navigate('/ideas?new=1') }] : []),
    {
      combo: '/',
      handler: () => {
        const el = document.querySelector<HTMLInputElement>('input[data-search]')
        el?.focus()
        el?.select()
      },
    },
    { combo: '?', handler: () => setHelpOpen(true) },
  ])

  return (
    <Modal open={helpOpen} onClose={() => setHelpOpen(false)} title="Keyboard shortcuts">
      <div className="space-y-5">
        {GROUPS.map((g) => (
          <div key={g.title}>
            <h3 className="mb-2 text-xs font-medium tracking-wide text-zinc-500 uppercase">{g.title}</h3>
            <dl className="space-y-2 text-sm">
              {g.keys.filter(([keys]) => keys[0] !== 'I' || ideas).map(([keys, label]) => (
                <div key={label} className="flex items-center justify-between gap-4">
                  <dt className="text-zinc-700">{label}</dt>
                  <dd className="flex gap-1">
                    {keys.map((k) => (
                      <kbd key={k} className="min-w-6 rounded-md bg-zinc-100 px-1.5 py-0.5 text-center font-mono text-xs text-zinc-700 ring-1 ring-zinc-200 ring-inset">
                        {k}
                      </kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </Modal>
  )
}
