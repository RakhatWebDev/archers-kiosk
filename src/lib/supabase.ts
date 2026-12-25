import { createClient } from '@supabase/supabase-js'

// a demo preview (vite.config.ts) runs on the in-memory fake and starts without the keys too
const url = import.meta.env.VITE_SUPABASE_URL || (__DEMO__ ? 'http://127.0.0.1:9' : '')
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || (__DEMO__ ? 'demo' : '')
if (!url || !anonKey) {
  throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY (see .env.example)')
}

export const supabase = createClient(url, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true },
})
