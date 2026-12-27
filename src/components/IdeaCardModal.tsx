import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react'
import {
  CalendarClock, Check, GripVertical, ImagePlus, MoveVertical, Pencil, Plus, Square, SquareCheckBig, Trash2, X,
} from 'lucide-react'
import { formatDate, todayISO } from '../lib/format'
import {
  addNote, cardsOn, deletePictures, dueText, hasInlinePictures, inlinePictures, newNote, noteText, patchNote, removeNote, sortNotes, tabLabel,
  uploadPicture, type CardPatch, type IdeaBank, type IdeaCard, type Note, type NotesChange, type Priority,
} from '../lib/ideas'
import { plainText } from '../lib/noteText'
import { errorMessage } from '../lib/supabase'
import { useDragSort, type DragSort } from '../lib/useDragSort'
import { useHiddenIds, useUndoableDelete } from '../lib/useUndoableDelete'
import { useToast } from '../context/ToastProvider'
import { BankDialog, bankButton, bankInput, bankMenu, bankRing, IconGrid, PrioritySelect } from './bank'
import { IdeaIcon } from './ideaIcons'
import { NoteBox, NoteTools } from './NoteBox'
import { NoteLines, NotePicture, NoteText } from './NoteText'
import { Button, cx, focusRing, inputClass, Menu, Modal, RichTextarea, Tick, touchTarget, type MenuItem } from './ui'

/** Old note ids are only unique within their card. */
export const noteKey = (cardId: string, noteId: string) => `${cardId}/${noteId}`

/** Text typed in a card's "Add a note" box but not added yet, so closing the card doesn't lose it. */
const unsent = new Map<string, string>()

const badge = 'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset'

function DueBadge({ note }: { note: Note }) {
  const today = todayISO()
  if (!note.due) return null
  const urgent = !note.completed && note.due <= today
  return (
    <span className={cx(badge, urgent ? 'bg-amber-50 text-amber-800 ring-amber-600/20' : 'bg-zinc-100 text-zinc-600 ring-zinc-500/20')}>
      <CalendarClock className="size-3" /> {note.completed ? formatDate(note.due) : dueText(note.due, today)}
    </span>
  )
}

/** Priority (unless it's the usual one) and due date. */
export function NoteBadges({ note, className }: { note: Note; className?: string }) {
  const important = note.urgency === 'Important'
  const maybe = note.urgency === 'Maybe'
  if (!important && !maybe && !note.due) return null
  return (
    <span className={cx('flex flex-wrap gap-1.5', className)}>
      {important && <span className={cx(badge, 'bg-red-50 text-red-700 ring-red-600/20')}>Important</span>}
      {maybe && <span className={cx(badge, 'bg-zinc-100 text-zinc-600 ring-zinc-500/20')}>Maybe</span>}
      <DueBadge note={note} />
    </span>
  )
}

interface NoteEdit {
  text: string
  urgency: Priority
  due: string
  cardId: string
  /** Stored pictures that were taken off. */
  removed: string[]
  added: File[]
}

interface CardProps {
  card: IdeaCard
  bank: IdeaBank
  userId: string
  menu: MenuItem[]
  changeNotes: (cardId: string, change: NotesChange) => Promise<void>
}

const REORDER = 'Reorder this note: drag, or use the up and down arrow keys'

