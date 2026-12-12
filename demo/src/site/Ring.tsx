import { useEffect, useRef, type CSSProperties } from 'react'

const tau = 2 * Math.PI
const { sin, cos } = Math

// Light gathers where the projected threads of a band cross. Paint at the
// current display resolution, once per size. Motion uses the cached layers.
function draw(canvas: HTMLCanvasElement) {
  const width = Math.round(canvas.clientWidth * Math.min(2, window.devicePixelRatio || 1))
  if (!width || (width === canvas.width && width === canvas.height)) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  canvas.width = canvas.height = width
  ctx.scale(width / 680, width / 680)
  ctx.translate(340, 340)
  ctx.globalCompositeOperation = 'lighter'
  let seed = 44
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  function glow(x: number, y: number, r: number, colour: string) {
    const light = ctx!.createRadialGradient(x, y, 0, x, y, r)
    light.addColorStop(0, colour)
    light.addColorStop(1, 'transparent')
    ctx!.fillStyle = light
    ctx!.fillRect(x-r,y-r,2*r,2*r)
  }
  glow(-146,-148,196,'#5b24fd47')
  glow(158,-99,170,'#3c6dff47')
  glow(125,168,192,'#7b2afb52')
  glow(-182,137,145,'#564eff3b')
  for (let i = 0; i < 2900; i++) {
    const t = random() * tau
    const r = 143 + 205 * random()
    const s = .35 + 1.6 * random() ** 4
    ctx.fillStyle = 'rgba(205,197,255,' + ((350-r)/210 * random() * .86) + ')'
    ctx.fillRect(r*cos(t), r*sin(t), s, s)
  }
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = i === 0 ? '#c1aeff51' : '#b297fb31'
    ctx.lineWidth = .7
    ctx.beginPath()
    ctx.ellipse(0,0,i ? 318 : 265,i ? 222 : 265,i === 1 ? -.42 : .91,0,tau)
    ctx.stroke()
  }
  for (let i = 0; i < 180; i++) {
    const t = tau * i / 180, r = i % 5 ? 275 : 280
    ctx.strokeStyle = i % 5 ? '#c4baff33' : '#c4baff77'
    ctx.beginPath()
    ctx.moveTo(272*cos(t), 272*sin(t))
    ctx.lineTo(r*cos(t), r*sin(t))
    ctx.stroke()
  }
  const palettes = [
    ['#f4b8ff','#cf86ff','#8142ff','#4d39ff','#80bcff','#5b4bff'],
    ['#555eff','#5c30f8','#9955ff','#ccacff','#753cff','#b6acff'],
    ['#8ebbff','#948aff','#582aff','#7973ff','#50dbff','#77f1ea'],
  ]
  for (const [band, palette] of palettes.entries()) {
    const ink = ctx.createLinearGradient(-209, 116, 200, -130)
    palette.forEach((c,i) => ink.addColorStop(i/(palette.length-1), c))
    ctx.strokeStyle = ink
    for (let thread = 0; thread <= 92; thread++) {
      const v = thread / 46 - 1
      const offset = random() * 3 - 1.5
      const bright = thread % 12 === 0
      ctx.lineWidth = bright ? .98 : .48
      ctx.globalAlpha = bright ? .73 : .14 + random() * .29
      ctx.beginPath()
      for (let i = 0; i <= 440; i++) {
        const t = tau * i / 440
        const twist = 3*t + .63*sin(2*t) + .6*band + (1.3 + band*.14)*v
        const r = 206 + 10*cos(2*t+.2) + 11*sin(t*3+1.2)
          + (33 + 10*sin(4*t+1))*sin(twist) + v*12 + 7*cos(5*t+band) + offset
        const x = r*cos(t), y = r*sin(t)
        ctx.lineTo(x,y)
        if (random() < .012) {
          ctx.fillStyle = '#e4eaff'
          ctx.fillRect(x+48*(random()-.5),y+48*(random()-.5),1.4,1.4)
        }
      }
      ctx.closePath()
      ctx.stroke()
    }
  }
  ctx.globalAlpha = 1
  for (const [x,y] of [[-217, 84], [123,-199], [239,108], [-91,-241], [20,188]]) {
    glow(x,y,26,'#785affcb')
    glow(x,y,8,'#daddff')
    ctx.fillStyle = '#f8edff'
    ctx.beginPath()
    ctx.moveTo(x-13, y)
    for (const [dx,dy] of [[0,-13],[13,0],[0,13],[-13,0]]) ctx.quadraticCurveTo(x,y,x+dx,y+dy)
    ctx.fill()
  }
}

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

export function Ring() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const element = ref.current!
    const observer = new ResizeObserver(() => draw(element))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return <div className="nv-art" aria-hidden="true">
    <canvas ref={ref}/>
    {inks.map((ink, i) => {
      const t = tau * (i + .4) / inks.length
      return <span key={ink} className="nv-orbit" style={{left: (50 + 39*cos(t)) + '%', top: (50+39*sin(t)) + '%'}}>
        <Emblem index={i}/>
      </span>
    })}
  </div>
}
