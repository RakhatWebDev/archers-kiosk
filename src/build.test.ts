import { expect, it } from 'vitest'
import { bundleIn } from './build'

it('the build a page names: its main bundle, not another script, nor the dev server\'s module', () => {
  expect(bundleIn('<link rel="modulepreload" href="/assets/vendor-X.js"><script type="module" crossorigin src="/assets/index-CI2hZ75Y.js"></script>')).toBe('index-CI2hZ75Y.js')
  expect(bundleIn('<script src="/analytics.js"></script><script type="module" src="/src/main.tsx"></script>')).toBeUndefined()
  expect(bundleIn('')).toBeUndefined()
})
