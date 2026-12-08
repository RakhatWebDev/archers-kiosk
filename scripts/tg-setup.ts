// One-time Telegram setup: asks for the bot token (hidden), finds the group the bot is in, stores the token in
// Supabase Vault as telegram_bot_token, saves the chat id and sends the test message. Never prints the token.
// Needs SUPABASE_ACCESS_TOKEN (Vault is reachable only through SQL) and ADMIN_* in .env.local.
import { createInterface } from 'node:readline'
import { createClient } from '@supabase/supabase-js'
import { loadEnv } from './env.ts'

loadEnv()
const url = process.env.VITE_SUPABASE_URL ?? ''
const ref = new URL(url).hostname.split('.')[0]

function askHidden(q: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
  process.stdout.write(q)
  // @ts-expect-error -- readline's internal echo; muting it keeps the pasted token off the screen
  rl._writeToOutput = () => {}
  return new Promise((done) => rl.question('', (a) => { rl.close(); process.stdout.write('\n'); done(a.trim()) }))
}

const token = await askHidden('Вставьте токен бота от @BotFather и нажмите Enter (на экране он не появится): ')
// the token goes into an SQL literal below, so only its own alphabet passes
if (!/^\d{5,15}:[\w-]{30,}$/.test(token)) throw new Error('Это не похоже на токен бота (вид 123456789:AA…). Скопируйте его из @BotFather целиком.')

async function tg<T>(method: string, params = ''): Promise<T> {
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}${params}`)
  const body = await r.json() as { ok: boolean; result: T; description?: string }
  if (!body.ok) throw new Error(`Telegram ${method}: ${body.description ?? r.status}`)
  return body.result
}

const me = await tg<{ username: string }>('getMe')
console.log(`Бот: @${me.username}`)

type Chat = { id: number; type: string; title?: string }
type Update = { message?: { chat: Chat; migrate_to_chat_id?: number }; my_chat_member?: { chat: Chat } }
let chat: Chat | undefined
for (let i = 0; i < 8 && !chat; i++) {
  if (i === 1) console.log(`Группа не найдена. Отправьте в группе /start@${me.username} — жду до 3 минут…`)
  const ups = await tg<Update[]>('getUpdates', i === 0 ? '' : '?timeout=25')
  for (const u of ups) {
    const c = u.message?.chat ?? u.my_chat_member?.chat
    if (c && (c.type === 'group' || c.type === 'supergroup')) chat = c
    // a group upgraded to a supergroup gets a new id
    if (u.message?.migrate_to_chat_id && chat) chat = { ...chat, id: u.message.migrate_to_chat_id, type: 'supergroup' }
  }
}
if (!chat) throw new Error('Бот не видит ни одной группы. Проверьте, что он добавлен в группу, и запустите ещё раз.')
console.log(`Группа: «${chat.title ?? ''}», chat id ${chat.id}`)

const sql = `select vault.update_secret(id, '${token}') from vault.secrets where name = 'telegram_bot_token';
select vault.create_secret('${token}', 'telegram_bot_token')
 where not exists (select 1 from vault.secrets where name = 'telegram_bot_token');`
const q = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${process.env.SUPABASE_ACCESS_TOKEN ?? ''}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ query: sql }),
})
// the response may echo the query, so only the status is shown
if (!q.ok) throw new Error(`Не удалось сохранить токен в Vault (HTTP ${q.status}). Проверьте SUPABASE_ACCESS_TOKEN в .env.local.`)
console.log('Токен сохранён в Supabase Vault.')

const sb = createClient(url, process.env.VITE_SUPABASE_ANON_KEY ?? '', { auth: { persistSession: false, autoRefreshToken: false } })
const { error: authError } = await sb.auth.signInWithPassword({ email: process.env.ADMIN_EMAIL ?? '', password: process.env.ADMIN_PASSWORD ?? '' })
if (authError) throw new Error(`Вход администратора: ${authError.message}`)
const { error: chatError } = await sb.rpc('set_telegram_chat', { p_chat: String(chat.id) })
if (chatError) throw new Error(`Сохранение chat id: ${chatError.message}`)
const { data: test, error: testError } = await sb.rpc('tg_test')
if (testError) throw new Error(`Тест: ${testError.message}`)
console.log(`Chat id сохранён. Тест отправлен (${JSON.stringify(test)}) — сообщение придёт в группу через несколько секунд.`)
