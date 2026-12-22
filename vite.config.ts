import { existsSync, readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { cloudflare } from '@cloudflare/vite-plugin'

// Wrangler reads the local Hyperdrive connection string from the environment, not .dev.vars:
// copy it over so .dev.vars stays the one place for local secrets.
const HYPERDRIVE_LOCAL = 'CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_DB'
if (!process.env[HYPERDRIVE_LOCAL] && existsSync('.dev.vars')) {
  const line = readFileSync('.dev.vars', 'utf8')
    .split(/\r?\n/)
    .find((l) => l.startsWith(`${HYPERDRIVE_LOCAL}=`))
  const value = line?.slice(HYPERDRIVE_LOCAL.length + 1).trim()
  if (value) process.env[HYPERDRIVE_LOCAL] = value
}

export default defineConfig({
  // cloudflare(): `npm run dev` also runs the Worker (worker/index.ts: Better Auth under /api/*) on the same port.
  plugins: [react(), tailwindcss(), cloudflare()],
  server: { port: 5173 },
  // The PDF engine (@react-pdf/renderer) is a ~1.2 MB chunk loaded only when downloading a PDF.
  build: { chunkSizeWarningLimit: 1400 },
})
