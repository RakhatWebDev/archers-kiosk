import { useLayoutEffect, useRef } from 'react'
import { odometer, type Odometer } from './fx/odometer'

/** A rolling number. React owns only an empty span (the odometer fills it); a screen reader reads the sr-only text.
 *  `roll` false swaps the digits at once. */
export function Odo({ value, suffix = '', roll = true, text, className = '' }: { value: number; suffix?: string; roll?: boolean; text?: string; className?: string }) {
  const el = useRef<HTMLSpanElement>(null)
  const odo = useRef<Odometer | null>(null)
  useLayoutEffect(() => {
    const o = odometer(el.current!, { value, suffix })
    odo.current = o
    return () => {
      o.dispose()
      odo.current = null
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- built once per suffix; value changes go through set()
  }, [suffix])
  useLayoutEffect(() => {
    odo.current?.set(value, { instant: !roll })
  }, [value, roll])
  return (
    <span className={className}>
      <span ref={el} aria-hidden="true" />
      <span className="sr-only">{text ?? `${value}${suffix}`}</span>
    </span>
  )
}