/** A card's notes, and everything you can do to them. `full`: as the old idea bank showed them. */
function useCardNotes(
  { card, bank, userId, changeNotes }: Omit<CardProps, 'menu'>,
  /** In search results: only the notes that match, unless it's the card's name that does. */
  { full, match }: { full?: boolean; match?: (n: Note) => boolean } = {},
) {
  const toast = useToast()
  const hidden = useHiddenIds()
  const undoableDelete = useUndoableDelete()
  const [editing, setEditing] = useState<string | null>(null)
  /** Saves the open editor; set by it. Resolves to false when it couldn't. */
  const flush = useRef<(() => Promise<boolean>) | null>(null)

  const notes = card.ideas.filter((n) => !hidden.has(noteKey(card.id, n.id)))
  const found = match ? notes.filter(match) : []
  const shown = found.length ? found : notes
  const open = shown.filter((n) => !n.completed)
  const done = shown.filter((n) => n.completed)
  const attempt = (change: NotesChange) => void changeNotes(card.id, change).catch((err) => toast.error(`Couldn’t save: ${errorMessage(err)}`))
  const sort = useDragSort(open.map((n) => n.id), (ids) => attempt(sortNotes([...ids, ...done.map((n) => n.id)])))

  /** Closing, or opening another note, keeps what was typed. */
  async function leaveEditor(next: () => void) {
    if (flush.current && !(await flush.current())) return
    next()
  }

  function edit(n: Note) {
    if (hasInlinePictures(n)) return toast.info('This note’s picture is still being moved to private storage. Try again in a moment.')
    void leaveEditor(() => setEditing(n.id))
  }

  async function saveEdit(n: Note, e: NoteEdit): Promise<void> {
    const added: string[] = []
    try {
      for (const file of e.added) added.push(await uploadPicture(userId, file))
      const apply = (x: Note): Note => ({
        ...x,
        ...(e.text === noteText(n) ? {} : { content: e.text, format: 'text' as const }),
        urgency: e.urgency,
        due: e.due || null,
        images: [...(x.images ?? []).filter((p) => !e.removed.includes(p)), ...added],
      })
      if (e.cardId === card.id) await changeNotes(card.id, (all) => all.map((x) => (x.id === n.id ? apply(x) : x)))
      else {
        // Into the other card first: if something fails halfway there are two copies, never none.
        await changeNotes(e.cardId, addNote({ ...apply(n), id: crypto.randomUUID() }))
        await changeNotes(card.id, removeNote(n.id))
        toast.success(`Moved to “${bank.cards.find((c) => c.id === e.cardId)?.title}”.`)
      }
      void deletePictures(e.removed)
    } catch (err) {
      void deletePictures(added)
      throw err
    }
  }

  function remove(n: Note) {
    setEditing(null)
    undoableDelete({
      ids: [noteKey(card.id, n.id)],
      message: 'Note deleted.',
      run: async () => {
        await changeNotes(card.id, removeNote(n.id))
        await deletePictures(n.images ?? [])
      },
    })
  }

  const percent = notes.length ? Math.round((notes.filter((n) => n.completed).length / notes.length) * 100) : 0
  const canSort = open.length > 1 && !match
  const rowOf = (n: Note) => {
    if (editing === n.id) {
      return (
        <NoteEditor key={n.id} note={n} card={card} bank={bank} flush={flush} priority={!full}
          onSave={(e) => saveEdit(n, e)} onDone={() => setEditing(null)} onDelete={() => remove(n)} />
      )
    }
    const actions = { note: n, onTick: (completed: boolean) => attempt(patchNote(n.id, { completed })), onEdit: () => edit(n) }
    return full ? (
      <NoteFull key={n.id} {...actions} percent={percent} handle={canSort && !n.completed ? sort.handle(n.id) : undefined}
        onPriority={(urgency) => attempt(patchNote(n.id, { urgency }))} onDelete={() => remove(n)} />
    ) : (
      <NoteRow key={n.id} {...actions} />
    )
  }
  const row = full ? 'rounded-lg border border-bank-line bg-bank-muted/50 p-3 shadow-xs' : 'flex items-start border-b border-zinc-100 py-3 last:border-b-0'

  const list = (
    <>
      <ul className={cx('flex flex-col', full && 'gap-4')}>
        {open.map((n) => (
          <li key={n.id} {...sort.row(n.id)}
            className={cx(row, !full && 'gap-1', sort.dragging === n.id && (full ? 'relative z-10 bg-bank-muted' : 'relative z-10 rounded-lg bg-indigo-50'))}>
            {!full && canSort && editing !== n.id && (
              <button type="button" {...sort.handle(n.id)} title="Drag to reorder" aria-label={REORDER}
                className={cx('relative -ml-1.5 flex h-5 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded text-zinc-300 hover:text-zinc-500 active:cursor-grabbing',
                  focusRing, 'pointer-coarse:after:absolute pointer-coarse:after:-inset-y-2.5 pointer-coarse:after:-left-3 pointer-coarse:after:right-0')}>
                <GripVertical className="size-4" />
              </button>
            )}
            {rowOf(n)}
          </li>
        ))}
      </ul>

      {done.length > 0 && (
        <section aria-label="Done" className={cx(open.length > 0 && 'mt-4')}>
          <h3 className={full ? 'mb-2 text-sm text-bank-faint' : 'mb-1 text-xs font-medium tracking-wide text-zinc-500 uppercase'}>Done</h3>
          <ul className={cx(full && 'space-y-4')}>
            {done.map((n) => <li key={n.id} className={row}>{rowOf(n)}</li>)}
          </ul>
        </section>
      )}
    </>
  )

  return {
    list,
    count: notes.length,
    doneCount: notes.filter((n) => n.completed).length,
    leaveEditor,
    menuFor: (menu: MenuItem[]) => menu.map((m) => ({ ...m, onClick: () => void leaveEditor(m.onClick) })),
    add: (note: Note) => changeNotes(card.id, addNote(note)),
  }
}

