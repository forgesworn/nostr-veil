import { test, expect } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { readFile } from 'node:fs/promises'
import { verifySignedEvent, verifyProof } from '../../src/index.js'

test('search distinguishes applications, supported profiles and research', async ({ page }) => {
  await page.goto('./#examples')
  const library = page.locator('#examples')
  const search = library.getByRole('searchbox')
  for (const [query, href] of [
    ['workshop', '?workshop'], ['newsroom', '?demo'], ['receipts', '?research=inclusion'],
    ['blind enrolment', '?research=blind'], ['private membership', '?research=hidden'],
    ['fixed roster', '?research=roster'], ['encrypted vote', '?research=confidential'],
    ['large groups', '?research=scale'], ['KithMoot', '#requests'], ['break', '#requests'],
    ['collective requests', '#requests'], ['recap', '#requests'],
  ]) {
    await search.fill(query)
    await expect(library.locator('a[href="' + href + '"]')).toBeVisible({ timeout: 2000 })
    await expect(library).not.toContainText('No examples match')
  }
  await expect(library).toContainText('Working pilot')
  await expect(library.getByRole('link', { name: /Joint statements/ })).toBeVisible()
  await library.getByRole('link', { name: /Joint statements/ }).click()
  await page.getByRole('dialog').getByRole('link', { name: /KithMoot collective requests/ }).click({ timeout: 2000 })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('#requests')).toBeInViewport()
  await library.getByRole('link', { name: /KithMoot/ }).click()
  await expect(page.locator('#requests')).toBeInViewport()
  await search.fill('receipts')
  await library.getByRole('button', { name: 'Research' }).click()
  await expect(library).toContainText('Did every ballot make it in?', { timeout: 1500 })
  await library.getByRole('link', { name: /Inclusion/ }).click()
  await expect(page.locator('.lab-question')).toContainText('Research prototype')
  await expect(page.locator('#roadmap')).toContainText('Open question')
  await page.getByRole('button', { name: 'Large groups' }).click()
  await expect(page.getByRole('link', { name: 'Read the phone measurements' })).toHaveAttribute('href', /scale.md#reproduce-the-measurements/)
})

for (const offline of [false, true]) test('collective requests with fresh test keys ' + (offline ? 'offline on mobile' : 'on desktop'), async ({ page, context, baseURL }, info) => {
  test.setTimeout(60000)
  const contacts: string[] = []
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('websocket', socket => contacts.push(socket.url()))
  let disconnected = false
  page.on('request', request => {
    const url = new URL(request.url())
    if (/^https?:/.test(url.protocol) && (disconnected || request.method() !== 'GET' || url.origin !== new URL(baseURL!).origin)) contacts.push(url.href)
  })
  await page.goto('./')
  if (offline) {
    const download = page.waitForEvent('download')
    await page.getByRole('link', { name: 'Download offline edition' }).click()
    const file = info.outputPath('veil.html')
    await (await download).saveAs(file)
    await context.setOffline(true)
    disconnected = true
    await page.setViewportSize({ width: 320, height: 750 })
    await page.goto(pathToFileURL(file).href)
    await page.getByRole('button', { name: 'Menu' }).click()
  }
  await page.getByRole('navigation').getByRole('link', { name: 'Veil in action' }).click({ timeout: 2000 })
  const panel = page.locator('#requests')
  const button = (name: string) => panel.getByRole('button', { name, exact: true })
  const progress = panel.getByRole('status')
  await button('Count me in').click()
  await expect(progress).toContainText('1 of 3')
  await button('Try the first key again').click()
  await expect(progress).toContainText('Already counted')
  await button('Short break').click()
  await button('Count me in').click()
  await expect(progress).toContainText('1 of 3')
  await button('Written recap').click()
  await button('Add another key').click()
  await expect(progress).toContainText('2 of 3')
  await expect(panel.getByText('View signed evidence')).toHaveCount(0)
  await button('Add another key').click()
  await expect(progress).toContainText('3 of 3')
  await expect(panel).toContainText('Verified request')
  await button('Check as a break').click()
  await expect(panel).toContainText('Different request rejected')
  await button('Check after close').click()
  await expect(panel).toContainText('Expired request rejected')
  await panel.getByText('View signed evidence').click()
  const download = page.waitForEvent('download')
  await panel.getByRole('link', { name: 'Download evidence' }).click()
  const { proposal, result } = JSON.parse(await readFile(await (await download).path(), 'utf8'))
  expect(verifySignedEvent(proposal)).toBe(true)
  expect(verifySignedEvent(result)).toBe(true)
  expect(verifyProof(result)).toMatchObject({ valid: true, distinctSigners: 3 })
  const fits = async () => expect(await panel.evaluate(el => [el, ...el.querySelectorAll('article, section, details')].every(n => n.scrollWidth <= n.clientWidth + 1))).toBe(true)
  await fits()
  await button('Secret ballot').click()
  await expect(progress).toContainText('0 of 5')
  for (let i = 1; i <= 5; i++) {
    await button(i === 1 ? 'Count me in' : 'Add another key').click()
    await expect(progress).toContainText(i + ' of 5')
    await expect(panel.getByText('View signed evidence')).toHaveCount(i === 5 ? 1 : 0)
  }
  await expect(panel).toContainText('No vote has started')
  await expect(panel).not.toContainText('Expired request rejected')
  await fits()
  await button('Follow-up').click()
  await expect(progress).toContainText('0 of 3')
  await button('Short break').click()
  await expect(progress).toContainText('1 of 3')
  await button('New round').click()
  await button('Written recap').click()
  await expect(progress).toContainText('0 of 3')
  await expect(panel.getByText('View signed evidence')).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0)
  expect(contacts).toEqual([])
  expect(errors).toEqual([])
})

test('a worker failure discards the round and allows recovery', async ({page}) => {
  await page.goto('./#requests')
  await page.evaluate(() => {
    const original = window.Worker
    window.Worker = new Proxy(original, { construct() { window.Worker = original; throw Error('Unavailable') } })
  })
  const panel = page.locator('#requests')
  const submit = panel.getByRole('button', { name: 'Count me in' })
  await submit.click({timeout:2000})
  await expect(panel.getByRole('alert')).toContainText('Couldn’t verify')
  await panel.getByRole('button', { name: 'New round' }).click()
  await submit.click()
  await expect(panel.getByRole('status')).toContainText('1 of 3')
})
