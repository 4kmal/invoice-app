// The owner's idea bank: tabs (`tabcard`) → cards (`ideas`) → notes (json in the card).
// Set up by supabase/migrations/ideas.sql. Loaded only for the owner (see lib/useIdeaBank.ts).
import { check, deleteReceipt, uploadReceipt } from './api'
import { daysBetween, formatDate } from './format'
import { fileToReceipt } from './image'
import { htmlToText, plainText, prettyUrl } from './noteText'
import { supabase } from './supabase'

export type Priority = 'Important' | 'Medium' | 'Maybe'

export interface Note {
  id: string
  /** Note text (lib/noteText.ts) when format is 'text'; HTML from the old app otherwise. */
  content: string
  format?: 'text'
  urgency?: Priority
  completed?: boolean
  /** Paths in the private `invoice-receipts` bucket. */
  images?: string[]
  /** YYYY-MM-DD */
  due?: string | null
}

export interface IdeaCard {
  id: string
  title: string
  icon: string
  /** The tab it's on. */
  type: string
  order: number
  ideas: Note[]
  updated_at: string
}

export interface IdeaTab {
  type: string
  position: number
}

export interface IdeaBank {
  tabs: IdeaTab[]
  cards: IdeaCard[]
}

export type CardPatch = Partial<Pick<IdeaCard, 'title' | 'icon' | 'type' | 'order'>>
/** Must go by note id, not by position: it may run again on a newer copy of the card. */
export type NotesChange = (notes: Note[]) => Note[]

const COLUMNS = 'id, title, icon, type, order, ideas, updated_at'

const byOrder = (a: IdeaCard, b: IdeaCard) => a.order - b.order || a.title.localeCompare(b.title)

// ---------------------------------------------------------------------------
// Cards and notes
// ---------------------------------------------------------------------------

export async function listIdeaBank(): Promise<IdeaBank> {
  const [tabs, cards] = await Promise.all([
    supabase.from('tabcard').select('type, position').order('position').order('type'),
    supabase.from('ideas').select(COLUMNS),
  ])
  check(tabs.error)
  check(cards.error)
  return { tabs: (tabs.data ?? []) as IdeaTab[], cards: ((cards.data ?? []) as IdeaCard[]).sort(byOrder) }
}

export const cardsOn = (cards: IdeaCard[], tab: string) => cards.filter((c) => c.type === tab).sort(byOrder)

/** Goes last on its tab. */
export const nextOrder = (cards: IdeaCard[], tab: string) => Math.max(-1, ...cards.filter((c) => c.type === tab).map((c) => c.order)) + 1

export async function addCard(card: Pick<IdeaCard, 'title' | 'icon' | 'type' | 'order'>): Promise<IdeaCard> {
  const { data, error } = await supabase.from('ideas').insert({ ...card, ideas: [] }).select(COLUMNS).single()
  check(error)
  return data as IdeaCard
}

export async function updateCard(id: string, patch: CardPatch): Promise<IdeaCard> {
  const { data, error } = await supabase.from('ideas').update(patch).eq('id', id).select(COLUMNS).maybeSingle()
  check(error)
  if (!data) throw new Error('That card was deleted somewhere else.')
  return data as IdeaCard
}

export async function deleteCard(card: IdeaCard): Promise<void> {
  const { data, error } = await supabase.from('ideas').delete().eq('id', card.id).select('ideas')
  check(error)
  await deletePictures(((data ?? []) as Pick<IdeaCard, 'ideas'>[]).flatMap((c) => c.ideas.flatMap((n) => n.images ?? [])))
}

export const deletePictures = (paths: string[]) => Promise.all(paths.map(deleteReceipt))

/**
 * All of a card's notes are saved together, so this only saves over the copy it started from. When the card
 * changed somewhere else (another tab, your phone), it takes the newer copy and makes the same change to that.
 */
export async function changeNotes(card: IdeaCard, change: NotesChange): Promise<IdeaCard> {
  let current = card
  for (let tries = 0; tries < 5; tries++) {
    const { data, error } = await supabase
      .from('ideas')
      .update({ ideas: change(current.ideas) })
      .eq('id', card.id)
      .eq('updated_at', current.updated_at)
      .select(COLUMNS)
      .maybeSingle()
    check(error)
    if (data) return data as IdeaCard
    const fresh = await supabase.from('ideas').select(COLUMNS).eq('id', card.id).maybeSingle()
    check(fresh.error)
    if (!fresh.data) throw new Error('That card was deleted somewhere else.')
    current = fresh.data as IdeaCard
  }
  throw new Error('This card keeps changing somewhere else. Please try again.')
}

export const newNote = (text: string, images: string[] = []): Note => ({
  id: crypto.randomUUID(), content: text, format: 'text', urgency: 'Medium', completed: false, images,
})