/** One card, opened: its notes, and a box to add more. */
export function IdeaCardModal({ menu, onClose, ...props }: CardProps & { onClose: () => void }) {
  const { card, userId } = props
  const { list, count, doneCount, leaveEditor, menuFor, add } = useCardNotes(props)
  return (
    <Modal
      open
      size="lg"
      title={card.title}
      onClose={() => void leaveEditor(onClose)}
      footer={<AddNote key={card.id} card={card} userId={userId} onAdd={add} />}
    >
      <div className="mb-3 flex items-center gap-2.5 text-sm text-zinc-500">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
          <IdeaIcon name={card.icon} className="size-4" />
        </span>
        <span className="min-w-0 flex-1 truncate">
          {tabLabel(card.type)}
          {count > 0 && ` · ${doneCount} of ${count} done`}
        </span>
        <Menu label="Card actions" items={menuFor(menu)} />
      </div>
      {count === 0 && <p className="py-8 text-center text-sm text-zinc-500">Nothing here yet. Write your first note below.</p>}
      {list}
    </Modal>
  )
}

/** One card on the page with every note in full, as the old idea bank showed it. */
export function IdeaCardFull({
  match,
  sort,
  onChange,
  onDelete,
  onQuote,
  focus,
  onFocused,
  ...props
}: Omit<CardProps, 'menu'> & {
  match?: (n: Note) => boolean
  /** Puts the cards in order. Not in search results. */
  sort?: DragSort
  onChange: (patch: CardPatch) => void
  onDelete: () => void
  /** Not when there's nothing to quote. */
  onQuote?: () => void
  focus?: boolean
  onFocused?: () => void
}) {
  const { card, bank, userId } = props
  const { list, count, leaveEditor, add } = useCardNotes(props, { full: true, match })
  const [naming, setNaming] = useState(false)
  const [icon, setIcon] = useState<string | null>(null)
  const row = sort?.row(card.id)
  const menu: MenuItem[] = [
    ...bank.tabs.filter((t) => t.type !== card.type).map((t) => ({ label: `Move to ${tabLabel(t.type)}`, onClick: () => onChange({ type: t.type }) })),
    { label: 'Start a quote', onClick: () => onQuote?.(), hidden: !onQuote },
  ]

  return (
    <li id={cardAnchor(card.id)} {...row} className={cx('relative scroll-mt-18 rounded-lg border-2 border-bank-strong lg:scroll-mt-6', sort?.dragging === card.id && 'z-10')}>
      <div className="absolute inset-x-0 top-0 flex h-6 justify-center rounded-t-lg bg-bank-strong/10">
        {sort ? (
          <button type="button" {...sort.handle(card.id)} title="Drag to reorder" aria-label={`Reorder ${card.title}: drag, or use the up and down arrow keys`}
            className={cx('flex w-full cursor-move touch-none items-center justify-center rounded-t-md text-bank-strong pointer-coarse:w-24', bankRing)}>
            <GripVertical className="size-4" />
          </button>
        ) : (
          match && <span className="self-center text-xs text-bank-faint">{tabLabel(card.type)}</span>
        )}
      </div>
      <div className="pt-6">
        <div className="rounded-lg border border-bank-line bg-bank text-bank-ink shadow-xs">
          <div className="flex items-center gap-4 p-4">
            <button type="button" onClick={() => setIcon(card.icon)} title="Change icon" aria-label={`Change the icon of ${card.title}`} className={bankButton('ghost', 'icon')}>
              <IdeaIcon name={card.icon} />
            </button>
            {naming ? (
              <CardName title={card.title} onClose={() => setNaming(false)} onSave={(title) => onChange({ title })} />
            ) : (
              <div className="mt-1.5 flex min-w-0 flex-1 items-center">
                <h3 className="min-w-0 flex-1 text-2xl leading-none font-semibold tracking-tight break-words">{card.title}</h3>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setNaming(true)} title="Rename" aria-label={`Rename ${card.title}`} className={bankButton('ghost', 'icon')}><Pencil /></button>
                  <Menu label={`Move ${card.title}`} items={menu.map((m) => ({ ...m, onClick: () => void leaveEditor(m.onClick) }))} look={bankMenu}
                    trigger={{ className: bankButton('ghost', 'icon'), children: <MoveVertical /> }} />
                  <button type="button" onClick={() => void leaveEditor(onDelete)} title="Delete" aria-label={`Delete ${card.title}`} className={bankButton('ghost', 'icon')}><Trash2 /></button>
                </div>
              </div>
            )}
          </div>
          <div className={cx('space-y-4 p-6 pt-0', sort?.dragging && 'hidden')}>
            {!match && <AddNote bank card={card} userId={userId} onAdd={add} focus={focus} onFocused={onFocused} />}
            {count > 0 && <div>{list}</div>}
          </div>
        </div>
      </div>
      {icon !== null && (
        <BankDialog
          title="Change icon"
          onClose={() => setIcon(null)}
          footer={
            <>
              <button type="button" onClick={() => setIcon(null)} className={bankButton('outline')}>Cancel</button>
              <button type="button" className={bankButton('solid')}
                onClick={() => {
                  if (icon !== card.icon) onChange({ icon })
                  setIcon(null)
                }}>
                Save
              </button>
            </>
          }
        >
          <IconGrid value={icon} onPick={setIcon} />
        </BankDialog>
      )}
    </li>
  )
}

