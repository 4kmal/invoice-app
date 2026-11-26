import { createElement } from 'react'
import type { BusinessProfile, DocData, DocMode } from './types'

export function docFileName(data: Pick<DocData, 'number' | 'client_name'>, mode: DocMode): string {
  const kind = mode === 'receipt' ? 'Receipt' : 'Invoice'
  const client = (data.client_name ?? '').replace(/[^\p{L}\p{N} _-]+/gu, '').trim()
  return [kind, data.number, client].filter(Boolean).join(' - ')
}

/** Builds a vector PDF in the browser. The PDF engine is loaded on first use. */
export async function renderPdfBlob(data: DocData, profile: BusinessProfile, mode: DocMode): Promise<Blob> {
  const [{ pdf }, { InvoicePdfDocument }] = await Promise.all([
    import('@react-pdf/renderer'),
    import('../components/InvoicePdf'),
  ])
  // pdf() is typed to take a <Document> element; InvoicePdfDocument renders one.
  const element = createElement(InvoicePdfDocument, { data, profile, mode }) as unknown as Parameters<typeof pdf>[0]
  return pdf(element).toBlob()
}

/** Builds the PDF and triggers a download. */
export async function downloadPdf(data: DocData, profile: BusinessProfile, mode: DocMode): Promise<void> {
  const blob = await renderPdfBlob(data, profile, mode)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${docFileName(data, mode)}.pdf`
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
