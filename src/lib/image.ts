const MAX_BYTES = 190_000 // database caps logo_data and payment_qr at 200 KB

/** Largest size kept, in pixels. A QR code needs the extra height to stay sharp in print. */
const SIZES = { logo: [600, 240], qr: [600, 600] } as const

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not read that image.'))
    img.src = src
  })
}

const MAX_RECEIPT = 2 * 1024 * 1024 // the bucket's limit
const RECEIPT_PIXELS = 2_500_000 // small print stays readable, also on a long till receipt

/** A receipt ready to store: PDFs as they are, photos shrunk to a few hundred KB. */
export async function fileToReceipt(file: File): Promise<Blob> {
  if (file.type === 'application/pdf') {
    if (file.size > MAX_RECEIPT) throw new Error('That PDF is over 2 MB. Try a photo or screenshot of it instead.')
    return file
  }
  if (!file.type.startsWith('image/')) throw new Error('Please choose a photo or a PDF.')
  if (file.size > 30 * 1024 * 1024) throw new Error('That photo is over 30 MB. Please pick a smaller one.')
  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await loadImage(objectUrl)
    const [w, h] = [img.naturalWidth || 1000, img.naturalHeight || 1400]
    const scale = Math.min(1, Math.sqrt(RECEIPT_PIXELS / (w * h)))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(w * scale))
    canvas.height = Math.max(1, Math.round(h * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Your browser could not process the image.')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    for (const quality of [0.8, 0.55]) {
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', quality))
      if (blob && blob.size <= MAX_RECEIPT) return blob
    }
    throw new Error('That photo is too large. Try taking it again from further away.')
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

/** Resize a logo or payment QR in the browser and return a compact PNG (or JPEG) data URL. */
export async function fileToDataUrl(file: File, use: keyof typeof SIZES): Promise<string> {
  const [maxW, maxH] = SIZES[use]
  if (!file.type.startsWith('image/')) throw new Error('Please choose an image (PNG, JPG, WebP or SVG).')
  if (file.size > 10 * 1024 * 1024) throw new Error('That image is over 10 MB. Please pick a smaller file.')

  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await loadImage(objectUrl)
    const srcW = img.naturalWidth || maxW
    const srcH = img.naturalHeight || maxH
    const scale = Math.min(1, maxW / srcW, maxH / srcH)
    const w = Math.max(1, Math.round(srcW * scale))
    const h = Math.max(1, Math.round(srcH * scale))

    const draw = (background?: string) => {
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Your browser could not process the image.')
      if (background) {
        ctx.fillStyle = background
        ctx.fillRect(0, 0, w, h)
      }
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(img, 0, 0, w, h)
      return canvas
    }

    // A see-through QR would vanish on a dark background, so it always gets white paper.
    let data = draw(use === 'qr' ? '#ffffff' : undefined).toDataURL('image/png')
    if (data.length > MAX_BYTES) data = draw('#ffffff').toDataURL('image/jpeg', 0.85)
    if (data.length > MAX_BYTES) data = draw('#ffffff').toDataURL('image/jpeg', 0.6)
    if (data.length > MAX_BYTES) throw new Error('That image is too detailed. Try a simpler or smaller one.')
    return data
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}
