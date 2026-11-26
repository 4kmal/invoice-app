import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173 },
  // The PDF engine (@react-pdf/renderer) is a ~1.2 MB chunk loaded only when downloading a PDF.
  build: { chunkSizeWarningLimit: 1400 },
})
