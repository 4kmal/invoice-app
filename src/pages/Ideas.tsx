import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Download, FileSpreadsheet, FolderPlus, Image, LayoutGrid, Lightbulb, Pencil, Plus, Rows3, ScrollText,
  Search, Trash2,
} from 'lucide-react'
import { downloadCsv, downloadFile } from '../lib/csv'
import { todayISO } from '../lib/format'
import {
  addNote, addTab, cardsOn, deleteTab, newNote, nextOrder, notePreview, noteText, patchNote, quoteLines, renameTab, sortTabs, tabAsRows, tabAsText, tabLabel,
  tabNameProblem, type IdeaBank, type IdeaCard, type Note,
} from '../lib/ideas'
import { errorMessage } from '../lib/supabase'
import { useIdeaBank } from '../lib/useIdeaBank'
import { useIdeas } from '../lib/useIdeas'
import { useHiddenIds, useUndoableDelete } from '../lib/useUndoableDelete'
import { useLoadedProfile } from '../context/ProfileProvider'
import { useToast } from '../context/ToastProvider'
import { cardAnchor, CardSelect, IdeaCardFull, IdeaCardModal, NoteBadges, noteKey } from '../components/IdeaCardModal'
import { IDEA_ICONS, IdeaIcon, iconName } from '../components/ideaIcons'
import {
  Button, Card, cx, EmptyState, ErrorBox, Field, focusRing, focusRingInset, inputClass, ListSkeleton, Menu, Modal, PageHeader, RichTextarea, Tick,
  type MenuItem,
} from '../components/ui'

const PREVIEW = 4

/** The owner's idea bank (supabase/migrations/ideas.sql). Anyone else is sent to the Dashboard. */
export default function Ideas() {
  const has = useIdeaBank()
  if (has === false) return <Navigate to="/" replace />
  return has ? <IdeaBankPage /> : <ListSkeleton />
}

type View = 'grid' | 'full'
const VIEWS = [
  { view: 'grid', label: 'Grid', icon: LayoutGrid },
  { view: 'full', label: 'Full notes', icon: Rows3 },
] as const
const VIEW_KEY = 'idea-bank-view'

