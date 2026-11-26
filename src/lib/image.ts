const MAX_W = 600
const MAX_H = 240
const MAX_BYTES = 190_000 // database caps logo_data at 200 KB

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not read that image.'))
    img.src = src
  })
}

/** Resize a logo in the browser and return a compact PNG (or JPEG) data URL. */
export async function fileToLogoDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Please choose an image (PNG, JPG, WebP or SVG).')
  if (file.size > 10 * 1024 * 1024) throw new Error('That image is over 10 MB. Please pick a smaller file.')

  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await loadImage(objectUrl)
    const srcW = img.naturalWidth || MAX_W
    const srcH = img.naturalHeight || MAX_H
    const scale = Math.min(1, MAX_W / srcW, MAX_H / srcH)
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

    let data = draw().toDataURL('image/png')
    if (data.length > MAX_BYTES) data = draw('#ffffff').toDataURL('image/jpeg', 0.85)
    if (data.length > MAX_BYTES) data = draw('#ffffff').toDataURL('image/jpeg', 0.6)
    if (data.length > MAX_BYTES) throw new Error('That logo is too detailed. Try a simpler or smaller image.')
    return data
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}
