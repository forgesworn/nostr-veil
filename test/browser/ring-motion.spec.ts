import { expect, test, type Page } from '@playwright/test'

const vote = (page: Page) => page.getByRole('region', { name: 'Practice vote' })
const frames = (page: Page) => page.evaluate(() =>
  new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))))

// Sample the rendered threads, including a patch just outside their resting
// radius. An idle animation alone shouldn't pass the pointer checks.
async function readRing(page: Page) {
  return vote(page).locator('canvas').last().evaluate(canvas => {
    const sample = document.createElement('canvas')
    sample.width = sample.height = 120
    const ctx = sample.getContext('2d')!
    ctx.drawImage(canvas as HTMLCanvasElement, 0, 0, 120, 120)
    const pixels = ctx.getImageData(0, 0, 120, 120).data
    let light = 0, hash = 0
    for (let i = 0; i < pixels.length; i += 4) {
      const x = (i / 4) % 120, y = Math.floor(i / 480)
      const brightness = pixels[i+3]
      if (x >= 107 && x <= 113 && y >= 56 && y <= 64) light += brightness
      hash = Math.imul(hash, 31) + brightness | 0
    }
    return { light, hash }
  })
}

test('the veil flows, follows the pointer and pauses without disabling the ballot', async ({page}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('./')
  const box = (await vote(page).boundingBox())!
  const first = await readRing(page)
  await expect.poll(async () => (await readRing(page)).hash, { timeout: 2500 }).not.toBe(first.hash)
  await page.mouse.move(box.x + box.width * .915, box.y + box.height / 2)
  await expect.poll(async () => (await readRing(page)).light, { timeout: 2500 }).toBeGreaterThan(first.light + 1200)
  // Sweep across the upper arc. A drag that starts on a thread should
  // leave the text in the dial unselected.
  await page.mouse.move(box.x + box.width*.28, box.y + box.height*.19)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width*.84, box.y + box.height*.45, { steps:10 })
  expect(await page.evaluate(() => getSelection()?.toString())).toBe('')
  await page.mouse.up()
  await page.mouse.move(0, 0)
  await vote(page).getByRole('button', { name: 'Pause animation' }).click()
  const still = await readRing(page)
  await page.getByRole('button', { name: 'Vote yes' }).click()
  await expect(vote(page)).toContainText('2 yes')
  expect(await readRing(page)).toEqual(still)
  await vote(page).getByRole('button', { name: 'Play animation' }).press('Enter')
  await expect.poll(async () => (await readRing(page)).hash).not.toBe(still.hash)
  await page.getByRole('button', { name: 'Inspect proof' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await frames(page)
  const behind = await readRing(page)
  await frames(page)
  expect(await readRing(page)).toEqual(behind)
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await readRing(page)).hash).not.toBe(behind.hash)
})

test('changing the motion preference stops the weave and its response to input', async ({page}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('./')
  const ring = vote(page)
  await expect(ring.getByRole('button', { name: /animation/i })).toHaveCount(0)
  const canvas = ring.locator('canvas').last()
  await expect.poll(async () => canvas.evaluate(c => (c as HTMLCanvasElement).width)).toBeGreaterThan(300)
  const still = await readRing(page)
  await ring.click({ position:{ x:530, y:280 } })
  await frames(page)
  expect(await readRing(page)).toEqual(still)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect.poll(async () => (await readRing(page)).hash, { timeout: 2500 }).not.toBe(still.hash)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(async () => readRing(page)).toEqual(still)
})

test.describe('touch', () => {
  test.use({ hasTouch:true, viewport:{ width:390, height:844 }, reducedMotion:'no-preference' })
  test('a tap lights the weave without voting and a tap on a choice still votes', async ({page}) => {
    await page.goto('./')
    const ring = vote(page)
    const box = (await ring.boundingBox())!
    const first = await readRing(page)
    await page.touchscreen.tap(box.x + box.width * .915, box.y + box.height / 2)
    await expect.poll(async () => (await readRing(page)).light, { timeout: 2500 }).toBeGreaterThan(first.light + 1200)
    await ring.getByRole('button', { name:'Vote no' }).tap()
    await expect(ring).toContainText('2 no')
  })

  test('the weave leaves vertical swipes to the browser', async ({page, browserName}) => {
    test.skip(browserName !== 'chromium', 'Native touch injection requires Chromium')
    await page.goto('./')
    const session = await page.context().newCDPSession(page)
    const box = (await vote(page).boundingBox())!
    const x = box.x + box.width*.81
    for (let i = 0; i < 10; i++) {
      await session.send('Input.dispatchTouchEvent', {
        type: i === 0 ? 'touchStart' : 'touchMove',
        touchPoints: [{ x, y:box.y + box.height/2 - 16*i }],
      })
    }
    await session.send('Input.dispatchTouchEvent', { type:'touchEnd', touchPoints:[] })
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(50)
    await expect(vote(page).getByRole('button', { name:'Vote yes' })).toBeVisible()
  })
})
