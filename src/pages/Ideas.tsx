import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Braces, Check, Download, FileSpreadsheet, FileText, FolderPlus, Image, LayoutGrid, Monitor, Moon,
  MoreHorizontal, Pencil, Plus, Rows3, ScrollText, Search, Sun, Trash2,
} from 'lucide-react'
import { downloadCsv, downloadFile } from '../lib/csv'
import { todayISO } from '../lib/format'
import {
  addNote, addTab, cardsOn, deleteTab, newNote, nextOrder, notePreview, noteText, patchNote, quoteLines, renameTab, sortTabs, tabAsRows, tabAsText, tabLabel,
  tabNameProblem, type CardPatch, type IdeaBank, type IdeaCard, type Note,
} from '../lib/ideas'
import { errorMessage } from '../lib/supabase'
import { useDragSort } from '../lib/useDragSort'
import { useIdeaBank } from '../lib/useIdeaBank'
import { useIdeas } from '../lib/useIdeas'
import { useHiddenIds, useUndoableDelete } from '../lib/useUndoableDelete'
import { useLoadedProfile } from '../context/ProfileProvider'
import { useTheme } from '../context/ThemeProvider'
import { useToast } from '../context/ToastProvider'
import { BankDialog, bankButton, bankInput, bankMenu, bankRing, IconGrid } from '../components/bank'
import { cardAnchor, CardSelect, IdeaCardFull, IdeaCardModal, NoteBadges, noteKey } from '../components/IdeaCardModal'
import { IdeaIcon } from '../components/ideaIcons'
import { Button, Card, cx, ErrorBox, focusRing, inputClass, ListSkeleton, Menu, RichTextarea, Tick, type MenuItem } from '../components/ui'

const PREVIEW = 4

/** The owner's idea bank (supabase/migrations/ideas.sql). Anyone else is sent to the Dashboard. */
export default function Ideas() {
  const has = useIdeaBank()
  if (has === false) return <Navigate to="/" replace />
  return has ? <IdeaBankPage /> : <ListSkeleton />
}

/** `full` is the old idea bank's look; `grid` shows only the start of each card's text. */
type View = 'full' | 'grid'
const VIEW_KEY = 'idea-bank-view'

/** Remembered on this device. */
function useView() {
  const [view, setView] = useState<View>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'full'
    } catch {
      return 'full'
    }
  })
  const change = (next: View) => {
    setView(next)
    try {
      localStorage.setItem(VIEW_KEY, next)
    } catch {
      /* storage unavailable: it still applies until you leave the page */
    }
  }
  return [view, change] as const
}

type Dialog = { kind: 'card'; card: IdeaCard | null } | { kind: 'tab'; tab: string | null } | null

