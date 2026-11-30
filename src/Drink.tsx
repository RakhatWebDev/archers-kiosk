import { useId } from 'react'
import type { Art } from './data'

// shortcut: vector stand-ins for drink photos; swap for real photos after a shoot (theme C needs them most).
const CER = '#F7F1E6'
const CER_SH = '#E2D5C1'
const LINE = 'rgba(43,27,30,.22)'
const glassLine = { stroke: 'var(--glass-line)' }
const glassFill = { fill: 'var(--glass-fill)' }

export function Drink({ art, className = '' }: { art: Art; className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  return (
    <svg viewBox="0 0 160 200" className={className} aria-hidden="true">
      <ellipse cx="80" cy="188" rx="56" ry="6" fill="rgba(0,0,0,.18)" />
      {art.v === 'cup' && <Cup art={art} />}
      {art.v === 'espresso' && <Espresso />}
      {art.v === 'mug' && <Mug art={art} id={id} />}
      {(art.v === 'glass' || art.v === 'tall') && <Glass art={art} id={id} />}
    </svg>
  )
}

function Steam() {
  return (
    <g className="steam" fill="none" strokeWidth="3" strokeLinecap="round" style={{ stroke: 'var(--color-muted)' }}>
      <path d="M66 88 C58 76 74 68 66 54" />
      <path d="M84 84 C76 70 92 62 84 46" />
      <path d="M101 88 C95 78 107 70 101 60" />
    </g>
  )
}

function Cup({ art }: { art: Art }) {
  return (
    <g>
      <Steam />
      <ellipse cx="80" cy="172" rx="66" ry="13" fill={CER} stroke={LINE} />
      <ellipse cx="80" cy="170" rx="44" ry="8" fill={CER_SH} />
      <path d="M122 114 C150 112 150 148 116 151" fill="none" stroke={CER_SH} strokeWidth="11" strokeLinecap="round" />
      <path d="M122 114 C150 112 150 148 116 151" fill="none" stroke={CER} strokeWidth="6" strokeLinecap="round" />
      <path d="M32 104 C32 146 50 168 80 168 C110 168 128 146 128 104 Z" fill={CER} stroke={LINE} />
      <path d="M102 110 C106 140 98 160 82 166 C106 164 123 146 125 110 Z" fill={CER_SH} opacity=".75" />
      <ellipse cx="80" cy="104" rx="48" ry="13" fill={CER_SH} stroke={LINE} />
      <ellipse cx="80" cy="105.5" rx="42" ry="10" fill={art.foam} />
      {art.art && (
        <path d="M80 113 C68 109 63 101 70 99 C74 98 78 100 80 103 C82 100 86 98 90 99 C97 101 92 109 80 113 Z" fill="#F8EEDF" opacity=".95" />
      )}
    </g>
  )
}

function Espresso() {
  return (
    <g>
      <Steam />
      <ellipse cx="80" cy="172" rx="50" ry="10" fill={CER} stroke={LINE} />
      <ellipse cx="80" cy="170" rx="32" ry="6" fill={CER_SH} />
      <path d="M106 134 C126 132 126 156 104 158" fill="none" stroke={CER_SH} strokeWidth="8" strokeLinecap="round" />
      <path d="M50 128 C50 156 62 168 80 168 C98 168 110 156 110 128 Z" fill={CER} stroke={LINE} />
      <path d="M94 132 C96 152 92 162 82 166 C98 164 107 152 108 132 Z" fill={CER_SH} opacity=".75" />
      <ellipse cx="80" cy="128" rx="30" ry="8" fill={CER_SH} stroke={LINE} />
      <ellipse cx="80" cy="129" rx="26" ry="6" fill="#9C5F2E" />
      <ellipse cx="78" cy="128" rx="13" ry="2.6" fill="#C98C4F" opacity=".7" />
    </g>
  )
}

function Garnish({ g, x, y }: { g: NonNullable<Art['g']>; x: number; y: number }) {
  if (g === 'lemon' || g === 'orange') {
    const [fill, rind] = g === 'lemon' ? ['#F6DC5C', '#E9B824'] : ['#F7A53B', '#E0801C']
    return (
      <g transform={`translate(${x} ${y})`}>
        <circle r="16" fill={fill} stroke={rind} strokeWidth="3.5" />
        {[0, 60, 120].map((a) => (
          <line key={a} x1="-12" x2="12" transform={`rotate(${a})`} stroke="#FFF6D6" strokeWidth="1.6" />
        ))}
      </g>
    )
  }
  if (g === 'kiwi')
    return (
      <g transform={`translate(${x} ${y})`}>
        <circle r="15" fill="#8DBF3F" stroke="#6E5A2E" strokeWidth="2.5" />
        <circle r="5.5" fill="#EEF3CF" />
        {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
          <circle key={a} cx="9" r="1.3" fill="#2B1B1E" transform={`rotate(${a})`} />
        ))}
      </g>
    )
  if (g === 'pineapple')
    return (
      <g transform={`translate(${x} ${y})`}>
        <path d="M-14 8 L0 -14 L14 8 Z" fill="#F6C85F" stroke="#D99A1E" strokeWidth="2" />
        <path d="M-2 -14 C-8 -24 -4 -28 0 -22 C4 -28 8 -24 2 -14 Z" fill="#5E9E3A" />
      </g>
    )
  if (g === 'cherry')
    return (
      <g transform={`translate(${x} ${y})`}>
        <path d="M0 0 C2 -12 8 -18 14 -20" fill="none" stroke="#5E7A2E" strokeWidth="2" />
        <circle r="8.5" fill="#8E1B2E" />
        <circle cx="-2.5" cy="-2.5" r="2" fill="#fff" opacity=".6" />
      </g>
    )
  return (
    <g transform={`translate(${x} ${y})`}>
      {[[-7, 3], [6, 5], [0, -6]].map(([cx, cy], i) => (
        <g key={i}>
          <circle cx={cx} cy={cy} r="6.5" fill="#B3123A" />
          <circle cx={cx - 2} cy={cy - 2} r="1.6" fill="#fff" opacity=".55" />
        </g>
      ))}
    </g>
  )
}

