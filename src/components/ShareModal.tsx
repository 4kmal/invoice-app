import { useState } from 'react'
import { Copy, MessageCircle, RotateCcw } from 'lucide-react'
import { errorMessage } from '../lib/supabase'
import { useToast } from '../context/ToastProvider'
import { Button, buttonClass, inputClass, Modal } from './ui'

/** The public link of an invoice or quote: copy it, send it on WhatsApp, preview it, or replace it. */
export function ShareModal({
  open,
  onClose,
  link,
  whatsapp,
  text,
  onReset,
}: {
  open: boolean
  onClose: () => void
  link: string
  /** wa.me link with the message and share link filled in. */
  whatsapp: string
  text: string
  /** Makes a new link; the old one stops working. */
  onReset: () => Promise<void>
}) {
  const toast = useToast()
  const [resetting, setResetting] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      toast.success('Link copied.')
    } catch {
      toast.warning('Copy failed. Select the link and copy it manually.')
    }
  }

  async function reset() {
    setResetting(true)
    try {
      await onReset()
      toast.success('New link created. The old one no longer works.')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setResetting(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Share with your client">
      <p className="text-sm text-zinc-600">{text}</p>
      <div className="mt-4 flex gap-2">
        <input readOnly value={link} onFocus={(e) => e.target.select()} className={inputClass} aria-label="Share link" />
        <Button onClick={copy}>
          <Copy className="size-4" /> Copy
        </Button>
      </div>
      <a href={whatsapp} target="_blank" rel="noreferrer" className={buttonClass('secondary', 'md', 'mt-3 w-full')}>
        <MessageCircle className="size-4" /> Send on WhatsApp
      </a>
      <div className="mt-5 flex items-center justify-between gap-3 border-t border-zinc-100 pt-4">
        <a href={link} target="_blank" rel="noreferrer" className="text-sm font-medium text-indigo-600 hover:text-indigo-500">
          Preview what your client sees
        </a>
        <Button variant="ghost" size="sm" loading={resetting} title="The current link stops working" onClick={reset}>
          <RotateCcw className="size-3.5" /> Reset link
        </Button>
      </div>
    </Modal>
  )
}