function CardName({ title, onClose, onSave }: { title: string; onClose: () => void; onSave: (title: string) => void }) {
  const [name, setName] = useState(title)
  return (
    <form
      className="mt-1.5 flex min-w-0 flex-1 items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        const next = name.trim()
        if (next && next !== title) onSave(next)
        onClose()
      }}
    >
      <input autoFocus maxLength={200} value={name} aria-label="Card name" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && onClose()}
        className={cx(bankInput, 'min-w-0 flex-1')} />
      <button type="submit" title="Save" aria-label="Save the name" className={bankButton('ghost', 'icon')}><Check /></button>
      <button type="button" title="Cancel" aria-label="Cancel" onClick={onClose} className={bankButton('ghost', 'icon')}><X /></button>
    </form>
  )
}

export const cardAnchor = (id: string) => `idea-card-${id}`

interface NoteActions {
  note: Note
  onTick: (done: boolean) => void
  onEdit: () => void
}

const labelOf = (text: string) => plainText(text).split('\n')[0].slice(0, 80) || 'Picture'

function NoteRow({ note, onTick, onEdit }: NoteActions) {
  const text = noteText(note)
  const label = labelOf(text)
  const pictures = [...inlinePictures(note), ...(note.images ?? [])]
  return (
    <div className="flex min-w-0 flex-1 items-start gap-3">
      <Tick checked={!!note.completed} label={`Done: ${label}`} onChange={onTick} />
      <div className={cx('min-w-0 flex-1', note.completed && 'opacity-60')}>
        {text && <NoteText text={text} className={cx(note.completed && 'line-through decoration-zinc-400')} />}
        {pictures.length > 0 && <div className={cx('flex flex-wrap gap-2', text && 'mt-2')}>{pictures.map((p) => <NotePicture key={p} src={p} />)}</div>}
        <NoteBadges note={note} className="mt-1.5" />
      </div>
      <button type="button" onClick={onEdit} title="Edit" aria-label={`Edit: ${label}`}
        className={cx('relative -mt-1 flex size-7 shrink-0 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700', focusRing, touchTarget)}>
        <Pencil className="size-4" />
      </button>
    </div>
  )
}

