// What a build for the shop lacks. Without the address and the key of the database Vite still builds without an error, the
// iPad takes the new build by itself within five minutes, and the kiosk does not start with it.

/** The names in .env.local that are missing or cannot be right. */
export function deployLacks(env: Record<string, string | undefined>): string[] {
  const url = /^https:\/\/[\w.-]+\/?$/.test(env.VITE_SUPABASE_URL ?? ''), key = !!env.VITE_SUPABASE_ANON_KEY?.trim()
  return [...(url ? [] : ['VITE_SUPABASE_URL']), ...(key ? [] : ['VITE_SUPABASE_ANON_KEY'])]
}
