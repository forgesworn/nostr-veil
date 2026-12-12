const tau = 2 * Math.PI
const { sin, cos } = Math

// Keep the deep star field and fine registration marks on their own layer.
export function drawSky(ctx: CanvasRenderingContext2D) {
  ctx.globalCompositeOperation = 'lighter'
  let seed = 44
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  const glow = (x: number, y: number, r: number, colour: string) => light(ctx,x,y,r,colour)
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
}

function light(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string) {
  const halo = ctx.createRadialGradient(x, y, 0, x, y, r)
  halo.addColorStop(0, colour)
  halo.addColorStop(1, 'transparent')
  ctx.fillStyle = halo
  ctx.fillRect(x-r, y-r, r*2, r*2)
}

const palettes = [
  ['#f4b8ff','#cf86ff','#8142ff','#4d39ff','#80bcff','#5b4bff'],
  ['#555eff','#5c30f8','#9955ff','#ccacff','#753cff','#b6acff'],
  ['#8ebbff','#948aff','#582aff','#7973ff','#50dbff','#77f1ea'],
]

const samples = 224
const path = Array.from({ length:samples }, (_, i) => {
  const t = tau * i / samples
  return { t, x:cos(t), y:sin(t), width:33 + 10*sin(4*t+1), twist:3*t + .63*sin(2*t),
    radius:206 + 10*cos(2*t+.2) + 11*sin(t*3+1.2) }
})

// Precompute the angular offset across each ribbon. This lets all the
// threads share one moving cross-section at each point along the ring.
const threads = palettes.map((_, band) => Array.from({ length:93 }, (_, i) => {
  const v = i / 46 - 1
  const u = (1.3 + band*.14)*v
  const bright = i % 12 === 0
  return { c:cos(u), s:sin(u), offset:12*v + 1.45*sin(i*3.78 + band*3),
    width:bright ? .98 : .48, alpha:bright ? .73 : .285 + .145*cos(i*22.4+band) }
}))

export interface Motion {
  time: number
  angle: number
  radius: number
  strength: number
  swirl: number
  pluckAngle: number
  pluckAge: number
  verifiedAge: number
}

function threadRadius(p: {r:number, a:number, b:number}, strand: typeof threads[number][number]) {
  const r = p.r + p.a*strand.c + p.b*strand.s + strand.offset
  // Roll off the extremes so a pluck stays clear of the canvas edge and the question.
  if (r > 269) return 269 + 63*Math.tanh((r-269)/63)
  if (r < 146) return 146 + 25*Math.tanh((r-146)/25)
  return r
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  light(ctx,x,y,r*2.5,'#785affaa')
  light(ctx,x,y,r*.75,'#daddff')
  ctx.fillStyle = '#f8edff'
  ctx.beginPath()
  ctx.moveTo(x-r,y)
  ctx.quadraticCurveTo(x,y,x,y-r)
  ctx.quadraticCurveTo(x,y,x+r,y)
  ctx.quadraticCurveTo(x,y,x,y+r)
  ctx.quadraticCurveTo(x,y,x-r,y)
  ctx.fill()
}

