import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { createAdvisoryVote, createTrustCircle } from '../../src/index.js'

test('the preview card is served with the site and the menu works on a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await page.goto('./')
  const preview = await page.locator('meta[property="og:image"]').getAttribute('content', {timeout:2500})
  expect(preview).toBe('https://veil.forgesworn.dev/assets/veil-preview.png')
  const image = await page.request.get('./assets/veil-preview.png')
  expect(image.headers()['content-type']).toContain('image/png')
  await page.getByRole('button', { name: 'Menu' }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Menu' })).toHaveAttribute('aria-expanded','false')
  await expect(page.getByRole('button', { name: 'Menu' })).toBeFocused()
})

test('the explanation connects membership to an independently checked example', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await page.goto('./#how')
  const how = page.locator('#how')
  await expect(how.getByRole('link', { name: 'Try enrolment' })).toHaveAttribute('href', '?join')
  await how.getByRole('button', { name: /What stays private/ }).click()
  await expect(how.getByText(/Each answer is public/)).toBeVisible()
  await how.getByRole('button', { name: /check the count/ }).click()
  await expect(how.getByText(/leave a ballot out/)).toBeVisible()
  expect(await how.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await how.getByRole('link', { name: 'Run the forum vote' }).click()
  const status = page.getByRole('dialog').getByRole('status')
  await expect(status).toContainText('Proof verified', {timeout:15000})
  await expect(status).toContainText('2 yes · 1 no')
})

test('a visitor can verify their practice vote, change the tally and take the proof away', async ({ page, baseURL }) => {
  const contacts: string[] = []
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin === new URL(baseURL!).origin) return route.continue()
    contacts.push(url.href)
    return route.abort()
  })
  await page.routeWebSocket(/.*/, socket => { contacts.push(socket.url()) })
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('./')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Vote yes').click({timeout:4000})
  const ring = page.getByRole('region', { name: 'Practice vote' })
  await expect(ring).toContainText('2 yes', {timeout:15000})
  await button('Inspect proof').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('6 eligible keys')
  await expect(dialog.getByRole('status')).toContainText('Proof verified')
  await button('Change tally').click()
  await expect(dialog.getByRole('status')).toContainText('Proof rejected')
  await button('Restore tally').click()
  await expect(dialog.getByRole('status')).toContainText('Proof verified')
  await dialog.getByText('Verify it yourself').click()
  const file = page.waitForEvent('download')
  await dialog.getByRole('link', { name: 'Download proof' }).click()
  const { members, motion, tally } = JSON.parse(await readFile(await (await file).path(), 'utf8'))
  const vote = createAdvisoryVote(motion, createTrustCircle(members), motion.pubkey)
  expect(vote.verifyTally(tally)).toMatchObject({ valid:true, turnout:3, ayes:2 })
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(button('Inspect proof')).toBeFocused()
  await button('Vote again').click()
  await button('Vote no').click()
  await expect(ring).toContainText('2 no', {timeout:15000})
  expect(contacts).toEqual([])
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0)
})

test('failure to load the vote worker never displays a tally and can be retried', async ({ page }) => {
  await page.addInitScript(() => {
    const worker = window.Worker
    window.Worker = new Proxy(worker, {
      construct() { window.Worker = worker; throw new Error('Unavailable') },
    })
  })
  await page.goto('./')
  await page.getByRole('button', { name: 'Vote yes' }).click({timeout:4000})
  await expect(page.getByRole('alert')).toContainText('Couldn’t verify')
  await expect(page.getByText('Inspect proof')).toHaveCount(0)
  await page.getByRole('button', { name: 'Reset vote' }).click()
  await page.getByRole('button', { name: 'Vote no' }).click()
  await expect(page.getByRole('button', { name: 'Inspect proof' })).toBeVisible({timeout:15000})
})
