import { pathToFileURL } from 'node:url'
import { test, expect, type Page, type TestInfo } from '@playwright/test'

async function downloadCopy(page: Page, info: TestInfo, name: string) {
  await page.goto('./?workshop')
  const link = page.locator(`a[download="${name}"]`)
  await expect(link).toBeVisible()
  // The primary site's router serves HTML outside the atlas as the demo entry point.
  await expect(link).toHaveAttribute('href', `./use-cases/${name}`)
  const pending = page.waitForEvent('download')
  await link.click()
  const copy = await pending
  expect(copy.suggestedFilename()).toBe(name)
  const path = info.outputPath(name)
  await copy.saveAs(path)
  return pathToFileURL(path)
}

test('the downloaded workshop works offline without links back to the site', async ({ page, context }, info) => {
  const file = await downloadCopy(page, info, 'workshop.html')
  await context.setOffline(true)
  await page.goto(file.href)
  await expect(page.getByRole('status')).toContainText('Waiting for East', { timeout: 15_000 })
  await expect(page.locator('a[download$=".html"]')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Veil demo' })).toHaveCount(0)
})

test('two offline readers check the same signed cases in opposite orders without sharing their answers', async ({ browser, page: site }, info) => {
  test.setTimeout(60_000)
  const file = await downloadCopy(site, info, 'workshop-trial.html')
  const references: string[][] = []
  for (const reader of ['A', 'B']) {
    const context = await browser.newContext({ offline: true, viewport: { width: reader === 'B' ? 360 : 1080, height: 760 } })
    try {
      const page = await context.newPage()
      const contacts: string[] = []
      page.on('request', request => { if (request.url() !== file.href) contacts.push(request.url()) })
      page.on('websocket', socket => contacts.push(socket.url()))
      await page.goto(file.href)
      await page.getByRole('button', { name: 'Reader ' + reader }).click()
      const ids: string[] = []
      for (let i = 0; i < 6; i++) {
        const reports = (reader === 'A') === (i < 3)
        await expect(page.getByRole('heading', { name: reports ? 'Signed chair reports' : 'Member proofs' })).toBeVisible()
        await expect(page.getByTestId('east')).toHaveText(['No result', 'Threshold met', 'Below threshold'][i % 3])
        if (!(await page.locator('code').isVisible())) await page.getByText('Which proposal did I check?').click()
        await expect(page.locator('code')).toHaveText(/^[0-9a-f]{64}$/)
        ids.push(await page.locator('code').innerText())
        await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()
        const choice = reader === 'A' ? ['Request the missing result', 'Schedule the workshop', 'Do not schedule'][i % 3] : 'Unsure'
        await page.getByLabel(choice).check()
        await page.getByRole('button', { name: 'Continue' }).click()
      }
      references.push(ids)
      expect(new Set(ids).size).toBe(3)
      expect(ids.slice(0, 3)).toEqual(ids.slice(3))
      await expect(page.getByRole('table')).toHaveCount(0)
      const preference = reader === 'A' ? 'Neither method' : 'Either method'
      await page.getByLabel(preference, { exact: true }).check()
      await page.getByRole('button', { name: 'Review my answers' }).click()
      await expect(page.getByRole('table')).toContainText(reader === 'A' ? 'Schedule the workshop' : 'Unsure')
      await expect(page.getByText('Your choice this time')).toContainText(preference)
      expect(await page.locator('main').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      await page.getByRole('button', { name: 'Clear and exit' }).click()
      await expect(page.getByRole('table')).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Reader A' })).toBeVisible()
      expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0)
      expect(contacts).toEqual([])
    } finally { await context.close() }
  }
  expect(references[0]).toEqual(references[1])
})
