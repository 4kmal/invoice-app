// telegram-webhook — links a user's Telegram chat to their Invoice App account.
// Deploy with JWT verification OFF (Telegram can't send a Supabase JWT); requests from
// Telegram are authenticated with a secret header derived from the bot token instead.
//
// GET  → { configured, username } for the app's Settings page, and makes sure Telegram's
//        webhook points here (idempotent).
// POST → Telegram updates: "/start <code>" links the chat, "/stop" unlinks it.
import { createClient } from 'npm:@supabase/supabase-js@2'

const TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? ''
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

async function api(method: string, body?: unknown) {
  const res = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  })
  return res.json()
}

/** Webhook secret = first 48 hex chars of sha256(bot token): no extra secret to manage. */
async function webhookSecret(): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`invoice-app:${TOKEN}`))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 48)
}

const reply = (chatId: number, text: string) => api('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML' })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })

  if (req.method === 'GET') {
    if (!TOKEN) return json({ configured: false })
    const me = await api('getMe')
    if (!me.ok) return json({ configured: false, error: me.description })
    const hookUrl = `${Deno.env.get('SUPABASE_URL')}/functions/v1/telegram-webhook`
    const info = await api('getWebhookInfo')
    if (info.result?.url !== hookUrl) {
      await api('setWebhook', { url: hookUrl, secret_token: await webhookSecret(), allowed_updates: ['message'] })
    }
    return json({ configured: true, username: me.result.username })
  }

  if (req.method !== 'POST' || !TOKEN) return new Response('not configured', { status: 503 })
  if (req.headers.get('x-telegram-bot-api-secret-token') !== (await webhookSecret())) {
    return new Response('forbidden', { status: 403 })
  }

  const update = await req.json().catch(() => null)
  const msg = update?.message
  if (!msg?.text || !msg.chat?.id) return new Response('ok')
  const chatId: number = msg.chat.id
  const [command, arg] = String(msg.text).trim().split(/\s+/, 2)

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })

  if (command === '/start' && arg) {
    const { data: row } = await db
      .from('notification_settings')
      .select('user_id, telegram_link_expires')
      .eq('telegram_link_code', arg)
      .maybeSingle()
    if (!row || !row.telegram_link_expires || new Date(row.telegram_link_expires) < new Date()) {
      await reply(chatId, 'That link has expired. Open <b>Settings → Notifications</b> in Invoice App and tap “Connect Telegram” again.')
    } else {
      await db
        .from('notification_settings')
        .update({ telegram_chat_id: chatId, telegram_link_code: null, telegram_link_expires: null })
        .eq('user_id', row.user_id)
      await reply(chatId, '✅ Connected! You’ll get invoice alerts here. Send /stop any time to turn them off.')
    }
  } else if (command === '/stop') {
    await db.from('notification_settings').update({ telegram_chat_id: null }).eq('telegram_chat_id', chatId)
    await reply(chatId, 'Alerts turned off. Reconnect from Settings → Notifications in Invoice App.')
  } else {
    await reply(chatId, 'Hi! Connect this chat from <b>Settings → Notifications</b> in Invoice App to get invoice alerts.')
  }
  return new Response('ok')
})
