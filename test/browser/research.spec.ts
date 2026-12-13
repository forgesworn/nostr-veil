import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { verifySignedEvent, verifyProof, parseProviderDeclaration, parseAssertion } from '../../src/index.js'

async function fits(page: Page) {
  const overflow = await page.locator('.nv-lab, .nv-lab main, .lab-desk, .lab-result, .lab-options').evaluateAll(
    nodes => nodes.filter(n => n.scrollWidth > n.clientWidth + 1).map(n => n.className))
  expect(overflow).toEqual([])
}

for (const offline of [false, true]) test('NIP-85 and six local experiments' + (offline ? ' in the offline edition' : ''), async ({ page, context, baseURL }, info) => {
  test.setTimeout(150_000)
  const contacts: string[] = []
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  context.on('request', request => {
    const url = new URL(request.url())
    if (/^https?:/.test(url.protocol) && (url.origin !== new URL(baseURL!).origin || request.method() !== 'GET')) contacts.push(url.href)
  })
  await page.routeWebSocket(/.*/, socket => { contacts.push(socket.url()) })
  await page.goto('./')
  if (offline) {
    const file = info.outputPath('veil.html')
    const download = page.waitForEvent('download')
    await page.getByRole('link', { name: 'Download offline edition' }).click()
    await (await download).saveAs(file)
    await context.setOffline(true)
    context.on('request', request => { if (/^https?:/.test(request.url())) contacts.push(request.url()) })
    await page.setViewportSize({ width: 320, height: 740 })
    await page.goto(pathToFileURL(file).href)
    await page.getByRole('button', { name: 'Menu' }).click()
  }
  await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name: 'Research' }).click({ timeout: 3500 })
  const status = page.getByRole('status')
  const act = async (name: string, message: string) => {
    await page.getByRole('button', { name, exact: true }).click()
    await expect(status).toContainText(message, { timeout: 15000 })
    await fits(page)
  }
  await expect(status).toContainText('Rank 78', { timeout: 15000 })
  await act('Swap a rating', 'Same rank, different reviewers')
  await act('Change the rank', 'Median mismatch')
  await act('Switch provider', 'Different provider')
  await act('Remove the proof', 'No ring proof')
  await act('Original rating', 'Rank 78')
  await page.getByText('Inspect the evidence').click()
  const exported = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Save JSON' }).click()
  const { subject, declaration, original } = JSON.parse(await readFile(await (await exported).path(), 'utf8'))
  expect([subject, declaration, original.event].every(event => verifySignedEvent(event))).toBe(true)
  expect(parseProviderDeclaration(declaration)[0].servicePubkey).toBe(original.event.pubkey)
  expect(parseAssertion(original.event)).toMatchObject({ kind: 30383, subject: subject.id, metrics: { rank: '78' } })
  expect(verifyProof(original.event, { expectedKind: 30383, requireProofVersion: 'v2', requireAggregate: 'median' }).valid).toBe(true)

  await act('Inclusion', '3 of 3 receipts match')
  await act('Leave one out', '1 receipt missing')
  await act('Swap a ballot', '1 unwitnessed ballot')
  await expect(status).toContainText('2 yes · 1 no')
  await act('Compare collectors', 'Collectors disagree')
  await expect(status.getByText('Shared', { exact: true }).locator('..').locator('dd')).toHaveText('2')
  await act('Challenge the close', 'Appeal upheld')
  await act('Publish twice', 'Two closing events')
  await act('Close early', 'Appeals still open')
  await act('Blind enrolment', '3 keys enrolled')
  await act('Reuse a pass', 'Repeat refused')
  await act('Read the rating', 'Rank 72')
  await act('Private membership', 'Membership verified')
  await act('Replay the proof', 'Replay refused')
  await act('Change room', 'Wrong audience')
  await act('Let it expire', 'Credential expired')
  await act('New challenge', 'Fresh proof accepted')
  await act('Fixed roster', 'On the agreed roster')
  await act('Add a late member', 'Extra entry refused')
  await act('Remove a member', 'Withdrawn place')
  await act('Use an old list', 'Obsolete roster')
  const walk = page.getByRole('region', { name: 'One guest, two doors' })
  const step = async (label: string, outcome: string) => {
    await walk.getByRole('button', { name: label, exact: true }).click()
    await expect(walk.locator('[aria-live]')).toContainText(outcome)
    await fits(page)
    expect(await walk.evaluate(n => n.scrollWidth <= n.clientWidth + 1)).toBe(true)
  }
  await step('Try a used ticket', 'Already claimed')
  await step('Accept the invitation', 'Fresh key enrolled')
  await step('Enter the room', 'One place used')
  await step('Try the other door', 'Second entry refused')
  await step('Renew and restore', 'Same place after recovery')
  await step('Withdraw the place', 'Old proof refused')
  await step('Appeal the decision', 'Review complete')
  await step('Apply again', 'Back on the list')
  await step('Open the next meeting', 'Welcome back')
  await step('Start again', 'An invitation arrives')
  await act('Confidential vote', '2 yes · 1 no')
  await act('Split the witnesses', 'Shares withheld')
  await act('Use one share', 'Both trustees required')
  await act('Vote twice', 'Duplicate refused')
  await act('Submit a value of 2', 'Invalid choice')
  await act('Hide a ballot', 'Missing ciphertext')
  await act('Open early', 'Too early')
  await act('Large groups', '2,048 signatures verified')
  await act('Hide the roster', '9 private confirmations')
  await act('Drop a packet', 'Count withheld')
  await act('Repeat a packet', 'Duplicate refused')
  await act('Swap signatures', 'Signature mismatch')
  await act('Change round', 'Another round')
  await act('Limit the work', 'Budget exceeded')
  await page.getByRole('link', { name: 'Roadmap', exact: true }).click()
  await page.getByText('Confidential contributions', { exact: true }).click()
  await expect(page.locator('#roadmap')).toContainText('encrypted')
  const guide = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Save research guide' }).click({ timeout: 3000 })
  const content = await readFile(await (await guide).path(), 'utf8')
  for (const section of ['# Nostr Veil research', '# Blind enrolment', '# Private eligibility', '# Did the organiser', '# Can two trustees', '# Fixed roster', '# Participation at scale', '## One guest, two doors', '## Require both witnesses', '# Independent review brief']) {
    expect(content).toContain(section)
  }
  await page.goBack()
  await page.goBack()
  await expect(status).toContainText('2 yes · 1 no', { timeout: 15000 })
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0)
  expect(contacts).toEqual([])
  expect(errors).toEqual([])
})

test('a failed research worker clears the result and offers a fresh run', async ({page}) => {
  await page.addInitScript(() => {
    const worker = window.Worker
    window.Worker = new Proxy(worker, {
      construct() { window.Worker = worker; throw new Error('Unavailable') },
    })
  })
  await page.goto('./?research=inclusion')
  await expect(page.getByRole('alert')).toContainText('Couldn’t run')
  await expect(page.getByText('Inspect the evidence')).toHaveCount(0)
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('status')).toContainText('3 of 3 receipts match', { timeout: 15000 })
})

test('the full exercise chooser stays together at tablet and laptop widths', async ({ page }) => {
  await page.goto('./?research=reader')
  const tabs = page.getByRole('group', { name: 'Choose an exercise' }).getByRole('button')
  await expect(tabs).toHaveCount(7)
  for (const width of [1024, 960, 1200, 1280]) {
    await page.setViewportSize({ width, height: 820 })
    await page.evaluate(() => document.fonts.ready)
    expect(await tabs.evaluateAll(items => new Set(items.map(tab => tab.getBoundingClientRect().top)).size)).toBe(1)
    await fits(page)
  }
})
