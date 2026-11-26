import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { supabaseConfigured } from './lib/supabase'
import './index.css'

function MissingConfig() {
  return (
    <div className="mx-auto max-w-lg px-6 py-20 text-sm text-zinc-700">
      <h1 className="text-xl font-semibold text-zinc-900">Supabase isn't configured</h1>
      <p className="mt-2">
        Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> in a <code>.env</code> file
        (see <code>.env.example</code>), then restart the dev server.
      </p>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>{supabaseConfigured ? <App /> : <MissingConfig />}</StrictMode>,
)
