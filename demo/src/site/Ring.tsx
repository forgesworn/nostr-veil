import { useEffect, useRef } from 'react'

// A twisted band of filaments seen obliquely, with a few stars along its orbits.
// Draw once at display resolution. No render loop or external textures.
function draw(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const scale = Math.min(3, window.devicePixelRatio || 1) * canvas.clientWidth / 640
  if (!scale) return
  canvas.width = Math.round(scale * 640)
  canvas.height = Math.round(scale * 550)
  ctx.scale(scale, scale)
  ctx.translate(320, 275)
  ctx.rotate(-0.38)
  const { sin, cos, PI } = Math
  const tau = PI * 2
  let seed = 129
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647
  function dot(x: number, y: number, r: number, colour: string) {
    ctx!.fillStyle = colour
    ctx!.beginPath()
    ctx!.arc(x, y, r, 0, tau)
    ctx!.fill()
  }
  function glow(x: number, y: number, r: number, colour: string) {
    const gradient = ctx!.createRadialGradient(x, y, 0, x, y, r)
    gradient.addColorStop(0, colour)
    gradient.addColorStop(1, 'rgba(63,22,138,0)')
    ctx!.fillStyle = gradient
    ctx!.fillRect(x - r, y - r, 2 * r, 2 * r)
  }
  ctx.globalCompositeOperation = 'lighter'
  glow(-65, -85, 200, 'rgba(86,41,205,.28)')
  glow(80, 100, 196, 'rgba(79,35,200,.25)')
  for (let i = 0; i < 1600; i++) {
    const a = rand() * tau, d = 130 + rand() * 175
    dot(d * cos(a), d * sin(a) * .87, .2 + rand() ** 4 * .99, `rgba(190,169,255,${.04 + .6 * rand() ** 2})`)
  }
  for (let i = 0; i < 5; i++) {
    const rotation = [.23, -.14, -.64, .72, .05][i]
    const a = [262, 300, 249, 250, 283][i], b = [217, 122, 131, 189, 235][i]
    ctx.save()
    ctx.rotate(rotation)
    ctx.lineWidth = .65
    ctx.strokeStyle = 'rgba(168,145,250,.28)'
    ctx.beginPath()
    ctx.ellipse(0, 0, a, b, 0, 0, tau)
    ctx.stroke()
    for (const t of [[.55, 3.68], [2.92, .2], [4.6], [5.7], [1.86]][i]) {
      const x = a * cos(t), y = b * sin(t)
      glow(x,y,19,'rgba(113,75,245,.6)')
      dot(x,y,3.1,'#dfcfff')
    }
    ctx.restore()
  }
  const ink = ctx.createLinearGradient(-188,-140,151,170)
  for (const [i, c] of ['#7754fa', '#ae8aff', '#d2bdff', '#7353ff', '#a28dfa', '#a0e1ff'].entries()) {
    ink.addColorStop(i / 5, c)
  }
  ctx.strokeStyle = ink
  const steps = 440
  for (let thread = 0; thread < 310; thread++) {
    const u = thread / 309
    const v = u * 2 - 1
    const noise = (rand() - .5) * 2
    ctx.beginPath()
    ctx.globalAlpha = thread % 9 === 0 ? .68 : .12 + rand() * .24
    ctx.lineWidth = thread % 9 === 0 ? .96 : .48
    for (let i = 0; i <= steps; i++) {
      const t = tau * i / steps
      const angle = t * 3 + .36 * sin(2 * t + 1) + 1.75 * v
      const r = 177 + 18 * sin(3 * t - 1) + (54 + 12 * cos(2 * t)) * cos(angle) + 7 * v + noise
      const x = (r + 5 * sin(4 * t + u)) * cos(t)
      const y = .82 * r * sin(t) + 36 * sin(angle) + 12 * sin(2 * t + u) + 6 * v
      ctx.lineTo(x, y)
      if (rand() < .018) {
        const d = rand() ** 2 * 45
        ctx.fillStyle = 'rgba(219,204,255,.8)'
        ctx.fillRect(x + (rand() - .5) * d, y + (rand() - .5) * d, 1.5, 1.5)
      }
    }
    ctx.closePath()
    ctx.stroke()
  }
}

export function Ring() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const element = ref.current!
    const observer = new ResizeObserver(() => draw(element))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return <div className="nv-art" aria-hidden="true"><canvas ref={ref}/></div>
}
