import { useRef, useState } from 'react'
import { Download, FileJson, FileSpreadsheet, Upload } from 'lucide-react'
import {
  downloadBackup, downloadClientsCsv, importBackup, importClients, parseBackup, parseClientsCsv,
  type BackupFile, type ClientCsvRow, type ImportResult,
} from '../lib/backup'
import { errorMessage } from '../lib/supabase'
import { useIdeaBank } from '../lib/useIdeaBank'
import { useLoadedProfile, useProfile } from '../context/ProfileProvider'
import { useToast } from '../context/ToastProvider'
import { Button, Modal } from './ui'

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Settings → Data: full backup / restore and clients CSV. */
export function DataSection() {
  const profile = useLoadedProfile()
  const { setProfile } = useProfile()
  const toast = useToast()
  const hasIdeas = useIdeaBank()
  const backupInput = useRef<HTMLInputElement>(null)
  const csvInput = useRef<HTMLInputElement>(null)
  const [includeLogo, setIncludeLogo] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [pendingBackup, setPendingBackup] = useState<BackupFile | null>(null)
  const [pendingCsv, setPendingCsv] = useState<ClientCsvRow[] | null>(null)
  const [progress, setProgress] = useState<[number, number] | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key)
    try {
      await fn()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  async function readFile(input: HTMLInputElement | null): Promise<string | null> {
    const file = input?.files?.[0]
    if (input) input.value = ''
    if (!file) return null
    if (file.size > 50 * 1024 * 1024) throw new Error('That file is too large (over 50 MB).')
    return file.text()
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-sm font-medium text-zinc-700">Full backup</p>
        <p className="mt-1 text-xs text-zinc-500">
          One JSON file with your business details, clients, invoices with line items and payments, quotes, expenses{hasIdeas && ', ideas'} and
          recurring schedules. Receipt photos and PDFs{hasIdeas && ', and pictures in your ideas,'} are not in it: open each one
          to save it. Restoring adds to this account and never overwrites: anything already here is skipped, and recurring schedules come back paused.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            loading={busy === 'backup'}
            onClick={() =>
              run('backup', async () => {
                const b = await downloadBackup(profile, includeLogo)
                toast.success(`Backup downloaded: ${plural(b.invoices.length, 'invoice')}, ${plural(b.clients.length, 'client')}.`)
              })
            }
          >
            <Download className="size-4" /> Download backup
          </Button>
          <Button variant="secondary" loading={busy === 'read-backup'} onClick={() => backupInput.current?.click()}>
            <Upload className="size-4" /> Restore from backup…
          </Button>
          <label className="flex items-center gap-2 text-sm text-zinc-600">
            <input type="checkbox" checked={includeLogo} onChange={(e) => setIncludeLogo(e.target.checked)}
              className="size-4 rounded border-zinc-300 text-indigo-600" />
            Include logo and payment QR
          </label>
          <input
            ref={backupInput}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={() =>
              run('read-backup', async () => {
                const text = await readFile(backupInput.current)
                if (text !== null) setPendingBackup(parseBackup(text))
              })
            }
          />
        </div>
      </div>

      <div className="border-t border-zinc-100 pt-5">
        <p className="text-sm font-medium text-zinc-700">Clients (CSV)</p>
        <p className="mt-1 text-xs text-zinc-500">
          Columns: Name, Company, Email, Phone, Address, Notes (Name is required; order doesn't matter). Clients with the same
          email (or, without an email, the same name) as one you have are skipped.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            variant="secondary"
            loading={busy === 'csv-out'}
            onClick={() =>
              run('csv-out', async () => {
                const n = await downloadClientsCsv()
                toast.success(`Exported ${plural(n, 'client')}.`)
              })
            }
          >
            <FileSpreadsheet className="size-4" /> Export clients
          </Button>
          <Button variant="secondary" loading={busy === 'read-csv'} onClick={() => csvInput.current?.click()}>
            <Upload className="size-4" /> Import clients…
          </Button>
          <input
            ref={csvInput}
            type="file"
            accept="text/csv,.csv"
            hidden
            onChange={() =>
              run('read-csv', async () => {
                const text = await readFile(csvInput.current)
                if (text === null) return
                const rows = parseClientsCsv(text)
                if (!rows.length) throw new Error('No clients found in that file.')
                setPendingCsv(rows)
              })
            }
          />
        </div>
      </div>

      {/* Confirm a restore */}
      <Modal
        open={!!pendingBackup}
        onClose={() => busy !== 'restore' && setPendingBackup(null)}
        title="Restore from backup?"
        footer={
          <>
            <Button variant="secondary" disabled={busy === 'restore'} onClick={() => setPendingBackup(null)}>Cancel</Button>
            <Button
              loading={busy === 'restore'}
              onClick={() =>
                run('restore', async () => {
                  if (!pendingBackup) return
                  setProgress([0, 1])
                  try {
                    const { result: r, profile: updated } = await importBackup(pendingBackup, profile, (d, t) => setProgress([d, t]))
                    if (updated) setProfile(updated)
                    setPendingBackup(null)
                    setResult(r)
                  } finally {
                    setProgress(null)
                  }
                })
              }
            >
              <FileJson className="size-4" /> Restore
            </Button>
          </>
        }
      >
        {pendingBackup && (
          <div className="space-y-3 text-sm text-zinc-600">
            <p>
              From <strong className="text-zinc-900">{pendingBackup.profile.business_name || 'an unnamed business'}</strong>, made{' '}
              {new Date(pendingBackup.exported_at).toLocaleString()}:
            </p>
            <ul className="list-disc space-y-0.5 pl-5">
              <li>{plural(pendingBackup.clients.length, 'client')}</li>
              <li>{plural(pendingBackup.invoices.length, 'invoice')}</li>
              <li>{plural(pendingBackup.quotes?.length ?? 0, 'quote')}</li>
              <li>{plural(pendingBackup.expenses?.length ?? 0, 'expense')} (without receipt files)</li>
              {pendingBackup.ideas && <li>{plural(pendingBackup.ideas.cards.length, 'idea card')} (without pictures)</li>}
              <li>{plural(pendingBackup.recurring.length, 'recurring schedule')} (added paused)</li>
            </ul>
            <p className="text-xs text-zinc-500">
              Nothing you already have is changed. {profile.business_name ? 'Your business details stay as they are.' : 'Your business details are blank, so they will be filled in from the backup.'}
            </p>
            {progress && (
              <div>
                <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100">
                  <div className="h-full bg-indigo-600 transition-all" style={{ width: `${(progress[0] / Math.max(progress[1], 1)) * 100}%` }} />
                </div>
                <p className="mt-1 text-xs text-zinc-500">
                  {progress[0]} of {progress[1]}…
                </p>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Restore summary */}
      <Modal
        open={!!result}
        onClose={() => setResult(null)}
        title="Restore finished"
        footer={<Button onClick={() => setResult(null)}>Done</Button>}
      >
        {result && (
          <div className="space-y-3 text-sm text-zinc-600">
            <ul className="space-y-0.5">
              <li>{plural(result.invoicesAdded, 'invoice')} added</li>
              <li>
                {plural(result.clientsAdded, 'client')} added
                {result.clientsMatched > 0 && `, ${result.clientsMatched} matched to clients you already had`}
              </li>
              <li>{plural(result.quotesAdded, 'quote')} added</li>
              <li>{plural(result.expensesAdded, 'expense')} added</li>
              {result.ideasAdded > 0 && <li>{plural(result.ideasAdded, 'idea card')} added</li>}
              <li>{plural(result.recurringAdded, 'recurring schedule')} added (paused: turn them on in Recurring)</li>
              {result.profileRestored && <li>Business details filled in</li>}
            </ul>
            {result.skipped.length > 0 && (
              <details className="rounded-lg bg-zinc-50 p-3">
                <summary className="cursor-pointer font-medium text-zinc-700">{plural(result.skipped.length, 'item')} skipped</summary>
                <ul className="mt-2 max-h-48 list-disc space-y-0.5 overflow-y-auto pl-5 text-xs">
                  {result.skipped.map((s, i) => <li key={i}>{s}</li>)}
                </ul>
              </details>
            )}
          </div>
        )}
      </Modal>

      {/* Confirm a clients CSV import */}
      <Modal
        open={!!pendingCsv}
        onClose={() => busy !== 'csv-in' && setPendingCsv(null)}
        title="Import clients?"
        footer={
          <>
            <Button variant="secondary" disabled={busy === 'csv-in'} onClick={() => setPendingCsv(null)}>Cancel</Button>
            <Button
              loading={busy === 'csv-in'}
              onClick={() =>
                run('csv-in', async () => {
                  if (!pendingCsv) return
                  const r = await importClients(pendingCsv)
                  setPendingCsv(null)
                  toast.success(`${plural(r.added, 'client')} added${r.skipped ? `, ${r.skipped} already in your address book` : ''}.`)
                })
              }
            >
              Import
            </Button>
          </>
        }
      >
        {pendingCsv && (
          <div className="space-y-2 text-sm text-zinc-600">
            <p>Found {plural(pendingCsv.length, 'client')}, for example:</p>
            <ul className="list-disc pl-5">
              {pendingCsv.slice(0, 5).map((r, i) => (
                <li key={i}>
                  {r.name}
                  {r.email && <span className="text-zinc-500"> · {r.email}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Modal>
    </div>
  )
}