/** Remembered on this device. */
function useView() {
  const [view, setView] = useState<View>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === 'full' ? 'full' : 'grid'
    } catch {
      return 'grid'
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

  // The old idea bank's navy, in dark mode (index.css). On <html>, so the frame and the dialogs match.
  useLayoutEffect(() => {
    document.documentElement.classList.add('navy')
    return () => document.documentElement.classList.remove('navy')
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

  if (error) return <ErrorBox message={error} onRetry={reload} />
  if (!bank) return <ListSkeleton />

  const tabs = bank.tabs
  const tab = tabs.find((t) => t.type === params.get('tab'))?.type ?? tabs[0]?.type
  const onTab = cardsOn(cards, tab)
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

  const attempt = (p: Promise<unknown>) => void p.catch((err) => toast.error(`Couldn’t save: ${errorMessage(err)}`))

  function moveCard(card: IdeaCard, by: -1 | 1) {
    const list = cardsOn(cards, card.type)
    const i = list.indexOf(card)
    if (!list[i + by]) return
    ;[list[i], list[i + by]] = [list[i + by], list[i]]
    attempt(Promise.all(list.map((c, order) => (c.order === order ? null : updateCard(c.id, { order })))))
  }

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
  const tabMenu: MenuItem[] = [
    { label: 'New tab', icon: <FolderPlus className="size-4" />, onClick: () => setDialog({ kind: 'tab', tab: null }) },
    { label: 'Rename tab', icon: <Pencil className="size-4" />, onClick: () => setDialog({ kind: 'tab', tab }) },
    { label: 'Move tab left', icon: <ArrowLeft className="size-4" />, onClick: () => moveTab(-1), hidden: place === 0 },
    { label: 'Move tab right', icon: <ArrowRight className="size-4" />, onClick: () => moveTab(1), hidden: place === tabs.length - 1 },
    { label: 'Download as text', icon: <Download className="size-4" />, onClick: () => downloadFile(`${file}.txt`, tabAsText(tab, onTab), 'text/plain;charset=utf-8'), hidden: !onTab.length },
    { label: 'Download as CSV', icon: <FileSpreadsheet className="size-4" />, onClick: () => downloadCsv(`${file}.csv`, tabAsRows(tab, onTab)), hidden: !onTab.length },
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

  const newCard = <Button onClick={() => setDialog({ kind: 'card', card: null })}><Plus className="size-4" /> New card</Button>
  const tile = (c: IdeaCard, inSearch = false) => full ? (
    <IdeaCardFull key={c.id} card={c} bank={{ ...bank, cards }} userId={userId} menu={cardMenu(c)} changeNotes={changeNotes}
      match={inSearch ? (n) => matches(noteText(n)) : undefined}
      onEdit={() => setDialog({ kind: 'card', card: c })}
      focus={focusAdd && c === onTab[0]} onFocused={focused} />
  ) : (
    <CardTile key={c.id} card={c} hidden={hidden} menu={cardMenu(c)} tabName={inSearch ? tabLabel(c.type) : undefined}
      match={inSearch ? (n) => matches(noteText(n)) : undefined}
      onOpen={() => openCard(c)}
      onTick={(n, completed) => attempt(changeNotes(c.id, patchNote(n.id, { completed })))} />
  )

  const list = (shown: IdeaCard[], inSearch = false) => (
    <ul className={full ? 'space-y-5' : 'grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-3'}>{shown.map((c) => tile(c, inSearch))}</ul>
  )

  return (
    <>
      <PageHeader
        title="Ideas"
        description="Notes, links and things to do. Only you can see this page."
        actions={<>{newCard}<Menu asButton label="Tab actions" className="max-sm:ml-auto" items={tabMenu} /></>}
      />

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="-mx-4 min-w-0 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <div className="inline-flex gap-1 rounded-lg bg-zinc-100 p-1">
            {tabs.map((t) => (
              <button
                key={t.type}
                type="button"
                onClick={() => { setQuery(''); showTab(t.type) }}
                aria-pressed={!found && t.type === tab}
                className={cx(segment, !found && t.type === tab ? segmentOn : segmentOff)}
              >
                {tabLabel(t.type)}
                <span className="text-xs text-zinc-400 tabular-nums">{cardsOn(cards, t.type).length}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-2 lg:shrink-0">
          <div className="relative flex-1 lg:w-60 lg:flex-none">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search all ideas…"
              className={cx(inputClass, 'pl-9')} aria-label="Search all ideas" data-search />
          </div>
          <div role="group" aria-label="View" className="flex shrink-0 gap-1 rounded-lg bg-zinc-100 p-1">
            {VIEWS.map(({ view: v, label, icon: Icon }) => (
              <button key={v} type="button" onClick={() => setView(v)} aria-pressed={view === v} aria-label={label} title={label}
                className={cx(segment, view === v ? segmentOn : segmentOff)}>
                <Icon className="size-4" /> <span className="hidden sm:inline lg:hidden xl:inline">{label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {moving && (
        <p role="status" className="mb-4 flex items-center gap-2 rounded-lg bg-indigo-50 px-3 py-2 text-sm text-indigo-700">
          <Image className="size-4 shrink-0" /> Moving your old pictures to private storage, so this page opens faster. This happens once.
        </p>
      )}

      {found ? (
        found.length === 0 ? (
          <Card>
            <EmptyState icon={<Search className="size-5" />} title={`Nothing matches “${query.trim()}”`} description="Search looks in every tab, at card names and notes."
              action={<Button variant="secondary" onClick={() => setQuery('')}>Clear search</Button>} />
          </Card>
        ) : (
          list(found, true)
        )
      ) : onTab.length === 0 ? (
        <Card>
          <EmptyState icon={<Lightbulb className="size-5" />} title={`Nothing in ${tabLabel(tab)} yet`} description="A card holds the notes, links and pictures for one idea." action={newCard} />
        </Card>
      ) : (
        <>
          {/* In full, every card has its own box. */}
          {!full && (
            <QuickAdd key={tab} bank={{ ...bank, cards }} first={onTab[0].id} focus={focusAdd} onFocused={focused}
              onAdd={async (cardId, text) => {
                await changeNotes(cardId, addNote(newNote(text)))
                const c = cards.find((x) => x.id === cardId)!
                toast.success(`Added to “${c.title}”.`, { action: { label: 'Open', onClick: () => openCard(c) } })
              }} />
          )}
          {list(onTab)}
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
              await updateCard(card.id, { ...values, ...(values.type === card.type ? {} : { order: nextOrder(bank.cards, values.type) }) })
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
    </>
  )
}

const segment = cx('flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors pointer-coarse:min-h-9', focusRingInset)
const segmentOn = 'bg-surface text-zinc-900 shadow-sm dark:bg-zinc-300'
const segmentOff = 'text-zinc-600 hover:text-zinc-900'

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
          <CardSelect bank={bank} value={target} onChange={setPicked} className="min-w-0 flex-1 sm:w-52 sm:flex-none" />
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
    <Modal
      open
      onClose={() => !busy && onClose()}
      title={card ? 'Edit card' : 'New card'}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="idea-card-form" loading={busy}>{card ? 'Save' : 'Add card'}</Button>
        </>
      }
    >
      <form
        id="idea-card-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <Field label="Name">
          {(id) => <input id={id} autoFocus maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} />}
        </Field>
        <Field label="Tab">
          {(id) => (
            <select id={id} value={type} onChange={(e) => setType(e.target.value)} className={inputClass}>
              {bank.tabs.map((t) => <option key={t.type} value={t.type}>{tabLabel(t.type)}</option>)}
            </select>
          )}
        </Field>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-zinc-700">Icon</legend>
          <div className="grid grid-cols-7 gap-1.5 sm:grid-cols-8">
            {Object.entries(IDEA_ICONS).map(([name, Icon]) => {
              const on = iconName(icon) === name
              return (
                <button key={name} type="button" onClick={() => setIcon(name)} aria-pressed={on} title={name} aria-label={name}
                  className={cx('flex aspect-square items-center justify-center rounded-lg ring-1', focusRing,
                    on ? 'bg-indigo-600 text-white ring-indigo-600' : 'text-zinc-600 ring-zinc-200 hover:bg-zinc-50')}>
                  <Icon className="size-4.5" />
                </button>
              )
            })}
          </div>
        </fieldset>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </form>
    </Modal>
  )
}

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
    <Modal
      open
      onClose={() => !busy && onClose()}
      title={tab ? 'Rename tab' : 'New tab'}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" form="idea-tab-form" loading={busy}>{tab ? 'Rename' : 'Add tab'}</Button>
        </>
      }
    >
      <form
        id="idea-tab-form"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <Field label="Name" hint={tab ? 'Its cards stay on it.' : undefined}>
          {(id) => <input id={id} autoFocus maxLength={40} value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />}
        </Field>
        {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
      </form>
    </Modal>
  )
}