/** Vertical gradient for liquid layers, colours given bottom to top, soft blend between them. */
function Layers({ id, colors }: { id: string; colors: string[] }) {
  const top = [...colors].reverse()
  const n = top.length
  return (
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      {top.flatMap((c, k) => [
        <stop key={`${k}a`} offset={Math.min(1, k / n + (k ? 0.07 : 0))} stopColor={c} />,
        <stop key={`${k}b`} offset={Math.max(0, (k + 1) / n - (k < n - 1 ? 0.07 : 0))} stopColor={c} />,
      ])}
    </linearGradient>
  )
}

function Mug({ art, id }: { art: Art; id: string }) {
  const inner = 'M44 98 L48 162 Q49 170 58 170 L102 170 Q111 170 112 162 L116 98 Z'
  return (
    <g>
      <defs>
        <clipPath id={`m${id}`}>
          <path d={inner} />
        </clipPath>
        <Layers id={`l${id}`} colors={art.c ?? ['#B07A4E']} />
      </defs>
      <Steam />
      <path d="M118 96 C146 96 146 148 113 148" fill="none" strokeWidth="8" strokeLinecap="round" style={glassLine} />
      <g clipPath={`url(#m${id})`}>
        <rect x="40" y="96" width="80" height="80" fill={`url(#l${id})`} opacity=".93" />
        {art.g && <Garnish g={art.g} x={64} y={132} />}
        <ellipse cx="80" cy="98" rx="38" ry="5" fill="#fff" opacity=".25" />
      </g>
      <path d="M40 70 L46 164 Q47 176 60 176 L100 176 Q113 176 114 164 L120 70 Z" strokeWidth="2" style={{ ...glassLine, ...glassFill }} />
      <ellipse cx="80" cy="70" rx="40" ry="6" fill="none" strokeWidth="2" style={glassLine} />
      <path d="M51 82 L55 158" stroke="#fff" strokeOpacity=".55" strokeWidth="4" strokeLinecap="round" />
    </g>
  )
}

