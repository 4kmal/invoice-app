import { Link } from 'react-router'
import { ChevronRight, Lightbulb, Repeat, ScrollText, Settings, Wallet } from 'lucide-react'
import { useIdeaBank } from '../lib/useIdeaBank'
import { Card, PageHeader } from '../components/ui'

const PAGES = [
  { to: '/quotes', label: 'Quotes', hint: 'Prices your clients can accept online', icon: ScrollText },
  { to: '/expenses', label: 'Expenses', hint: 'What you spend, with a photo of the receipt', icon: Wallet },
  { to: '/recurring', label: 'Recurring invoices', hint: 'Invoices that create themselves every month', icon: Repeat },
  { to: '/ideas', label: 'Ideas', hint: 'Your notes, links and things to do', icon: Lightbulb },
  { to: '/settings', label: 'Settings', hint: 'Business details, design, notifications, backup', icon: Settings },
]

/** The fifth tab on phones: the pages that don't fit in the bottom bar. */
export default function More() {
  const ideas = useIdeaBank()
  return (
    <>
      <PageHeader title="More" />
      <Card>
        <ul className="divide-y divide-zinc-100">
          {PAGES.filter((p) => p.to !== '/ideas' || ideas).map(({ to, label, hint, icon: Icon }) => (
            <li key={to}>
              <Link to={to} className="flex items-center gap-3 px-4 py-3.5 active:bg-zinc-50">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                  <Icon className="size-4.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-zinc-900">{label}</span>
                  <span className="block truncate text-sm text-zinc-500">{hint}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-zinc-300" />
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </>
  )
}