/** With the card's progress, the priority and the buttons under it. */
function NoteFull({
  note,
  percent,
  handle,
  onTick,
  onEdit,
  onPriority,
  onDelete,
}: NoteActions & { percent: number; handle?: ReturnType<DragSort['handle']>; onPriority: (p: Priority) => void; onDelete: () => void }) {
  const text = noteText(note)
  const label = labelOf(text)
  const pictures = [...inlinePictures(note), ...(note.images ?? [])]
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        {handle ? (
          <button type="button" {...handle} title="Drag to reorder" aria-label={REORDER} className={cx('relative cursor-grab touch-none rounded-sm text-bank-faint active:cursor-grabbing', bankRing, touchTarget)}>
            <GripVertical className="size-4" />
          </button>
        ) : (
          <GripVertical className="size-4 shrink-0 text-bank-faint" aria-hidden />
        )}
        <div className={cx('min-w-0 flex-1', note.completed && 'opacity-60')}>
          {text && <NoteLines text={text} gaps={note.format === 'text'} className={cx(note.completed && 'line-through')} />}
          {pictures.map((p) => <NotePicture key={p} src={p} full />)}
          {note.due && <p className="mt-2"><DueBadge note={note} /></p>}
        </div>
      </div>
      <div className="flex items-center justify-end gap-2 border-t border-bank-line pt-2">
        <div className="flex min-w-0 flex-1 items-center gap-2" title={`${percent}% of this card is done`}>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-bank-muted"><div className="h-full bg-bank-strong transition-all duration-300 ease-in-out" style={{ width: `${percent}%` }} /></div>
          <span className="text-xs text-bank-faint">{percent}%</span>
        </div>
        <PrioritySelect value={note.urgency ?? 'Medium'} onChange={(e) => onPriority(e.target.value as Priority)} aria-label={`Priority: ${label}`} className="w-26 sm:w-30" />
        <div className="flex sm:gap-2">
          <button type="button" aria-pressed={!!note.completed} title={note.completed ? 'Not done' : 'Done'} aria-label={`Done: ${label}`} onClick={() => onTick(!note.completed)} className={bankButton('ghost', 'small')}>
            {note.completed ? <SquareCheckBig /> : <Square />}
          </button>
          <button type="button" onClick={onEdit} title="Edit" aria-label={`Edit: ${label}`} className={bankButton('ghost', 'small')}><Pencil /></button>
          <button type="button" onClick={onDelete} title="Delete" aria-label={`Delete: ${label}`} className={bankButton('ghost', 'small')}><Trash2 /></button>
        </div>
      </div>
    </div>
  )
}

