// The pictures of the Nauryz look (photos/nz): the yurt and its things, rendered. Here before a guest sees them, and only in its days.
import type { Pose } from './stand'

const NZ = import.meta.glob<string>('./photos/nz/*.webp', { eager: true, query: '?url', import: 'default' })
export type NzPic = `yurt-${Pose}` | 'corner-l' | 'corner-r' | 'edge' | 'hem' | 'horn' | 'chest-back' | 'chest-front' | 'chest-lid' | 'kese' | 'bag'
export const nz = (name: NzPic) => NZ[`./photos/nz/${name}.webp`]
export const nzAll = () => Object.values(NZ)
