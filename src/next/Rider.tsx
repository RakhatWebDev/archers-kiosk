// A rider shooting at full gallop, the way he was pecked into the rocks of Zhetysu: a dark patina, and the lighter stone
// showing where it was struck. The bow, the hands and the legs move; the rest is one silhouette.

export function Rider() {
  return (
    <svg viewBox="0 0 520 300" className="nx-rider" aria-hidden="true">
      <defs>
        {/* the edge of a pecked figure is never clean, and its inside keeps specks of the old surface */}
        <filter id="nx-peck" x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency=".12" numOctaves="2" seed="7" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="5" result="rough" />
          <feTurbulence type="fractalNoise" baseFrequency=".035 .06" numOctaves="5" seed="4" />
          <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -5.5 4.05" result="worn" />
          <feComposite in="rough" in2="worn" operator="in" />
        </filter>
      </defs>
      <g transform="translate(0 -24)" filter="url(#nx-peck)" fill="currentColor" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
        <path strokeWidth="2" d="M96 226C132 204 196 214 262 208C292 204 314 196 330 176C346 154 358 134 384 118L392 98L402 114L446 148C452 156 442 170 430 166L398 154C388 170 380 196 366 222C352 248 320 252 290 246C246 240 200 246 158 252C120 258 82 252 96 226Z" />
        <path fill="none" strokeWidth="9" d="M376 122L354 124M362 140L340 144M350 158L326 160" />
        <path fill="none" strokeWidth="11" d="M98 228C66 208 40 222 10 214M92 238C64 226 44 240 22 238" />
        <g className="nx-legs"><path fill="none" strokeWidth="12" d="M344 238L398 262L440 244M322 244L366 288L410 292" /></g>
        <g className="nx-legs back"><path fill="none" strokeWidth="12" d="M112 244L64 270L24 262M136 248L98 300L52 312" /></g>
        <path fill="none" strokeWidth="26" d="M214 214C210 186 214 158 222 132" />
        <path fill="none" strokeWidth="13" d="M214 210L252 246L232 282L250 288" />
        <circle cx="226" cy="98" r="14" strokeWidth="2" /><path strokeWidth="3" d="M208 92L244 90L236 30Z" />
        <path fill="none" strokeWidth="11" d="M224 134L276 104" />
        <path className="nx-taut" fill="none" strokeWidth="10" d="M222 136L190 148L236 150" />
        <path className="nx-slack" fill="none" strokeWidth="10" d="M222 136L186 150L206 178" />
        <g transform="translate(280 100) rotate(-52)" fill="none">
          <path strokeWidth="8" d="M-20 -82C-10 -70 0 -66 8 -52C20 -30 14 -14 2 0C14 14 20 30 8 52C0 66 -10 70 -20 82" />
          <path className="nx-taut nx-nock" strokeWidth="4" d="M-20 -82L-66 0L-20 82M-66 0H54M40 -8L56 0L40 8" /><path className="nx-slack" strokeWidth="4" d="M-20 -82V82" />
        </g>
      </g>
    </svg>
  )
}
