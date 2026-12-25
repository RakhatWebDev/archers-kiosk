/**
 * Append a typed key. Names capitalise the start and each part after a space or «-» («Анна-Мария»), notes only the
 * first letter («Без сахара»). No leading space, «-» or «,», no doubled separator, never past `max`.
 */
export function typeChar(value: string, ch: string, max: number, caps: 'words' | 'sentence'): string {
  if (value.length >= max) return value
  const sep = /[ -]$/.test(value)
  if (/^[ ,-]$/.test(ch) && (value === '' || sep || (ch === ',' && value.endsWith(',')))) return value
  const upper = value === '' || (caps === 'words' && sep)
  return value + (upper ? ch.toUpperCase() : ch.toLowerCase())
}
