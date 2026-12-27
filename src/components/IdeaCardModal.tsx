import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type PointerEvent } from 'react'
import { flushSync } from 'react-dom'
import { CalendarClock, GripVertical, ImagePlus, Pencil, Plus, Trash2, X } from 'lucide-react'
import { formatDate, todayISO } from '../lib/format'
import {
  addNote, cardsOn, deletePictures, dueText, hasInlinePictures, inlinePictures, newNote, noteText, patchNote, removeNote, sortNotes, tabLabel,
  uploadPicture, type IdeaBank, type IdeaCard, type Note, type NotesChange, type Priority,
} from '../lib/ideas'
import { plainText } from '../lib/noteText'
import { errorMessage } from '../lib/supabase'
import { useHiddenIds, useUndoableDelete } from '../lib/useUndoableDelete'
import { useToast } from '../context/ToastProvider'
import { IdeaIcon } from './ideaIcons'
import { NotePicture, NoteText } from './NoteText'
import { Button, cx, Field, focusRing, inputClass, Menu, Modal, RichTextarea, Tick, touchTarget, type MenuItem } from './ui'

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

/** Reordering by dragging a handle (mouse or touch) or with the arrow keys on it. */
function useDragSort(ids: string[], onSort: (ids: string[]) => void) {
  const rows = useRef(new Map<string, HTMLElement>())
  const [drag, setDrag] = useState<{ id: string; order: string[] } | null>(null)

  const swap = (list: string[], a: number, b: number) => {
    const next = [...list]
    ;[next[a], next[b]] = [next[b], next[a]]
    return next
  }

  function start(id: string, e: PointerEvent<HTMLElement>) {
    if (e.button !== 0) return
    e.preventDefault() // no text selection
    e.currentTarget.focus()
    let order = ids
    const scroller = e.currentTarget.closest<HTMLElement>('.overflow-y-auto')
    setDrag({ id, order })
    const middle = (x: string) => {
      const r = rows.current.get(x)!.getBoundingClientRect()
      return r.top + r.height / 2
    }
    const move = (ev: globalThis.PointerEvent) => {
      // On the page itself, stay clear of the phone's top bar and bottom tabs.
      const { top, bottom } = scroller?.getBoundingClientRect() ?? { top: 56, bottom: window.innerHeight - 64 }
      if (ev.clientY < top + 40) (scroller ?? window).scrollBy(0, -12)
      else if (ev.clientY > bottom - 40) (scroller ?? window).scrollBy(0, 12)
      // A fast drag can pass several rows between two moves. At most one trip through the list.
      for (let steps = order.length; steps > 0; steps--) {
        const i = order.indexOf(id)
        const to = i > 0 && ev.clientY < middle(order[i - 1]) ? i - 1 : i < order.length - 1 && ev.clientY > middle(order[i + 1]) ? i + 1 : i
        if (to === i) return
        order = swap(order, i, to)
        flushSync(() => setDrag({ id, order })) // measured again on the next step
      }
    }
    const end = (ev: globalThis.PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      setDrag(null)
      if (ev.type === 'pointerup' && order.some((x, i) => x !== ids[i])) onSort(order)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  function onKey(id: string, e: KeyboardEvent) {
    const i = ids.indexOf(id)
    const to = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : -1
    if (to < 0 || to >= ids.length) return
    e.preventDefault()
    onSort(swap(ids, i, to))
  }

  return {
    dragging: drag?.id ?? null,
    /** For the row: rows keep their place in the page while dragging and only trade `order`. */
    row: (id: string) => ({
      ref: (el: HTMLElement | null) => {
        if (el) rows.current.set(id, el)
        else rows.current.delete(id)
      },
      style: { order: (drag?.order ?? ids).indexOf(id) },
    }),
    handle: (id: string) => ({ onPointerDown: (e: PointerEvent<HTMLElement>) => start(id, e), onKeyDown: (e: KeyboardEvent) => onKey(id, e) }),
  }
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

/** A card's notes, and everything you can do to them. `full`: with pictures, priority and buttons on every note. */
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

  const rowOf = (n: Note) =>
    editing === n.id ? (
      <NoteEditor key={n.id} note={n} card={card} bank={bank} flush={flush} onSave={(e) => saveEdit(n, e)} onDone={() => setEditing(null)} onDelete={() => remove(n)} />
    ) : (
      <NoteRow key={n.id} note={n} onTick={(completed) => attempt(patchNote(n.id, { completed }))} onEdit={() => edit(n)}
        full={full ? { onPriority: (urgency) => attempt(patchNote(n.id, { urgency })), onDelete: () => remove(n) } : undefined} />
    )
  const row = cx('flex items-start', full ? 'rounded-lg bg-zinc-100/50 p-3 ring-1 ring-zinc-200/70 ring-inset' : 'border-b border-zinc-100 py-3 last:border-b-0')

  const list = (
    <>
      <ul className={cx('flex flex-col', full && 'gap-2.5')}>
        {open.map((n) => (
          <li key={n.id} {...sort.row(n.id)} className={cx(row, 'gap-1', sort.dragging === n.id && 'relative z-10 rounded-lg bg-indigo-50')}>
            {open.length > 1 && !match && editing !== n.id && (
              <button type="button" {...sort.handle(n.id)} title="Drag to reorder" aria-label="Reorder this note: drag, or use the up and down arrow keys"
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
          <h3 className={cx('text-xs font-medium tracking-wide text-zinc-500 uppercase', full ? 'mb-2' : 'mb-1')}>Done</h3>
          <ul className={cx(full && 'space-y-2.5')}>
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

/** One card on the page with every note in full, like the old idea bank. */
export function IdeaCardFull({
  menu,
  match,
  onEdit,
  focus,
  onFocused,
  ...props
}: CardProps & { match?: (n: Note) => boolean; onEdit: () => void; focus?: boolean; onFocused?: () => void }) {
  const { card, userId } = props
  const { list, count, doneCount, leaveEditor, menuFor, add } = useCardNotes(props, { full: true, match })
  return (
    <li id={cardAnchor(card.id)} className="scroll-mt-18 rounded-xl bg-surface p-4 shadow-sm ring-1 ring-zinc-300 sm:p-5 lg:scroll-mt-6 dark:ring-zinc-400">
      <div className="flex items-center gap-3">
        <IdeaIcon name={card.icon} className="size-5 shrink-0 text-zinc-700" />
        <h2 className="min-w-0 flex-1 text-lg font-semibold break-words text-zinc-900">{card.title}</h2>
        <button type="button" onClick={() => void leaveEditor(onEdit)} title="Edit card" aria-label={`Edit card: ${card.title}`} className={iconButton}>
          <Pencil className="size-4" />
        </button>
        <Menu label={`Actions for ${card.title}`} items={menuFor(menu)} />
      </div>
      <div className="mt-2 flex items-center gap-3 text-xs text-zinc-500 tabular-nums">
        {match && <span className="shrink-0">{tabLabel(card.type)}</span>}
        <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-100" aria-hidden>
          <span className="block h-full rounded-full bg-indigo-600 transition-[width]" style={{ width: `${count ? (doneCount / count) * 100 : 0}%` }} />
        </span>
        <span className="shrink-0">{count ? `${doneCount} of ${count} done` : 'No notes yet'}</span>
      </div>
      {!match && <div className="mt-4"><AddNote quiet card={card} userId={userId} onAdd={add} focus={focus} onFocused={onFocused} /></div>}
      {count > 0 && <div className="mt-4">{list}</div>}
    </li>
  )
}

export const cardAnchor = (id: string) => `idea-card-${id}`

const iconButton = cx('relative flex size-7 shrink-0 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700', focusRing, touchTarget)

const PRIORITY_INK: Record<Priority, string> = { Important: 'text-red-700', Medium: 'text-amber-700', Maybe: 'text-emerald-700' }

function PriorityOptions() {
  return (
    <>
      <option className="text-zinc-900">Important</option>
      <option className="text-zinc-900" value="Medium">Normal</option>
      <option className="text-zinc-900">Maybe</option>
    </>
  )
}

function NoteRow({
  note,
  onTick,
  onEdit,
  full,
}: {
  note: Note
  onTick: (done: boolean) => void
  onEdit: () => void
  full?: { onPriority: (p: Priority) => void; onDelete: () => void }
}) {
  const text = noteText(note)
  const label = plainText(text).split('\n')[0].slice(0, 80) || 'Picture'
  const pictures = [...inlinePictures(note), ...(note.images ?? [])]
  const urgency = note.urgency ?? 'Medium'
  const editButton = (
    <button type="button" onClick={onEdit} title="Edit" aria-label={`Edit: ${label}`} className={cx(iconButton, !full && '-mt-1')}>
      <Pencil className="size-4" />
    </button>
  )
  return (
    <div className="flex min-w-0 flex-1 items-start gap-3">
      <Tick checked={!!note.completed} label={`Done: ${label}`} onChange={onTick} />
      <div className="min-w-0 flex-1">
        <div className={cx(note.completed && 'opacity-60')}>
          {text && <NoteText text={text} className={cx(note.completed && 'line-through decoration-zinc-400')} />}
          {pictures.length > 0 && (
            <div className={cx('flex flex-wrap', full ? 'gap-3' : 'gap-2', text && 'mt-2')}>{pictures.map((p) => <NotePicture key={p} src={p} full={!!full} />)}</div>
          )}
          {!full && <NoteBadges note={note} className="mt-1.5" />}
        </div>
        {full && (
          <div className="mt-3 flex items-center gap-1.5 border-t border-zinc-200 pt-2">
            <select value={urgency} onChange={(e) => full.onPriority(e.target.value as Priority)} aria-label={`Priority: ${label}`}
              className={cx('h-7 rounded-md bg-surface px-1.5 text-xs font-medium ring-1 ring-zinc-300 ring-inset pointer-coarse:min-h-11', focusRing, PRIORITY_INK[urgency])}>
              <PriorityOptions />
            </select>
            <DueBadge note={note} />
            <span className="ml-auto flex gap-1 pointer-coarse:gap-4">
              {editButton}
              <button type="button" onClick={full.onDelete} title="Delete" aria-label={`Delete: ${label}`} className={cx(iconButton, 'hover:text-red-600')}>
                <Trash2 className="size-4" />
              </button>
            </span>
          </div>
        )}
      </div>
      {!full && editButton}
    </div>
  )
}

const pastedPictures = (e: ClipboardEvent) => [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'))

function NoteEditor({
  note,
  card,
  bank,
  flush,
  onSave,
  onDone,
  onDelete,
}: {
  note: Note
  card: IdeaCard
  bank: IdeaBank
  flush: { current: (() => Promise<boolean>) | null }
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

  const edit = { ...form, text: form.text.trim() }
  const empty = !edit.text && !kept.length && !edit.added.length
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

  const box = useRef<HTMLFormElement>(null)
  useEffect(() => {
    const el = box.current?.querySelector('textarea')
    el?.setSelectionRange(el.value.length, el.value.length)
  }, [])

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
  const removeButton = cx('absolute -top-2 -right-2 flex size-6 items-center justify-center rounded-full bg-surface text-zinc-600 shadow ring-1 ring-zinc-200 hover:text-red-600', focusRing, touchTarget)

  return (
    <form
      ref={box}
      className="min-w-0 flex-1 space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <RichTextarea
        value={form.text}
        onValueChange={(text) => set({ text })}
        autoFocus
        aria-label="Note"
        rows={Math.min(14, Math.max(3, form.text.split('\n').length + 1))}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') void save()
        }}
        onPaste={(e) => {
          const files = pastedPictures(e)
          if (!files.length) return
          e.preventDefault()
          pick(files)
        }}
        className={cx(inputClass, 'field-sizing-content max-h-96 min-h-20')}
      />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label="Priority">
          {(id) => (
            <select id={id} value={form.urgency} onChange={(e) => set({ urgency: e.target.value as Priority })} className={inputClass}>
              <PriorityOptions />
            </select>
          )}
        </Field>
        <Field label="Due date">
          {(id) => <input id={id} type="date" value={form.due} onChange={(e) => set({ due: e.target.value })} className={inputClass} />}
        </Field>
        <Field label="Card" className="col-span-2 sm:col-span-1">
          {(id) => <CardSelect id={id} bank={bank} value={form.cardId} onChange={(cardId) => set({ cardId })} />}
        </Field>
      </div>
      {(kept.length > 0 || form.added.length > 0) && (
        <div className="flex flex-wrap gap-3 pt-1">
          {kept.map((p) => (
            <span key={p} className="relative">
              <NotePicture src={p} className="size-20" />
              <button type="button" className={removeButton} aria-label="Remove picture" onClick={() => set({ removed: [...form.removed, p] })}><X className="size-3.5" /></button>
            </span>
          ))}
          {previews.map((u, i) => (
            <span key={u} className="relative">
              <NotePicture src={u} className="size-20" />
              <button type="button" className={removeButton} aria-label="Remove picture" onClick={() => set({ added: form.added.filter((_, x) => x !== i) })}><X className="size-3.5" /></button>
            </span>
          ))}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" className="-ml-2.5" onClick={() => file.current?.click()}><ImagePlus className="size-4" /> Add picture</Button>
        <Button variant="ghost" size="sm" className="mr-auto text-red-600" disabled={busy} onClick={() => leave(onDelete)}><Trash2 className="size-4" /> Delete</Button>
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => leave(onDone)}>Cancel</Button>
        <Button type="submit" size="sm" loading={busy}>Save</Button>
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
export function CardSelect({ id, bank, value, onChange, className }: { id?: string; bank: IdeaBank; value: string; onChange: (cardId: string) => void; className?: string }) {
  const hidden = useHiddenIds()
  return (
    <select id={id} aria-label={id ? undefined : 'Card'} value={value} onChange={(e) => onChange(e.target.value)} className={cx(inputClass, className)}>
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
  quiet,
  focus,
  onFocused,
}: {
  card: IdeaCard
  userId: string
  onAdd: (note: Note) => Promise<void>
  /** With one on every card, a plain button. */
  quiet?: boolean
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
        placeholder="Add a note…"
        aria-label={`Add a note to ${card.title}`}
        onKeyDown={(e) => {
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
        className={cx(inputClass, 'field-sizing-content max-h-40 min-h-10 flex-1 resize-none')}
      />
      <Button variant="secondary" className="px-2.5" loading={busy} title="Add a picture" aria-label="Add a picture" onClick={() => file.current?.click()}>
        {!busy && <ImagePlus className="size-4" />}
      </Button>
      <Button type="submit" variant={quiet ? 'secondary' : 'primary'} disabled={busy || !text.trim()}><Plus className="size-4" /> Add</Button>
      <input ref={file} type="file" accept="image/*" multiple hidden
        onChange={(e) => {
          void add([...(e.target.files ?? [])])
          e.target.value = ''
        }} />
    </form>
  )
}
