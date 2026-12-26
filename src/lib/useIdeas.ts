import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useToast } from '../context/ToastProvider'
import {
  addCard, changeNotes, deleteCard, hasInlinePictures, listIdeaBank, movePictures, updateCard, type CardPatch, type IdeaBank, type IdeaCard,
  type NotesChange,
} from './ideas'
import { errorMessage } from './supabase'
import { useAsync } from './useAsync'

/**
 * The idea bank, with changes shown at once and saved behind the scenes. A card's changes are saved one after
 * the other; if one fails, the card goes back to what's saved and the promise rejects.
 */
export function useIdeas(userId: string) {
  const toast = useToast()
  const { data, error, loading, reload } = useAsync(listIdeaBank, [])
  const [bank, setBank] = useState<IdeaBank | null>(null)
  const [moving, setMoving] = useState(false)
  /** The newest copy of each card the database gave us. */
  const saved = useRef(new Map<string, IdeaCard>())
  const queues = useRef(new Map<string, { last: Promise<unknown>; waiting: number }>())

  const setCard = useCallback(
    (id: string, next: (c: IdeaCard) => IdeaCard) => setBank((b) => b && { ...b, cards: b.cards.map((c) => (c.id === id ? next(c) : c)) }),
    [],
  )

  const save = useCallback(
    (id: string, show: (c: IdeaCard) => IdeaCard, run: (c: IdeaCard) => Promise<IdeaCard>): Promise<void> => {
      setCard(id, show)
      const queue = queues.current.get(id) ?? { last: Promise.resolve(), waiting: 0 }
      queues.current.set(id, queue)
      queue.waiting++
      const settle = () => {
        // With more changes waiting, what's on screen is already ahead of what's saved.
        if (--queue.waiting === 0) setCard(id, (c) => saved.current.get(id) ?? c)
      }
      const work = queue.last
        .then(() => run(saved.current.get(id)!))
        .then(
          (card) => {
            saved.current.set(id, card)
            settle()
          },
          (err: unknown) => {
            settle()
            throw err
          },
        )
      queue.last = work.catch(() => {})
      return work
    },
    [setCard],
  )

  useEffect(() => {
    if (!data) return
    saved.current = new Map(data.cards.map((c) => [c.id, c]))
    setBank(data)
    const heavy = data.cards.filter((c) => c.ideas.some(hasInlinePictures))
    if (!heavy.length) return
    setMoving(true)
    void Promise.allSettled(heavy.map((c) => save(c.id, (x) => x, async (now) => (await movePictures(userId, now)) ?? now))).then((done) => {
      setMoving(false)
      const failed = done.find((d) => d.status === 'rejected')
      if (failed) toast.error(`Some old pictures couldn’t be moved. They’re still in your notes, and it’s tried again next time. (${errorMessage(failed.reason)})`)
    })
  }, [data, save, userId, toast])

  const actions = useMemo(
    () => ({
      changeNotes: (id: string, change: NotesChange) => save(id, (c) => ({ ...c, ideas: change(c.ideas) }), (c) => changeNotes(c, change)),
      updateCard: (id: string, patch: CardPatch) => save(id, (c) => ({ ...c, ...patch }), () => updateCard(id, patch)),
      async addCard(card: Pick<IdeaCard, 'title' | 'icon' | 'type' | 'order'>): Promise<IdeaCard> {
        const added = await addCard(card)
        saved.current.set(added.id, added)
        setBank((b) => b && { ...b, cards: [...b.cards, added] })
        return added
      },
      async deleteCard(card: IdeaCard): Promise<void> {
        await queues.current.get(card.id)?.last
        await deleteCard(card)
        setBank((b) => b && { ...b, cards: b.cards.filter((c) => c.id !== card.id) })
      },
    }),
    [save],
  )

  return { bank, error, loading, reload, moving, ...actions }
}