const pastedPictures = (e: ClipboardEvent) => [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'))

function NoteEditor({
  note,
  card,
  bank,
  flush,
  priority,
  onSave,
  onDone,
  onDelete,
}: {
  note: Note
  card: IdeaCard
  bank: IdeaBank
  flush: { current: (() => Promise<boolean>) | null }
  /** Has no priority of its own next to it. */
  priority: boolean
  onSave: (edit: NoteEdit) => Promise<void>
  onDone: () => void
  onDelete: () => void
}) {
  const start = useMemo<NoteEdit>(
    () => ({ text: noteText(note), urgency: note.urgency ?? 'Medium', due: note.due ?? '', cardId: card.id, removed: [], added: [] }),
    // Only what it was when the editor opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )
  const [form, setForm] = useState(start)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const toast = useToast()
  const left = useRef(false)
  const file = useRef<HTMLInputElement>(null)
  const set = (patch: Partial<NoteEdit>) => setForm((f) => ({ ...f, ...patch }))
  const kept = (note.images ?? []).filter((p) => !form.removed.includes(p))
  const previews = useMemo(() => form.added.map((f) => URL.createObjectURL(f)), [form.added])
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews])

  const edit = form
  const empty = !edit.text.trim() && !kept.length && !edit.added.length
  const changed = JSON.stringify({ ...edit, added: edit.added.length }) !== JSON.stringify({ ...start, added: 0 })

  async function save(): Promise<boolean> {
    if (busy) return false
    if (empty) {
      setError('Write something, or delete the note.')
      return false
    }
    if (!changed) {
      onDone()
      return true
    }
    setBusy(true)
    setError(null)
    try {
      await onSave(edit)
      onDone()
      return true
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
      return false
    }
  }

  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    flush.current = save
    return () => {
      flush.current = null
    }
  })

  // The phone's Back button closes the card without asking: keep what was typed then too.
  const unsaved = useRef<(() => void) | null>(null)
  unsaved.current =
    changed && !empty && !busy && !left.current ? () => void onSave(edit).catch((err) => toast.error(`Couldn’t save your note: ${errorMessage(err)}`)) : null
  useEffect(() => () => unsaved.current?.(), [])
  const leave = (next: () => void) => {
    left.current = true
    unsaved.current = null
    next()
  }

  const pick = (files: File[]) => files.length && setForm((f) => ({ ...f, added: [...f.added, ...files] }))
  const picture = (src: string, onRemove: () => void) => (
    <span key={src} className="relative mt-1 block w-fit max-w-full">
      <NotePicture src={src} full />
      <button type="button" onClick={onRemove} title="Remove picture" aria-label="Remove picture"
        className={bankButton('solid', 'small', 'absolute! top-2 right-2 shadow')}>
        <X />
      </button>
    </span>
  )

  return (
    <form
      className="min-w-0 flex-1 space-y-2"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <NoteTools boxRef={box} onPicture={() => file.current?.click()} />
      <NoteBox
        boxRef={box}
        start={start.text}
        onText={(text) => set({ text })}
        onPictures={pick}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault()
            void save()
          }
        }}
      >
        {kept.map((p) => picture(p, () => set({ removed: [...form.removed, p] })))}
        {previews.map((u, i) => picture(u, () => set({ added: form.added.filter((_, x) => x !== i) })))}
      </NoteBox>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={busy} className={bankButton('solid', 'sm')}>Save</button>
        <button type="button" disabled={busy} onClick={() => leave(onDone)} className={bankButton('ghost', 'sm')}>Cancel</button>
        <span className="flex flex-wrap items-center gap-2 sm:ml-auto">
          {priority && <PrioritySelect value={form.urgency} onChange={(e) => set({ urgency: e.target.value as Priority })} aria-label="Priority" className="w-30" />}
          <input type="date" value={form.due} onChange={(e) => set({ due: e.target.value })} title="Due date" aria-label="Due date" className={cx(bankInput, 'min-h-9! w-auto!')} />
          <CardSelect bank={bank} value={form.cardId} onChange={(cardId) => set({ cardId })} className={cx(bankInput, 'min-h-9! w-44!')} />
          {priority && <button type="button" disabled={busy} onClick={() => leave(onDelete)} title="Delete" aria-label="Delete this note" className={bankButton('ghost', 'small')}><Trash2 /></button>}
        </span>
        <input ref={file} type="file" accept="image/*" multiple hidden
          onChange={(e) => {
            pick([...(e.target.files ?? [])])
            e.target.value = ''
          }} />
      </div>
    </form>
  )
}

