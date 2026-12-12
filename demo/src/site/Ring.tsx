import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Icon } from './Icons.js'
import { animateRing } from './ring-motion.js'

const tau = 2 * Math.PI
const { sin, cos } = Math

// The same six emblems label the ordered roster in the inspector. They
// never change to identify a signer or encode a vote.
const inks = ['#e3bcff','#90e7ed','#bda7ff','#98bcff','#efa6d6','#aca1ff']
export function Emblem({ index }: { index: number }) {
  return <span className="nv-emblem" aria-hidden="true" style={{ '--ink': inks[index] } as CSSProperties}>
    <svg width="100%" height="100%" viewBox="-16 -16 32 32" fill="currentColor">
      {index === 0 && <path d="M0 -15Q2 -2 15 0Q2 2 0 15Q-2 2 -15 0Q-2 -2 0 -15"/>}
      {index === 1 && [-6,0,6].map(y => <path key={y} transform={'translate(0 '+y+')'} d="M-13 0Q-6 -6 0 0T13 0" stroke="currentColor" strokeWidth="3.5" fill="none"/>)}
      {index === 2 && Array.from({length:12}, (_,i) => <rect key={i} x="-1.45" y="-14" width="2.9" height="10" rx="1" transform={'rotate('+i*30+')'}/>)}
      {index === 3 && <path d="M-14 -11Q-3 0 -14 11Q0 3 14 11Q3 0 14 -11Q0 -3 -14 -11Z" transform="rotate(45)"/>}
      {index === 4 && [0,72,144,216,288].map(a => <ellipse key={a} cy="-7" rx="4" ry="7" transform={'rotate('+a+')'}/>)}
      {index === 5 && <path d="M0 -15L12 5 0 14 -12 5ZM-7 3 0 8 7 3 0 -7Z" fillRule="evenodd"/>}
    </svg>
  </span>
}

export function Ring({ verified }: { verified:boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const player = useRef<ReturnType<typeof animateRing>>(undefined)
  const [paused, setPaused] = useState(false)
  useEffect(() => {
    const scene = animateRing(ref.current!)
    player.current = scene
    return () => scene?.destroy()
  }, [])
  useEffect(() => { if (verified) player.current?.verify() }, [verified])
  const label = paused ? 'Play animation' : 'Pause animation'
  return <>
    <div className="nv-art" ref={ref} aria-hidden="true">
      <canvas/><canvas/>
      {inks.map((ink, i) => {
        const t = tau * (i + .4) / inks.length
        return <span key={ink} className="nv-orbit" style={{left: (50 + 39*cos(t)) + '%', top: (50+39*sin(t)) + '%'}}>
          <Emblem index={i}/>
        </span>
      })}
    </div>
    <button className="nv-motion" aria-label={label} title={label} data-paused={paused} onClick={() => {
      player.current?.pause(!paused)
      setPaused(!paused)
    }}>
      <Icon name={paused ? 'play' : 'pause'} size={16}/>
    </button>
  </>
}
