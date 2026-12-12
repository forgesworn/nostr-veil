import { createWeave, drawSky, type Motion } from './veil.js'

const rest: Motion = { time:0, angle:0, radius:210, strength:0, swirl:0, pluckAngle:0, pluckAge:2, verifiedAge:2 }

export function animateRing(art: HTMLElement) {
  const [sky, silk] = art.querySelectorAll('canvas')
  const background = sky.getContext('2d')
  const ctx = silk.getContext('2d')
  if (!ctx || !background) return
  const motion = { ...rest }
  const preference = matchMedia('(prefers-reduced-motion: reduce)')
  const hero = art.closest<HTMLElement>('.nv-hero') ?? art.parentElement!
  const home = hero.closest('.nv') ?? hero
  const paint = createWeave(ctx)
  let visible = false, paused = false, running = false
  let frame = 0, last = 0
  let angle = 0, radius = 210, strength = 0
  let contact = false

  function resize() {
    const size = Math.round(art.clientWidth * Math.min(2, devicePixelRatio || 1))
    if (!size || (silk.width === size && silk.height === size)) return
    for (const canvas of [sky, silk]) {
      canvas.width = canvas.height = size
      canvas.getContext('2d')!.setTransform(size/680,0,0,size/680,size/2,size/2)
    }
    drawSky(background!)
    paint(motion)
  }

  function track(event: PointerEvent) {
    if (!running || !event.isPrimary) return
    if ((event.target as Element).closest('button, a, .nv-dial')) return release()
    const box = art.getBoundingClientRect()
    const x = 680*((event.clientX-box.left)/box.width - .5)
    const y = 680*((event.clientY-box.top)/box.height - .5)
    const distance = Math.hypot(x,y)
    if (distance < 110 || distance > 326) return release()
    angle = Math.atan2(y,x)
    radius = distance
    strength = Math.min(1, (distance-110)/54, (326-distance)/42)
    contact = true
    if (event.type === 'pointerdown') {
      motion.pluckAge = 0
      motion.pluckAngle = angle
    }
    if (motion.strength < .03 || event.type === 'pointerdown') {
      motion.angle = angle
      motion.radius = distance
    }
  }
  function release() { contact = false }

  function draw(now: number) {
    frame = requestAnimationFrame(draw)
    // Cap high refresh displays and avoid catching up after a long frame.
    const elapsed = now - last
    if (elapsed < 15) return
    last = now
    const dt = Math.min(.05, elapsed/1000)
    motion.time += dt
    motion.pluckAge += dt
    motion.verifiedAge += dt
    const follow = 1 - Math.exp(-dt*16)
    const diff = angle - motion.angle
    const step = Math.atan2(Math.sin(diff), Math.cos(diff))*follow
    motion.angle += step
    // A circular stroke turns the fabric. Let it unwind after release.
    motion.swirl = Math.max(-.42, Math.min(.42, motion.swirl + .33*step*motion.strength))*Math.exp(-dt*2.8)
    motion.radius += (radius-motion.radius)*follow
    const target = contact || motion.pluckAge < .24 ? strength : 0
    motion.strength += (target-motion.strength)*(1-Math.exp(-dt*(target ? 14 : 6)))
    paint(motion)
  }

  function sync() {
    running = visible && !paused && !preference.matches && !document.hidden && !home.querySelector('dialog[open]')
    if (running) {
      if (!frame) {
        last = performance.now()
        frame = requestAnimationFrame(draw)
      }
    } else {
      cancelAnimationFrame(frame)
      frame = 0
      release()
      if (preference.matches && motion.time > 0) {
        Object.assign(motion,rest)
        paint(motion)
      }
    }
  }

  const events = new AbortController()
  const options = { passive:true, signal:events.signal }
  hero.addEventListener('pointermove',track,options)
  hero.addEventListener('pointerdown',track,options)
  hero.addEventListener('pointerleave',release,options)
  hero.addEventListener('pointerup',release,options)
  hero.addEventListener('pointercancel',release,options)
  document.addEventListener('visibilitychange',sync,options)
  preference.addEventListener('change',sync,options)
  // React can remove a modal before its close event reaches the page.
  const dialogs = new MutationObserver(sync)
  dialogs.observe(home,{childList:true, subtree:true, attributeFilter:['open']})
  const view = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync() })
  const size = new ResizeObserver(resize)
  view.observe(art)
  size.observe(art)
  resize()
  return {
    pause(value: boolean) { paused = value; sync() },
    verify() { if (running) motion.verifiedAge = 0 },
    destroy() {
      events.abort()
      view.disconnect()
      size.disconnect()
      dialogs.disconnect()
      cancelAnimationFrame(frame)
    },
  }
}
