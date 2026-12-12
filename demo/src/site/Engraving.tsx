import type { Topic } from './catalogue.js'

// Small line studies in the same colours as the proof viewer. Reuse a single
// definition for each topic even when all 75 examples are on screen.
export function Engravings() {
  const lines = (draw: (t: number) => string, count = 32) =>
    Array.from({ length: count }, (_,i) => <path key={i} d={draw(i/(count-1))}/>)
  return <svg className="nv-plates" aria-hidden="true" width="0" height="0">
    <defs>
      <g id="nv-Publishing">
        {lines(t => `M${-20+60*t} ${72-80*t} C${20+98*t} ${146-105*t} ${80-42*t} ${-72+76*t} ${180+60*t} ${34+70*t}`)}
      </g>
      <g id="nv-Governance">
        {lines(t => `M${61+35*t} ${36+60*t} l61 -36 58 29 -61 36Z`,21)}
        <path d="M61 36v-68M122 0v-56M119 65v-56" strokeDasharray="2 4" />
      </g>
      <g id="nv-Identity" transform="rotate(45 105 38)">
        {lines(t => `M${103-68*t} 120 v-80 a${68*t+2} ${56*t+3} 0 0 1 ${136*t+4} 0 v${21+t*58}`,21)}
      </g>
      <g id="nv-Technology">
        {lines(t => `M57 110 Q${184-230*t} ${64-96*t} ${230-90*t} ${75-148*t}`)}
      </g>
      <g id="nv-Reviews" transform="translate(116 34)">
        {Array.from({length:21}, (_,i) =>
          <path key={i} transform={`rotate(${i*1.7}) scale(${.12+i*.055})`}
            d="M0 -65 Q2 -12 62 -20 Q14 0 39 53 Q0 21 -39 53 Q-14 0 -62 -20 Q-2 -12 0 -65Z" vectorEffect="non-scaling-stroke"/>)}
      </g>
      <g id="nv-Alerts">
        {Array.from({length:19}, (_,i) => <circle cx="120" cy="26" r={3+i*4} key={i}/>)}
        <path d="M0 26h206M120 -40v155M120 26l-83 68" />
        <circle cx="79" cy="60" r="4" fill="currentColor"/>
      </g>
      <g id="nv-Research">
        {lines(t => `M-4 ${124-73*t} Q44 ${137-180*t} 84 ${42-51*t} T198 ${58-80*t}`)}
      </g>
    </defs>
  </svg>
}

export function Engraving({ topic }: { topic: Topic }) {
  return <svg className="nv-print" viewBox="0 0 160 112" aria-hidden="true" stroke="currentColor" fill="none" strokeWidth=".85">
    <use href={'#nv-' + topic}/>
  </svg>
}
