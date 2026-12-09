import { expect, it } from 'vitest'
import { lags } from './extras'

// m5: a fill fx/extras.ts drew must follow aria-pressed when a pick comes without a tap (Enter, VoiceOver), or its
// inline clip beats the CSS and the label (night on a chosen option, ink on the others) lands on its own colour
it('a drawn fill lags when it disagrees with aria-pressed', () => {
  expect(lags('1', 'false')).toBe(true) // tapped on earlier, unpicked by Enter: must drain
  expect(lags('0', 'true')).toBe(true) // drained by an earlier tap, picked by Enter: must fill
  expect(lags('1', 'true')).toBe(false)
  expect(lags('0', 'false')).toBe(false)
  expect(lags('0', null)).toBe(false) // a stop-listed option has no aria-pressed and no fill
})

it('a fill never drawn is left to the CSS', () => {
  expect(lags(undefined, 'true')).toBe(false)
  expect(lags(undefined, 'false')).toBe(false)
})