function IdeaBankPage() {
  const { user_id: userId } = useLoadedProfile()
  const { bank, error, loading, reload, moving, changeNotes, updateCard, addCard, deleteCard } = useIdeas(userId)
  const toast = useToast()
  const navigate = useNavigate()
  const location = useLocation()
  const hidden = useHiddenIds()
  const undoableDelete = useUndoableDelete()
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const [dialog, setDialog] = useState<Dialog>(null)
  const [focusAdd, setFocusAdd] = useState(false)
  const focused = useCallback(() => setFocusAdd(false), [])
  const [view, setView] = useView()
  const full = view === 'full'

  // The old idea bank's colours (index.css). On <html>, so the frame and the dialogs match.
  useLayoutEffect(() => {
    document.documentElement.classList.add('idea-bank')
    return () => document.documentElement.classList.remove('idea-bank')
  }, [])

  // Going back takes a moment: a double tap on Close must not go back twice.
  const closing = useRef(false)
  useEffect(() => {
    closing.current = false
  }, [location.key])

  // The "I" shortcut lands here with ?new=1: ready to type.
  useEffect(() => {
    if (!params.has('new')) return
    setFocusAdd(true)
    setParams((p) => { p.delete('new'); return p }, { replace: true })
  }, [params, setParams])

  const cards = useMemo(() => (bank?.cards ?? []).filter((c) => !hidden.has(c.id)), [bank, hidden])

  // With every note on the page there's nothing to open: go to the card instead.
  const goTo = full && bank ? params.get('card') : null
  useEffect(() => {
    if (!goTo) return
    document.getElementById(cardAnchor(goTo))?.scrollIntoView({ block: 'start' })
    setParams((p) => { p.delete('card'); return p }, { replace: true })
  }, [goTo, setParams])

  const tabs = bank?.tabs ?? []
  const tab = tabs.find((t) => t.type === params.get('tab'))?.type ?? tabs[0]?.type
  const onTab = cardsOn(cards, tab)
  const attempt = (p: Promise<unknown>) => void p.catch((err) => toast.error(`Couldn’t save: ${errorMessage(err)}`))
  const sortCards = (ids: string[]) =>
    attempt(Promise.all(ids.map((id, order) => (cards.find((c) => c.id === id)?.order === order ? null : updateCard(id, { order })))))
  const cardSort = useDragSort(onTab.map((c) => c.id), sortCards, { fold: true })

  // On a phone the tabs don't all fit.
  const tabBar = useRef<HTMLDivElement>(null)
  const ready = !!bank
  useEffect(() => {
    const bar = tabBar.current
    const on = bar?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (bar && on) bar.scrollLeft = on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2
  }, [tab, ready])

  if (error) return <ErrorBox message={error} onRetry={reload} />
  if (!bank) return <ListSkeleton />

  const opened = cards.find((c) => c.id === params.get('card'))

  const showTab = (type: string) => setParams({ tab: type }, { replace: true })
  // Opening adds to the history, so the phone's Back button closes the card.
  const openCard = (c: IdeaCard) => setParams({ tab: c.type, card: c.id }, { state: { opened: true } })
  const closeCard = () => {
    if (closing.current) return
    closing.current = true
    if ((location.state as { opened?: boolean } | null)?.opened) void navigate(-1)
    else showTab(opened?.type ?? tab)
  }

  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const matches = (text: string) => words.every((w) => text.toLowerCase().includes(w))
  const found = words.length
    ? cards.filter((c) => matches([c.title, tabLabel(c.type), ...c.ideas.filter((n) => !hidden.has(noteKey(c.id, n.id))).map(noteText)].join('\n')))
    : null

  function moveCard(card: IdeaCard, by: -1 | 1) {
    const ids = onTab.map((c) => c.id)
    const i = ids.indexOf(card.id)
    if (!ids[i + by]) return
    ;[ids[i], ids[i + by]] = [ids[i + by], ids[i]]
    sortCards(ids)
  }

  /** On another tab it goes last. */
  const change = (card: IdeaCard, patch: CardPatch) =>
    updateCard(card.id, { ...patch, ...(patch.type && patch.type !== card.type ? { order: nextOrder(bank.cards, patch.type) } : {}) })

  const remove = (card: IdeaCard) => {
    if (opened?.id === card.id) closeCard()
    undoableDelete({ ids: [card.id], message: `“${card.title}” deleted.`, run: () => deleteCard(card) })
  }

  const cardMenu = (card: IdeaCard): MenuItem[] => {
    const list = cardsOn(cards, card.type)
    const i = list.findIndex((c) => c.id === card.id)
    return [
      { label: 'Edit card', icon: <Pencil className="size-4" />, onClick: () => setDialog({ kind: 'card', card }) },
      { label: 'Start a quote', icon: <ScrollText className="size-4" />, onClick: () => navigate('/quotes/new', { state: { lines: quoteLines(card) } }), hidden: !quoteLines(card).length },
      { label: 'Move up', icon: <ArrowUp className="size-4" />, onClick: () => moveCard(card, -1), hidden: i <= 0 },
      { label: 'Move down', icon: <ArrowDown className="size-4" />, onClick: () => moveCard(card, 1), hidden: i === list.length - 1 },
      { label: 'Delete', icon: <Trash2 className="size-4" />, onClick: () => remove(card), danger: true },
    ]
  }

  async function tabAction(run: () => Promise<void>, message?: string) {
    try {
      await run()
      reload()
      if (message) toast.success(message)
    } catch (err) {
      toast.error(errorMessage(err))
    }
  }
  const moveTab = (by: -1 | 1) => {
    const types = tabs.map((t) => t.type)
    const i = types.indexOf(tab)
    ;[types[i], types[i + by]] = [types[i + by], types[i]]
    void tabAction(() => sortTabs(types))
  }
  const place = tabs.findIndex((t) => t.type === tab)
  const file = `${tabLabel(tab).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-')}-${todayISO()}`
  const exportMenu: MenuItem[] = [
    { label: 'Export as JSON', icon: <Braces />, onClick: () => downloadFile(`${file}.json`, JSON.stringify({ tab: tabLabel(tab), cards: onTab }, null, 2), 'application/json') },
    { label: 'Export as CSV', icon: <FileSpreadsheet />, onClick: () => downloadCsv(`${file}.csv`, tabAsRows(tab, onTab)) },
    { label: 'Export as Text', icon: <FileText />, onClick: () => downloadFile(`${file}.txt`, tabAsText(tab, onTab), 'text/plain;charset=utf-8') },
  ]
  const tabMenu: MenuItem[] = [
    { label: 'New tab', icon: <FolderPlus className="size-4" />, onClick: () => setDialog({ kind: 'tab', tab: null }) },
    { label: 'Rename tab', icon: <Pencil className="size-4" />, onClick: () => setDialog({ kind: 'tab', tab }) },
    { label: 'Move tab left', icon: <ArrowLeft className="size-4" />, onClick: () => moveTab(-1), hidden: place === 0 },
    { label: 'Move tab right', icon: <ArrowRight className="size-4" />, onClick: () => moveTab(1), hidden: place === tabs.length - 1 },
    full
      ? { label: 'Compact view', icon: <LayoutGrid className="size-4" />, onClick: () => setView('grid') }
      : { label: 'Full notes', icon: <Rows3 className="size-4" />, onClick: () => setView('full') },
    {
      label: 'Delete tab', icon: <Trash2 className="size-4" />, danger: true,
      // The page is for whoever has tabs, so the last one stays.
      hidden: tabs.length < 2,
      onClick: () =>
        onTab.length
          ? toast.info(`“${tabLabel(tab)}” still has cards. Move or delete them first.`)
          : void tabAction(() => deleteTab(tab), `“${tabLabel(tab)}” deleted.`),
    },
  ]

  const tile = (c: IdeaCard, inSearch = false) => full ? (
    <IdeaCardFull key={c.id} card={c} bank={{ ...bank, cards }} userId={userId} changeNotes={changeNotes}
      match={inSearch ? (n) => matches(noteText(n)) : undefined}
      sort={inSearch ? undefined : cardSort}
      onChange={(patch) => attempt(change(c, patch))}
      onDelete={() => remove(c)}
      onQuote={quoteLines(c).length ? () => navigate('/quotes/new', { state: { lines: quoteLines(c) } }) : undefined}
      focus={focusAdd && c === onTab[0]} onFocused={focused} />
  ) : (
    <CardTile key={c.id} card={c} hidden={hidden} menu={cardMenu(c)} tabName={inSearch ? tabLabel(c.type) : undefined}
      match={inSearch ? (n) => matches(noteText(n)) : undefined}
      onOpen={() => openCard(c)}
      onTick={(n, completed) => attempt(changeNotes(c.id, patchNote(n.id, { completed })))} />
  )

  const list = (shown: IdeaCard[], inSearch = false) => (
    <ul className={full ? 'flex flex-col gap-4' : 'grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-3'}>{shown.map((c) => tile(c, inSearch))}</ul>
  )

  return (
    <div className="text-bank-ink">
      <header className="mb-8 flex items-center justify-between">
        <h1 className="text-4xl font-bold">Idea Bank</h1>
        <div className="flex items-center gap-2">
          {!found && <Menu label="Tabs and view" items={tabMenu} look={bankMenu} trigger={{ className: bankButton('ghost', 'icon'), children: <MoreHorizontal /> }} />}
          <ThemeMenu />
        </div>
      </header>

      <div ref={tabBar} className="relative mb-4 overflow-x-auto rounded-md bg-bank-muted p-1 [scrollbar-width:none]">
        <div className="grid w-max min-w-full" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(max-content, 1fr))` }}>
          {tabs.map((t) => {
            const on = !found && t.type === tab
            return (
              <button key={t.type} type="button" aria-pressed={on} onClick={() => { setQuery(''); showTab(t.type) }}
                className={cx('rounded-sm px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors', bankRing, '-outline-offset-2!',
                  on ? 'bg-bank text-bank-ink shadow-xs' : 'text-bank-faint')}>
                {tabLabel(t.type)}
              </button>
            )
          })}
        </div>
      </div>

      <div className="mb-4 flex min-h-9 items-center justify-between gap-2">
        <h2 className="min-w-0 text-2xl font-semibold break-words">{found ? 'All tabs' : tabLabel(tab)}</h2>
        {!found && onTab.length > 0 && (
          <Menu label={`Export ${tabLabel(tab)}`} items={exportMenu} look={bankMenu}
            trigger={{ className: bankButton('outline', 'sm', 'gap-4'), children: <><Download /> Export ({onTab.length} card{onTab.length === 1 ? '' : 's'})</> }} />
        )}
      </div>

      <div className="mb-4 flex items-center gap-2">
        <Search className="size-5 shrink-0 text-[#9ca3af]" />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search ideas..." className={bankInput} aria-label="Search all ideas" data-search />
      </div>

      {moving && (
        <p role="status" className="mb-4 flex items-center gap-2 rounded-lg bg-indigo-50 px-3 py-2 text-sm text-indigo-700">
          <Image className="size-4 shrink-0" /> Moving your old pictures to private storage, so this page opens faster. This happens once.
        </p>
      )}

      {found ? (
        found.length ? list(found, true) : <p className="py-10 text-center text-bank-faint">Nothing matches “{query.trim()}”.</p>
      ) : (
        <>
          {/* In full, every card has its own box. */}
          {!full && onTab.length > 0 && (
            <QuickAdd key={tab} bank={{ ...bank, cards }} first={onTab[0].id} focus={focusAdd} onFocused={focused}
              onAdd={async (cardId, text) => {
                await changeNotes(cardId, addNote(newNote(text)))
                const c = cards.find((x) => x.id === cardId)!
                toast.success(`Added to “${c.title}”.`, { action: { label: 'Open', onClick: () => openCard(c) } })
              }} />
          )}
          {onTab.length ? list(onTab) : <p className="py-10 text-center text-bank-faint">No cards here yet.</p>}
          <button type="button" onClick={() => setDialog({ kind: 'card', card: null })} className={bankButton('solid', 'md', 'mt-4 w-full')}>Add New Card</button>
        </>
      )}

      {opened && !dialog && !full && (
        <IdeaCardModal key={opened.id} card={opened} bank={{ ...bank, cards }} userId={userId} menu={cardMenu(opened)} changeNotes={changeNotes} onClose={closeCard} />
      )}
      {dialog?.kind === 'card' && (
        <CardForm
          card={dialog.card}
          bank={bank}
          tab={tab}
          onClose={() => setDialog(null)}
          onSave={async (values) => {
            const { card } = dialog
            if (card) {
              await change(card, values)
              setDialog(null)
              if (!opened) showTab(values.type)
            } else {
              const added = await addCard({ ...values, order: nextOrder(bank.cards, values.type) })
              setDialog(null)
              openCard(added)
            }
          }}
        />
      )}
      {dialog?.kind === 'tab' && (
        <TabForm
          tab={dialog.tab}
          bank={bank}
          onClose={() => setDialog(null)}
          onSave={async (name) => {
            await (dialog.tab ? renameTab(dialog.tab, name) : addTab(name, tabs))
            setDialog(null)
            reload()
            showTab(name)
          }}
        />
      )}
      {loading && <span className="sr-only" role="status">Loading…</span>}
    </div>
  )
}

/** Light, dark, or as the device is set. For the whole app, like the switch in the sidebar. */
function ThemeMenu() {
  const { appearance, resolved, setAppearance } = useTheme()
  const choices = [
    { theme: 'light', label: 'Light', icon: <Sun /> },
    { theme: 'dark', label: 'Dark', icon: <Moon /> },
    { theme: 'system', label: 'System', icon: <Monitor /> },
  ] as const
  return (
    <Menu label="Theme" look={bankMenu} trigger={{ className: bankButton('outline', 'icon'), children: resolved === 'dark' ? <Moon /> : <Sun /> }}
      items={choices.map(({ theme, label, icon }) => ({ label, icon: appearance.theme === theme ? <Check /> : icon, onClick: () => setAppearance({ theme }) }))} />
  )
}

function CardTile({
  card,
  hidden,
  menu,
  tabName,
  match,
  onOpen,
  onTick,
}: {
  card: IdeaCard
  hidden: ReadonlySet<string>
  menu: MenuItem[]
  /** In search results: which tab it's on. */
  tabName?: string
  /** In search results: notes that match come first. */
  match?: (n: Note) => boolean
  onOpen: () => void
  onTick: (n: Note, done: boolean) => void
}) {
  const notes = card.ideas.filter((n) => !hidden.has(noteKey(card.id, n.id)))
  const done = notes.filter((n) => n.completed).length
  const hits = match ? notes.filter(match) : []
  const shown = hits.length ? hits : notes.filter((n) => !n.completed)
  const rest = notes.length - Math.min(shown.length, PREVIEW)
  return (
    <li className="relative rounded-xl bg-surface p-4 shadow-sm ring-1 ring-zinc-200 transition-shadow hover:shadow-md hover:ring-zinc-300">
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
          <IdeaIcon name={card.icon} className="size-4.5" />
        </span>
        <div className="min-w-0 flex-1">
          {/* The button covers the whole card; what comes after it (ticks, menu) sits on top. */}
          <button type="button" onClick={onOpen} className={cx('block max-w-full text-left font-semibold break-words text-zinc-900 after:absolute after:inset-0 after:rounded-xl', focusRing)}>
            {card.title}
          </button>
          <p className="mt-0.5 text-xs text-zinc-500">
            {tabName && `${tabName} · `}
            {notes.length === 0 ? 'Empty' : done ? `${done} of ${notes.length} done` : `${notes.length} note${notes.length === 1 ? '' : 's'}`}
          </p>
        </div>
        <Menu label={`Actions for ${card.title}`} items={menu} className="-mt-1 -mr-1.5" />
      </div>
      {shown.length > 0 && (
        <ul className="mt-3 space-y-2.5">
          {shown.slice(0, PREVIEW).map((n) => (
            <li key={n.id} className="flex items-start gap-2.5 text-sm">
              <Tick checked={!!n.completed} label={`Done: ${notePreview(n).slice(0, 80)}`} onChange={(v) => onTick(n, v)} />
              <div className="min-w-0 flex-1">
                <p className={cx('line-clamp-2 break-words text-zinc-700', n.completed && 'text-zinc-500 line-through')}>{notePreview(n)}</p>
                <NoteBadges note={n} className="mt-1" />
              </div>
            </li>
          ))}
        </ul>
      )}
      {rest > 0 && <p className="mt-3 text-xs font-medium text-zinc-500">{shown.length ? `+${rest} more` : 'All done'}</p>}
    </li>
  )
}

/** Enter adds, Shift+Enter starts a new line. */
function QuickAdd({
  bank,
  first,
  focus,
  onFocused,
  onAdd,
}: {
  bank: IdeaBank
  first: string
  focus: boolean
  onFocused: () => void
  onAdd: (cardId: string, text: string) => Promise<void>
}) {
  const [text, setText] = useState('')
  const [picked, setPicked] = useState(first)
  const toast = useToast()
  const box = useRef<HTMLFormElement>(null)
  // The picked card may have been deleted since.
  const target = bank.cards.some((c) => c.id === picked) ? picked : first
  useEffect(() => {
    if (!focus) return
    box.current?.querySelector('textarea')?.focus()
    onFocused()
  }, [focus, onFocused])

  function add() {
    const note = text.trim()
    if (!note) return
    setText('')
    onAdd(target, note).catch((err) => {
      setText((now) => now || note)
      toast.error(`Couldn’t add it: ${errorMessage(err)}`)
    })
  }

  return (
    <Card className="mb-6 p-3">
      <form
        ref={box}
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <RichTextarea
          toolbar={false}
          value={text}
          onValueChange={setText}
          rows={Math.min(6, text.split('\n').length)}
          placeholder="Write a note or paste a link…"
          aria-label="Quick note"
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
            e.preventDefault()
            add()
          }}
          className={cx(inputClass, 'field-sizing-content max-h-40 min-h-10 flex-1 resize-none')}
        />
        <div className="flex gap-2">
          <CardSelect bank={bank} value={target} onChange={setPicked} className={cx(inputClass, 'min-w-0 flex-1 sm:w-52 sm:flex-none')} />
          <Button type="submit" disabled={!text.trim()}><Plus className="size-4" /> Add</Button>
        </div>
      </form>
    </Card>
  )
}

function CardForm({
  card,
  bank,
  tab,
  onClose,
  onSave,
}: {
  card: IdeaCard | null
  bank: IdeaBank
  tab: string
  onClose: () => void
  onSave: (values: Pick<IdeaCard, 'title' | 'icon' | 'type'>) => Promise<void>
}) {
  const [title, setTitle] = useState(card?.title ?? '')
  const [icon, setIcon] = useState(card?.icon ?? 'Lightbulb')
  const [type, setType] = useState(card?.type ?? tab)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function save() {
    if (!title.trim()) return setError('Give the card a name.')
    setBusy(true)
    setError(null)
    try {
      await onSave({ title: title.trim(), icon, type })
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  return (
    <BankDialog title={card ? 'Edit Card' : 'Add New Card'} onClose={() => !busy && onClose()}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <input autoFocus maxLength={200} value={title} placeholder="Card Title" aria-label="Card title" onChange={(e) => setTitle(e.target.value)} className={cx(bankInput, 'mb-4')} />
        {card && (
          <select value={type} aria-label="Tab" onChange={(e) => setType(e.target.value)} className={cx(bankInput, 'mb-4')}>
            {bank.tabs.map((t) => <option key={t.type} value={t.type}>{tabLabel(t.type)}</option>)}
          </select>
        )}
        <IconGrid value={icon} onPick={setIcon} />
        {error && <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>}
        <DialogButtons busy={busy} save={card ? 'Save' : 'Add Card'} onCancel={onClose} />
      </form>
    </BankDialog>
  )
}

const DialogButtons = ({ busy, save, onCancel }: { busy: boolean; save: string; onCancel: () => void }) => (
  <div className="flex justify-end gap-2">
    <button type="button" disabled={busy} onClick={onCancel} className={bankButton('outline')}>Cancel</button>
    <button type="submit" disabled={busy} className={bankButton('solid')}>{save}</button>
  </div>
)

function TabForm({ tab, bank, onClose, onSave }: { tab: string | null; bank: IdeaBank; onClose: () => void; onSave: (name: string) => Promise<void> }) {
  const [name, setName] = useState(tab ? tabLabel(tab) : '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function save() {
    if (tab && name.trim() === tabLabel(tab)) return onClose()
    const problem = tabNameProblem(name, bank.tabs, tab ?? undefined)
    if (problem) return setError(problem)
    setBusy(true)
    setError(null)
    try {
      await onSave(name.trim())
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  return (
    <BankDialog title={tab ? 'Rename Tab' : 'New Tab'} onClose={() => !busy && onClose()}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <input autoFocus maxLength={40} value={name} placeholder="Tab Name" aria-label="Tab name" onChange={(e) => setName(e.target.value)} className={cx(bankInput, 'mb-4')} />
        {error && <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>}
        <DialogButtons busy={busy} save={tab ? 'Rename' : 'Add Tab'} onCancel={onClose} />
      </form>
    </BankDialog>
  )
}