/** Every card, grouped by tab. */
export function CardSelect({ bank, value, onChange, className }: { bank: IdeaBank; value: string; onChange: (cardId: string) => void; className?: string }) {
  const hidden = useHiddenIds()
  return (
    <select aria-label="Card" title="Card" value={value} onChange={(e) => onChange(e.target.value)} className={className}>
      {bank.tabs.map((t) => {
        const cards = cardsOn(bank.cards, t.type).filter((c) => !hidden.has(c.id))
        return cards.length > 0 && (
          <optgroup key={t.type} label={tabLabel(t.type)}>
            {cards.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </optgroup>
        )
      })}
    </select>
  )
}

/** Enter adds, Shift+Enter starts a new line. A picture can come with or without text. */
function AddNote({
  card,
  userId,
  onAdd,
  bank,
  focus,
  onFocused,
}: {
  card: IdeaCard
  userId: string
  onAdd: (note: Note) => Promise<void>
  /** On a card in the old idea bank's look. */
  bank?: boolean
  focus?: boolean
  onFocused?: () => void
}) {
  const toast = useToast()
  const [text, setText] = useState(() => unsent.get(card.id) ?? '')
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (!focus) return
    box.current?.querySelector('textarea')?.focus()
    onFocused?.()
  }, [focus, onFocused])
  const type = (value: string) => {
    setText(value)
    if (value.trim()) unsent.set(card.id, value)
    else unsent.delete(card.id)
  }

  async function add(files: File[] = []) {
    const body = text.trim()
    if (busy || (!body && !files.length)) return
    const images: string[] = []
    try {
      if (files.length) {
        setBusy(true)
        for (const f of files) images.push(await uploadPicture(userId, f))
      }
      type('')
      await onAdd(newNote(body, images))
    } catch (err) {
      if (body) type(body)
      void deletePictures(images)
      toast.error(`Couldn’t add it: ${errorMessage(err)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      ref={box}
      className="flex w-full items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        void add()
      }}
    >
      <RichTextarea
        toolbar={false}
        value={text}
        onValueChange={type}
        rows={Math.min(5, text.split('\n').length)}
        placeholder={bank ? 'Add a new idea...' : 'Add a note…'}
        aria-label={`Add a note to ${card.title}`}
        onKeyDown={(e: KeyboardEvent) => {
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
          e.preventDefault()
          void add()
        }}
        onPaste={(e) => {
          const files = pastedPictures(e)
          if (!files.length) return
          e.preventDefault()
          void add(files)
        }}
        className={cx(bank ? cx(bankInput, 'py-[7px] md:py-[9px]') : inputClass, 'field-sizing-content max-h-40 min-h-10 flex-1 resize-none')}
      />
      {bank ? (
        <button type="submit" disabled={busy} title="Add" aria-label={`Add to ${card.title}`} className={bankButton('solid', 'icon')}
          onClick={() => !text.trim() && box.current?.querySelector('textarea')?.focus()}>
          <Plus />
        </button>
      ) : (
        <>
          <Button variant="secondary" className="px-2.5" loading={busy} title="Add a picture" aria-label="Add a picture" onClick={() => file.current?.click()}>
            {!busy && <ImagePlus className="size-4" />}
          </Button>
          <Button type="submit" disabled={busy || !text.trim()}><Plus className="size-4" /> Add</Button>
        </>
      )}
      <input ref={file} type="file" accept="image/*" multiple hidden
        onChange={(e) => {
          void add([...(e.target.files ?? [])])
          e.target.value = ''
        }} />
    </form>
  )
}
