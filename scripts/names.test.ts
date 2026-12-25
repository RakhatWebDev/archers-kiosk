import { execFileSync } from 'node:child_process'
import { expect, it } from 'vitest'

// The shop's build is made on Windows, where Shift.tsx and shift.ts are one name to an import without an extension: it
// takes the wrong file and the build fails there, while CI (Linux) passes.
it('no two modules of a folder differ only by the case of their names', () => {
  const modules = execFileSync('git', ['ls-files', '*.ts', '*.tsx', '*.js', '*.mjs'], { encoding: 'utf8' }).split('\n').filter(Boolean)
  const seen = new Map<string, string>(), clash: string[] = []
  for (const file of modules) {
    const name = file.replace(/\.\w+$/, ''), before = seen.get(name.toLowerCase())
    if (before && before !== name) clash.push(`${before} и ${name}`)
    seen.set(name.toLowerCase(), name)
  }
  expect(modules.length).toBeGreaterThan(100)
  expect(clash).toEqual([])
})
