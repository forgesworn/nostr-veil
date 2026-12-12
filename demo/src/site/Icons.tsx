import type { Topic } from './catalogue.js'
import { portable } from './links.js'

const paths = {
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  down: 'M12 4v16m-7-7 7 7 7-7',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  external: 'M6 18 18 6M6 6h12v12',
  search: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0ZM16 16l5 5',
  close: 'M5 5l14 14M5 19 19 5',
  play: 'M7 4.8v14.4L19 12Z',
  pause: 'M8 5v14M16 5v14',
  check: 'm4 12 5 5L20 6',
  menu: 'M3 7h18M3 17h18',
  more: 'M5 12h14M12 5v14',
  Publishing: 'M6 4h15v14a3 3 0 0 1-3 3H5a2.5 2.5 0 0 1-2-2.5V8h3m0-4v14.5A2.5 2.5 0 0 1 4 21M10 8h7M10 12h7M10 16h4',
  Governance: 'M5 11H4l-2 4v6h20v-6l-2-4h-1M3 15h18M6 2h12v13H6ZM9 8l2 2 4-4',
  Identity: 'M15 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM3 21a8 8 0 0 1 12-7M15 18l2 2 5-6',
  Technology: 'M12 12v.01M8.5 8.5a5 5 0 0 0 0 7m7-7a5 5 0 0 1 0 7M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14M12 11.5a.5.5 0 1 0 0 1 .5.5 0 1 0 0-1',
  Reviews: 'm12 2 3 6.2 6.8 1-5 4.8 1.3 7-6.1-3.4L5.9 21l1.3-7-5-4.8L9 8.2Z',
  Alerts: 'm12 2 8 3v6c0 5-3 8-8 11-5-3-8-6-8-11V5Zm0 6v4m0 4v.01',
  Research: 'M4 19h17M6 15v-4m6 4V5m6 10V8',
}

export function Icon({ name, size = 20 }: { name: keyof typeof paths, size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill={name === 'play' ? 'currentColor' : 'none'}
    stroke="currentColor" strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>
}

export const colours: Record<Topic, string> = {
  Publishing: '#b59aff', Governance: '#68dbc7', Identity: '#93b9ff', Technology: '#70d5ef',
  Reviews: '#f4be77', Alerts: '#fa968b', Research: '#f0a4dd',
}

export function Brand() {
  return <a className="nv-brand" href={portable ? '?' : './'} aria-label="nostr-veil home">
    <svg width="36" height="36" viewBox="-20 -20 40 40" aria-hidden="true">
      {Array.from({ length: 10 }, (_, i) => <ellipse key={i} rx="11" ry="18.5" fill="none"
        transform={`rotate(${i * 18})`} stroke="#b8a0ff" strokeWidth="1.25" />)}
    </svg>nostr-veil
  </a>
}

export function Laurel() {
  return <svg width="19" height="28" viewBox="0 0 19 28" fill="currentColor" aria-hidden="true">
    <path d="M16 26Q1 20 7 6" fill="none" stroke="currentColor"/>
    <path d="M7 7Q7 2 13 1Q12 6 7 7M6 12Q1 10 3 4Q7 7 6 12M6 17Q1 16 0 10Q5 11 6 17M9 21Q3 22 1 17Q6 17 9 21M14 25Q9 28 5 23Q10 22 14 25M6 12Q6 7 11 6Q10 11 6 12M7 17Q6 12 11 11Q11 15 7 17M10 21Q7 17 12 15Q13 19 10 21M15 25Q11 23 13 19Q17 21 15 25"/>
  </svg>
}
