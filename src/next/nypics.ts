// The pictures of the New Year look (photos/ny): rendered in the light of the kiosk's own studio, so they are of one piece
// with the photos of the drinks. In the browser's memory before a guest sees them, and only in the season.
import type { Pose } from './stand'

const NY = import.meta.glob<string>('./photos/ny/*.webp', { eager: true, query: '?url', import: 'default' })
export type NyPic = `studio-${Pose}` | 'tree' | 'bokeh-a' | 'bokeh-b' | 'corner-l' | 'corner-r' | 'mantel' | 'gift-back' | 'gift-front' | 'gift-lid' | 'gift-whole' | 'cap' | 'capwide' | 'mug' | 'bag' | 'drift' | 'lamp' | 'frost'
export const ny = (name: NyPic) => NY[`./photos/ny/${name}.webp`]
export const nyAll = () => Object.values(NY)