export function createWeave(ctx: CanvasRenderingContext2D) {
  const inks = palettes.map(palette => {
    const ink = ctx.createLinearGradient(-209, 116, 200, -130)
    palette.forEach((c,i) => ink.addColorStop(i/(palette.length-1), c))
    return ink
  })
  const sections = path.map(() => ({ x:0, y:0, r:0, a:0, b:0 }))
  const pull = new Float32Array(samples), wave = new Float32Array(samples)
  const motes = Array.from({ length:600 }, (_, i) => ({
    speed:.035 + .02*cos(i*23.7), start:tau*i/600, offset:55*sin(i*32.79), size:1+.65*sin(i*4.1),
  }))

  return function paint({ time, angle, radius, strength, swirl, pluckAge, pluckAngle, verifiedAge }: Motion) {
    ctx.clearRect(-340,-340,680,680)
    ctx.globalCompositeOperation = 'lighter'
    const pulse = Math.max(0, 1 - pluckAge/1.6) ** 2
    const bloom = Math.max(0, 1 - verifiedAge/1.5) ** 2
    const drift = .12*sin(.39*time) + swirl
    const billow = .43*sin(.64*time), flutter = .26*sin(.88*time)
    const tiltX = 9*strength*cos(angle), tiltY = 9*strength*sin(angle)

    for (let i = 0; i < samples; i++) {
      const { t } = path[i]
      pull[i] = strength * Math.exp(10*(cos(t+drift-angle)-1))
      // A pluck launches two damped waves travelling in opposite directions.
      wave[i] = 0
      if (pulse) {
        for (const direction of [-1,1]) {
          const delta = t + drift - pluckAngle - direction * 3.85*pluckAge
          wave[i] += 13*pulse * Math.exp(13*(cos(delta)-1)) * cos(9*delta)
        }
      }
    }
    for (let band = 0; band < 3; band++) {
      const strands = threads[band]
      for (let i = 0; i < samples; i++) {
        const { t, x, y, twist, radius:base, width } = path[i]
        const section = sections[i]
        const phase = twist + .6*band + billow*cos(2*t+.36*time+band*.84) + flutter*sin(3*t-.51*time)
          + pull[i]*(band-1)*.63 + wave[i]*.016 + bloom*.34
        const lift = Math.max(-38, Math.min(46, radius-base))
        const centre = base + 7*cos(5*t+band) + 12*billow*sin(3*t-.48*time) + wave[i]
          + pull[i]*(lift*.87 + 6) + 19*bloom*sin(verifiedAge*7.5)
        const turn = drift + .07*billow*sin(t*3 + time*.61 + band) + .002*wave[i]
        section.x = cos(t+turn)
        section.y = sin(t+turn)
        section.r = centre + (tiltX*x+tiltY*y)*(band-1)*.7
        const span = width * (1 + .13*pull[i] + .42*flutter*sin(time*.82+3*t+band))
        section.a = span*sin(phase)
        section.b = span*cos(phase)
      }
      ctx.strokeStyle = inks[band]
      for (const strand of strands) {
        ctx.lineWidth = strand.width
        ctx.globalAlpha = strand.alpha
        ctx.beginPath()
        for (let i = 0; i < samples; i++) {
          const p = sections[i]
          const r = threadRadius(p,strand)
          ctx.lineTo(p.x*r,p.y*r)
        }
        ctx.closePath()
        ctx.stroke()
      }

      // Glints ride actual strands, interpolating between the samples so
      // that even a very slow orbit stays continuous.
      ctx.globalAlpha = 1
      const count = band === 1 ? 1 : 2
      for (let j = 0; j < count; j++) {
        const start = band === 1 ? .23 : (band ? .068 : .44) + j*(band ? .62 : .40)
        const u = start + time*(band === 1 ? -.038 : .026 + band*.008)
        const index = (u-Math.floor(u))*samples
        const a = sections[Math.floor(index) % samples], b = sections[Math.ceil(index) % samples]
        const f = index % 1
        const strand = strands[j ? 24 : 84]
        const ra = threadRadius(a,strand), rb = threadRadius(b,strand)
        star(ctx, a.x*ra*(1-f)+b.x*rb*f, a.y*ra*(1-f)+b.y*rb*f, 12 + 3*sin(2*time+band+j*3))
      }
    }

    ctx.fillStyle = '#dbe3ff'
    for (const m of motes) {
      const t = m.start + time*m.speed
      const index = t*samples/tau
      const i = Math.floor(index) % samples
      const r = sections[i].r + (sections[(i+1)%samples].r-sections[i].r)*(index%1)
        + m.offset + 8*sin(5*t+time)
      ctx.globalAlpha = .38 + .23*sin(t*13 + 1.4*time)
      ctx.fillRect(cos(t+drift)*r, sin(t+drift)*r, m.size, m.size)
    }
    ctx.globalAlpha = 1
    if (strength > .001) {
      const x = cos(angle)*radius, y = sin(angle)*radius
      ctx.globalAlpha = strength
      light(ctx,x,y,105,'#764dff99')
      light(ctx,x,y,47,'#46d9ffc4')
      star(ctx,x,y,12 + 2*sin(time*5))
      // A short wake curls back towards the ring as the pointer sweeps by.
      ctx.fillStyle = '#c1fbff'
      for (let i = 0; i < 76; i++) {
        const age = (i/76 + time*1.6) % 1
        const t = angle + age*(.46*sin(i*15.3)-swirl*2.8)
        const r = radius + age*(211-radius + 52*sin(i*2.4))
        ctx.globalAlpha = (1-age)*strength
        ctx.fillRect(r*cos(t),r*sin(t),2,2)
      }
    }
    if (pulse) {
      ctx.globalAlpha = pulse
      for (const direction of [-1,1]) {
        const t = pluckAngle + direction*3.85*pluckAge
        const x = 222*cos(t), y = 222*sin(t)
        light(ctx,x,y,84,'#76ddffca')
        star(ctx,x,y,16)
        ctx.fillStyle = '#c6fffb'
        for (let i = 0; i < 60; i++) {
          const a = t-direction*i*.009
          const r = 222 + (8+i*.5)*sin(12*pluckAge + i*4.1)
          ctx.fillRect(r*cos(a),r*sin(a),2.2,2.2)
        }
      }
    }
    if (bloom) {
      ctx.globalAlpha = bloom
      ctx.strokeStyle = '#87ffe5'
      ctx.lineWidth = 1.6
      ctx.beginPath()
      ctx.arc(0,0,139+180*(1-bloom),0,tau)
      ctx.stroke()
      for (let i = 0; i < 6; i++) {
        const t = tau*(i+.4)/6
        const r = 153+118*(1-bloom)
        light(ctx,r*cos(t),r*sin(t),91,'#50ffd9aa')
      }
    }
    ctx.globalAlpha = 1
  }
}