function Glass({ art, id }: { art: Art; id: string }) {
  const tall = art.v === 'tall'
  const inner = 'M41.5 60 L50.5 170 Q51.5 178 60 178 L100 178 Q108.5 178 109.5 170 L118.5 60 Z'
  return (
    <g>
      <defs>
        <clipPath id={`g${id}`}>
          <path d={inner} />
        </clipPath>
        <Layers id={`l${id}`} colors={art.c ?? ['#C8283C']} />
      </defs>
      <g clipPath={`url(#g${id})`}>
        <rect x="36" y={tall ? 56 : 66} width="90" height="130" fill={`url(#l${id})`} />
        {art.ice &&
          [
            [56, 64, -12],
            [82, 70, 10],
            [64, 92, 22],
          ].map(([x, y, r], i) => (
            <rect key={i} x={x} y={y} width="23" height="21" rx="5" fill="#fff" fillOpacity=".32" stroke="#fff" strokeOpacity=".7" transform={`rotate(${r} ${x + 11} ${y + 10})`} />
          ))}
      </g>
      <path d={tall ? 'M100 6 L88 150' : 'M98 22 L86 150'} strokeWidth="7" strokeLinecap="round" style={{ stroke: 'var(--color-primary)' }} />
      <path d="M38 44 L48 172 Q49 184 60 184 L100 184 Q111 184 112 172 L122 44 Z" strokeWidth="2" style={{ ...glassLine, ...glassFill }} />
      <ellipse cx="80" cy="44" rx="42" ry="6" fill="none" strokeWidth="2" style={glassLine} />
      <path d="M49 58 L56 166" stroke="#fff" strokeOpacity=".55" strokeWidth="4" strokeLinecap="round" />
      {art.top && (
        <path d="M36 50 C29 30 50 22 61 30 C65 13 95 13 99 30 C110 22 131 30 124 50 Z" fill="#FFF8EE" stroke={LINE} />
      )}
      {art.g && <Garnish g={art.g} x={art.top ? 82 : 116} y={art.top ? 22 : 46} />}
    </g>
  )
}

/** Brand mark stand-in: arrow into a target. Replace with the vector logo when the owner sends it. */
export function Mark({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 72 48" className={className} aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth="2.4">
        <circle cx="50" cy="24" r="20" />
        <circle cx="50" cy="24" r="13" />
        <path d="M3 24 H44" />
        {/* fletching chevrons point toward the tip, so the arrow reads as flying into the target */}
        <path d="M2 18 l6 6 l-6 6 M9 18 l6 6 l-6 6" strokeWidth="2" />
      </g>
      <circle cx="50" cy="24" r="6" fill="currentColor" />
      <path d="M47 24 l-8 -4.5 v9 z" fill="currentColor" />
    </svg>
  )
}

/** Receipt mark: an arrow flies in from the lower left and hits the bullseye when the order is placed. */
export function Target({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden="true">
      <g className="target-hit" fill="none" style={{ stroke: 'var(--color-primary)' }}>
        <circle cx="50" cy="50" r="46" strokeWidth="3" />
        <circle cx="50" cy="50" r="31" strokeWidth="2" />
      </g>
      <circle cx="50" cy="50" r="12" className="target-hit" style={{ fill: 'var(--color-primary)' }} />
      <g className="hit-fly" fill="none" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: 'var(--color-primary)' }}>
        <path d="M50 50 L12 88" strokeWidth="3" />
        {/* fletching chevrons point toward the tip */}
        <path d="M18.6 87.1 L20 80 L12.9 81.4 M24.6 81.1 L26 74 L18.9 75.4" strokeWidth="2.5" />
      </g>
    </svg>
  )
}
