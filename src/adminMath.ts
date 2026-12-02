// Admin decisions, pure: price input checks. Admin.tsx is the glue.

/** Whole tenge 0–100000 (the set_price range) after dropping spaces and ₸; anything else is null. */
export function parsePrice(s: string): number | null {
  const t = s.replace(/[\s₸]/g, '')   // \s covers the no-break spaces tenge() prints
  return /^\d{1,6}$/.test(t) && +t <= 100_000 ? +t : null
}

/** More than 50% up or down: likely a typo (13900 for 1390), so the admin confirms it. Any change from 0 is big. */
export const bigChange = (before: number, after: number): boolean => after > before * 1.5 || after < before * 0.5