export const addNote = (note: Note): NotesChange => (notes) => (notes.some((n) => n.id === note.id) ? notes : [...notes, note])
export const patchNote = (id: string, patch: Partial<Note>): NotesChange => (notes) => notes.map((n) => (n.id === id ? { ...n, ...patch } : n))
export const removeNote = (id: string): NotesChange => (notes) => notes.filter((n) => n.id !== id)
/** Puts these in this order; notes it doesn't know about stay, at the end. */
export const sortNotes = (ids: string[]): NotesChange => (notes) => {
  const at = new Map(ids.map((id, i) => [id, i]))
  return [...notes].sort((a, b) => (at.get(a.id) ?? ids.length) - (at.get(b.id) ?? ids.length))
}

const converted = new Map<string, string>()

export function noteText(n: Note): string {
  if (n.format === 'text') return n.content
  let text = converted.get(n.content)
  if (text === undefined) converted.set(n.content, (text = htmlToText(n.content)))
  return text
}

/** A note on one line, for a card's front and the Dashboard. */
export const notePreview = (n: Note) =>
  plainText(noteText(n))
    .replace(/https?:\/\/[^\s<>"]+/g, prettyUrl)
    .split('\n')
    .map((line) => line.replace(/^\s*([-•*]|\d+[.)])\s+/, '').trim())
    .filter(Boolean)
    .join(' · ')
    .slice(0, 220) || 'Picture'

// ---------------------------------------------------------------------------
// Pictures. The old app kept them inside the note's HTML, so every visit downloaded all of them.
// ---------------------------------------------------------------------------

const INLINE_PICTURE = /<img[^>]+src="data:image\//i
export const hasInlinePictures = (n: Note) => n.format !== 'text' && INLINE_PICTURE.test(n.content)
/** Shown until they're moved. */
export const inlinePictures = (n: Note): string[] =>
  hasInlinePictures(n) ? [...n.content.matchAll(/src="(data:image\/[^"]+)"/gi)].map((m) => m[1]) : []

const MAX_PICTURE = 2 * 1024 * 1024 // the bucket's limit

/** Shrinks a photo and stores it → its path. A GIF is stored as it is, because shrinking would stop it moving. */
export const uploadPicture = async (userId: string, file: File) => {
  if (!file.type.startsWith('image/')) throw new Error('Please choose a picture.')
  if (file.type === 'image/gif') {
    if (file.size > MAX_PICTURE) throw new Error('That GIF is over 2 MB. Please pick a smaller one.')
    return uploadReceipt(userId, file)
  }
  return uploadReceipt(userId, await fileToReceipt(file))
}

/** Moves pictures out of a card's notes into private storage, as they are when they fit. Null: nothing to move. */
export async function movePictures(userId: string, card: IdeaCard): Promise<IdeaCard | null> {
  let latest: IdeaCard | null = null
  for (const note of card.ideas.filter(hasInlinePictures)) {
    const paths: string[] = []
    try {
      const { body } = new DOMParser().parseFromString(note.content, 'text/html')
      for (const img of body.querySelectorAll('img[src^="data:image/"]')) {
        const blob = await (await fetch(img.getAttribute('src')!)).blob()
        const fits = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(blob.type) && blob.size <= MAX_PICTURE
        paths.push(await (fits ? uploadReceipt(userId, blob) : uploadPicture(userId, new File([blob], 'picture', { type: blob.type }))))
        img.remove()
      }
      const content = body.innerHTML
      latest = await changeNotes(latest ?? card, (notes) =>
        notes.map((n) => (n.id === note.id && n.content === note.content ? { ...n, content, images: [...(n.images ?? []), ...paths] } : n)),
      )
      // Changed or already moved somewhere else in the meantime: these copies aren't used.
      if (!latest.ideas.some((n) => n.images?.includes(paths[0]))) await deletePictures(paths)
    } catch (err) {
      await deletePictures(paths)
      throw err
    }
  }
  return latest
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

const LABELS: Record<string, string> = {
  ideas: 'My Ideas', projects: 'My Projects', todo: 'My To-Do', resources: 'My Resources', 'my-quote': 'My Quote',
}

/** The old app's tabs are keys ("todo" → "My To-Do"); newer ones are named as typed. */
export function tabLabel(type: string): string {
  if (LABELS[type]) return LABELS[type]
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(type)) return type
  const s = type.replace(/-/g, ' ')
  return s[0].toUpperCase() + s.slice(1)
}

/** A readable reason why this can't be a tab's name, or null. */
export function tabNameProblem(name: string, tabs: IdeaTab[], self?: string): string | null {
  const wanted = name.trim().toLowerCase()
  if (!wanted) return 'Give the tab a name.'
  const taken = tabs.some((t) => t.type !== self && [t.type.toLowerCase(), tabLabel(t.type).toLowerCase()].includes(wanted))
  return taken ? 'You already have a tab with that name.' : null
}

export async function addTab(name: string, tabs: IdeaTab[]): Promise<void> {
  const position = Math.max(0, ...tabs.map((t) => t.position)) + 1
  check((await supabase.from('tabcard').insert({ type: name.trim(), count: 0, position })).error)
}

/** Its cards come along (on update cascade). */
export async function renameTab(type: string, name: string): Promise<void> {
  check((await supabase.from('tabcard').update({ type: name.trim() }).eq('type', type)).error)
}

export async function sortTabs(types: string[]): Promise<void> {
  const done = await Promise.all(types.map((type, i) => supabase.from('tabcard').update({ position: i + 1 }).eq('type', type)))
  for (const { error } of done) check(error)
}

export async function deleteTab(type: string): Promise<void> {
  const { error } = await supabase.from('tabcard').delete().eq('type', type)
  if (error?.code === '23503') throw new Error('Move or delete its cards first.')
  check(error)
}

// ---------------------------------------------------------------------------
// Due dates (also on the Dashboard)
// ---------------------------------------------------------------------------

export function dueText(due: string, today: string): string {
  const d = daysBetween(today, due)
  if (d < 0) return `${-d} day${d === -1 ? '' : 's'} late`
  return d === 0 ? 'Due today' : d === 1 ? 'Due tomorrow' : `Due ${formatDate(due)}`
}

export interface DueIdea {
  card: IdeaCard
  note: Note
  text: string
  when: string
  late: boolean
}

/** Unfinished notes that are late or due today, oldest first. */
export async function listDueIdeas(today: string): Promise<DueIdea[]> {
  const { cards } = await listIdeaBank()
  return cards
    .flatMap((card) => card.ideas.filter((n) => n.due && !n.completed && n.due <= today).map((note) => ({ card, note, due: note.due! })))
    .sort((a, b) => a.due.localeCompare(b.due))
    .map(({ card, note, due }) => ({
      card, note, text: notePreview(note), when: dueText(due, today), late: due < today,
    }))
}

// ---------------------------------------------------------------------------
// Quotes, exports and backup
// ---------------------------------------------------------------------------

/** What's left to do on a card, as line items for a new quote (the database allows 1,000 characters each). */
export const quoteLines = (card: IdeaCard): string[] =>
  card.ideas
    .filter((n) => !n.completed)
    .map((n) => plainText(noteText(n), { bold: true }).trim().slice(0, 1000))
    .filter(Boolean)
    .slice(0, 100)

export function tabAsText(tab: string, cards: IdeaCard[]): string {
  const parts = cards.map((c) => {
    const notes = c.ideas.map((n) => {
      const count = n.images?.length ?? 0
      const pictures = count > 0 && `${count} picture${count === 1 ? '' : 's'}`
      const body = plainText(noteText(n), { links: 'full' })
      const tail = [n.urgency !== 'Medium' && n.urgency, n.due && `due ${n.due}`, body && pictures].filter(Boolean).join(', ')
      return `[${n.completed ? 'x' : ' '}] ${(body || pictures || 'Empty note').replace(/\n/g, '\n    ')}${tail ? ` (${tail})` : ''}`
    })
    return [c.title, '-'.repeat(Math.min(c.title.length, 60)), ...(notes.length ? notes : ['(no notes)'])].join('\n')
  })
  return `${[tabLabel(tab).toUpperCase(), ...parts].join('\n\n')}\n`
}

export const tabAsRows = (tab: string, cards: IdeaCard[]) => [
  ['Tab', 'Card', 'Note', 'Priority', 'Done', 'Due', 'Pictures'],
  ...cards.flatMap((c) =>
    c.ideas.map((n) => [
      tabLabel(tab), c.title, plainText(noteText(n), { links: 'full' }), n.urgency ?? 'Medium', n.completed ? 'Yes' : 'No', n.due ?? '', n.images?.length ?? 0,
    ]),
  ),
]

/** For the backup file. Pictures are files, so they're left out, like receipts. */
export async function ideasForBackup(): Promise<IdeaBank> {
  const { tabs, cards } = await listIdeaBank()
  return { tabs, cards: cards.map((c) => ({ ...c, ideas: c.ideas.map((n) => ({ ...n, images: [] })) })) }
}

/** Adds the backup's tabs and cards that aren't here. Cards keep their id, which is how they're recognised. */
export async function importIdeas(bank: IdeaBank, tick: () => void): Promise<{ added: number; skipped: string[] }> {
  const here = await listIdeaBank()
  const skipped: string[] = []
  const missing = bank.tabs.filter((t) => !here.tabs.some((x) => x.type === t.type)).map(({ type, position }) => ({ type, position, count: 0 }))
  if (missing.length) check((await supabase.from('tabcard').insert(missing)).error)
  const ids = new Set(here.cards.map((c) => c.id))
  let added = 0
  for (const { id, title, icon, type, order, ideas } of bank.cards) {
    tick()
    if (ids.has(id)) {
      skipped.push(`Idea card “${title}”: already here.`)
      continue
    }
    const { error } = await supabase.from('ideas').insert({ id, title, icon, type, order, ideas })
    if (error) skipped.push(`Idea card “${title}”: ${error.message}`)
    else added++
  }
  return { added, skipped }
}
