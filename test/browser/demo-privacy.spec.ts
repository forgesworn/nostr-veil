import { expect, test, type Page } from '@playwright/test'
import { signEvent, verifySignedEvent } from '../../src/signing.js'

const relayUrl = 'wss://relay.primal.net/'

async function observeExternalTraffic(page: Page) {
  const origin = new URL(test.info().project.use.baseURL!).origin
  const requests: string[] = []
  const sockets: string[] = []
  const relayMessages: unknown[][] = []
  const stored = new Map<string, unknown>()
  let relayAccepts = true
  let relayAcknowledges = true

  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin === origin) {
      await route.continue()
      return
    }
    requests.push(url.href)
    await route.abort()
  })

  await page.routeWebSocket(/.*/, socket => {
    sockets.push(socket.url())
    socket.onMessage(message => {
      const frame = JSON.parse(String(message)) as unknown[]
      relayMessages.push(frame)
      if (frame[0] === 'REQ') {
        const filter = frame[2] as { ids?: string[] }
        for (const id of filter.ids ?? []) {
          if (stored.has(id)) socket.send(JSON.stringify(['EVENT', frame[1], stored.get(id)]))
        }
        socket.send(JSON.stringify(['EOSE', frame[1]]))
      }
      if (frame[0] === 'EVENT') {
        const event = frame[1] as { id: string }
        if (relayAccepts) stored.set(event.id, event)
        if (relayAcknowledges) {
          socket.send(JSON.stringify(['OK', event.id, relayAccepts, relayAccepts ? '' : 'blocked: test refusal']))
        }
      }
    })
  })

  return {
    requests,
    sockets,
    relayMessages,
    setRelayAccepts(accepts: boolean) { relayAccepts = accepts },
    setRelayAcknowledges(acknowledges: boolean) { relayAcknowledges = acknowledges },
  }
}

async function useSigner(page: Page) {
  const publicKeyRequests: number[] = []
  const signRequests: number[] = []
  const privateKey = '11'.repeat(32)
  const pubkey = signEvent({ kind: 1, tags: [], content: '' }, privateKey).pubkey
  await page.exposeFunction('fakePublicKey', () => {
    publicKeyRequests.push(1)
    return pubkey
  })
  await page.exposeFunction('fakeSignEvent', (event: Parameters<typeof signEvent>[0]) => {
    signRequests.push(event.kind)
    return signEvent(event, privateKey)
  })
  await page.addInitScript(() => {
    const mock = window as unknown as {
      fakePublicKey: () => Promise<string>
      fakeSignEvent: (event: unknown) => Promise<unknown>
      nostr: unknown
    }
    mock.nostr = { getPublicKey: mock.fakePublicKey, signEvent: mock.fakeSignEvent }
  })
  return { publicKeyRequests, signRequests }
}

async function submitScores(page: Page) {
  await page.getByRole('button', { name: /select journalist/i }).first().press('Enter')
  await page.getByRole('button', { name: 'Join the circle' }).click()
  await page.getByRole('slider', { name: 'Credibility score' }).fill('84')
  await page.getByRole('button', { name: 'Submit scores' }).click()
}

async function reachVerification(page: Page) {
  await submitScores(page)
  await page.getByRole('button', { name: /^verify$/i }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Ring signature proof verified' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^continue$/i })).toBeVisible()
}

async function openRingAssertion(page: Page) {
  await page.goto('./')
  await page.getByRole('button', { name: 'Start demo' }).click()
  await page.getByRole('button', { name: /^continue$/i }).click()
  await reachVerification(page)
  await page.getByRole('button', { name: /^continue$/i }).click()
  await page.getByRole('button', { name: 'Reveal identity' }).click()
  await page.getByRole('button', { name: 'Recap' }).click()
  await page.getByRole('button', { name: 'Inspect ring assertion' }).click()
}

test('starts the proof worker before timers run and clears pending status on failure', async ({ page }) => {
  await observeExternalTraffic(page)
  let workerRequested = false
  let releaseWorker = () => {}
  const holdWorker = new Promise<void>(resolve => { releaseWorker = resolve })
  await page.route('**/verify-worker-*.js', async route => {
    workerRequested = true
    await holdWorker
    await route.abort()
  })

  await page.clock.install()
  await page.goto('./')
  await page.getByRole('button', { name: 'Start demo' }).click()
  await page.getByRole('button', { name: /^continue$/i }).click()
  await submitScores(page)
  const verify = page.getByRole('button', { name: /^verify$/i })
  await expect(verify).toBeVisible()
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 100))
  const pending = page.getByRole('status').filter({ hasText: 'Verifying the proof' })
  try {
    await verify.press('Enter')
    await expect.poll(() => workerRequested, { timeout: 2000 }).toBe(true)
    await expect(pending).toBeVisible()
  } finally {
    releaseWorker()
    await page.clock.resume()
  }
  await expect(page.getByRole('alert')).toHaveText('The walkthrough could not verify this proof.')
  await expect(pending).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^continue$/i })).toHaveCount(0)
})

test('retries a proof after a stalled worker is stopped', async ({ page }) => {
  const traffic = await observeExternalTraffic(page)
  let workerRequests = 0
  await page.route('**/verify-worker-*.js', async route => {
    workerRequests++
    if (workerRequests === 1) {
      await route.fulfill({ contentType: 'text/javascript', body: 'self.onmessage = () => {}' })
    } else {
      await route.continue()
    }
  })

  await page.clock.install()
  await page.goto('./')
  await page.getByRole('button', { name: 'Start demo' }).click()
  await page.getByRole('button', { name: /^continue$/i }).click()
  await submitScores(page)

  const workerStarted = page.waitForEvent('worker')
  await page.getByRole('button', { name: /^verify$/i }).click()
  await workerStarted
  const pending = page.getByRole('status').filter({ hasText: 'Verifying the proof' })
  await expect(pending).toBeVisible()
  await page.clock.fastForward(15_000)

  await expect(page.getByRole('alert')).toHaveText('Proof verification timed out.')
  await expect(pending).toHaveCount(0)
  await expect.poll(() => page.workers().length).toBe(0)
  await page.getByRole('button', { name: 'Retry verification' }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'Ring signature proof verified' })).toBeVisible()
  expect(workerRequests).toBe(2)

  await page.getByRole('button', { name: /^continue$/i }).click()
  await page.getByRole('button', { name: 'Reveal identity' }).click()
  await page.getByRole('button', { name: 'Recap' }).click()
  await expect(page.getByText('4 events in this session')).toBeVisible()
  expect(traffic.requests).toEqual([])
  expect(traffic.sockets).toEqual([])
})

test('loads atlas pages and fonts from the atlas origin', async ({ page }) => {
  const traffic = await observeExternalTraffic(page)
  for (const path of ['./use-cases/', './use-cases/user-reputation-abuse-reporting/']) {
    expect((await page.goto(path))?.ok()).toBe(true)

    const externalHints = await page.locator('link[rel="preconnect"], link[rel="dns-prefetch"]')
      .evaluateAll(links => links.map(link => (link as HTMLLinkElement).href)
        .filter(href => new URL(href).origin !== location.origin))

    const loadedFonts = await page.evaluate(async () => {
      const faces = await Promise.all([
        document.fonts.load('600 16px Inter'),
        document.fonts.load('600 16px "JetBrains Mono"'),
      ])
      return faces.map(fonts => fonts.some(font => font.status === 'loaded'))
    })

    expect(traffic.requests).toEqual([])
    expect(traffic.sockets).toEqual([])
    expect(externalHints).toEqual([])
    expect(loadedFonts).toEqual([true, true])
  }
})

test('reviews local signed events before sending one to the relay', async ({ page }) => {
  const traffic = await observeExternalTraffic(page)
  const signer = await useSigner(page)
  const proofWorkers: string[] = []
  page.on('worker', worker => proofWorkers.push(worker.url()))
  await page.goto('./')
  await expect(page.getByRole('button', { name: 'Start demo' })).toBeVisible()
  expect(traffic.requests).toEqual([])
  expect(traffic.sockets).toEqual([])
  expect(signer.publicKeyRequests).toEqual([])

  await page.getByRole('button', { name: 'Start demo' }).click()
  await page.getByRole('button', { name: /^continue$/i }).click()
  await reachVerification(page)
  expect(proofWorkers).toHaveLength(1)
  expect(proofWorkers[0]).toMatch(/\/verify-worker-[^/]+\.js$/)
  await page.getByRole('button', { name: /^continue$/i }).click()
  await page.getByRole('button', { name: 'Reveal identity' }).click()
  await page.getByRole('button', { name: 'Recap' }).click()
  await expect(page.getByText('4 events in this session')).toBeVisible()
  expect(signer.signRequests).toEqual([])
  expect(signer.publicKeyRequests).toEqual([])
  expect(traffic.sockets).toEqual([])

  await page.getByRole('button', { name: 'Inspect ring assertion' }).click()
  expect(traffic.sockets).toEqual([])
  traffic.setRelayAccepts(false)
  await page.getByRole('button', { name: 'Publish selected event' }).click()
  await expect(page.getByText('The relay refused this publication.')).toBeVisible()
  traffic.setRelayAccepts(true)
  await page.getByRole('button', { name: 'Publish selected event' }).click()
  await expect(page.getByText('Relay accepted this event.')).toBeVisible()
  const published = traffic.relayMessages.filter(frame => frame[0] === 'EVENT')
  expect(traffic.sockets.every(url => url === relayUrl)).toBe(true)
  expect(published).toHaveLength(2)
  expect(published[1]).toEqual(published[0])
  expect(published[1]?.[1]).toMatchObject({ kind: 30382 })

  await page.getByRole('button', { name: 'Check relay for sent events' }).click()
  await expect(page.getByText('1 event from relay.primal.net')).toBeVisible()
  const requests = traffic.relayMessages.filter(frame => frame[0] === 'REQ')
  expect(requests).toHaveLength(1)
  expect(requests[0]?.[2]).toEqual({ ids: [(published[1]?.[1] as { id: string }).id] })
  await page.getByRole('button', { name: 'Show this session' }).click()
  await expect(page.getByText('4 events in this session')).toBeVisible()
})

test('reports a relay connection failure before sending the event', async ({ page }) => {
  const traffic = await observeExternalTraffic(page)
  await page.addInitScript(() => {
    window.WebSocket = new Proxy(window.WebSocket, {
      construct() { throw new DOMException('Connection unavailable', 'NetworkError') },
    })
  })
  await openRingAssertion(page)
  await page.getByRole('button', { name: 'Publish selected event' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'The relay connection failed before sending the event.' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Check relay for sent events' })).toBeDisabled()
  expect(traffic.sockets).toEqual([])
  expect(traffic.relayMessages).toEqual([])
})

test('can confirm a sent event after losing the relay acknowledgement', async ({ page }) => {
  const traffic = await observeExternalTraffic(page)
  traffic.setRelayAcknowledges(false)
  await page.clock.install()
  await openRingAssertion(page)

  expect(traffic.sockets).toEqual([])
  await page.getByRole('button', { name: 'Publish selected event' }).press('Enter')
  const writes = () => traffic.relayMessages.filter(frame => frame[0] === 'EVENT')
  await expect.poll(() => writes().length).toBe(1)
  const waiting = page.getByRole('button', { name: 'Waiting for relay' })
  await expect(waiting).toBeFocused()
  await waiting.press('Enter')
  expect(writes()).toHaveLength(1)
  await page.clock.fastForward(10_000)
  await expect(page.getByRole('status').filter({ hasText: 'Publication is unconfirmed. The event may be public.' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Publish selected event' })).toBeFocused()
  expect(traffic.relayMessages.filter(frame => frame[0] === 'REQ')).toEqual([])

  const sent = writes()[0][1] as Parameters<typeof verifySignedEvent>[0]
  expect(verifySignedEvent(sent)).toBe(true)
  const check = page.getByRole('button', { name: 'Check relay for sent events' })
  await check.press('Enter')
  await expect(page.getByRole('status').filter({ hasText: '1 event from relay.primal.net' })).toBeVisible()
  await expect(check).toBeFocused()
  const reads = traffic.relayMessages.filter(frame => frame[0] === 'REQ')
  expect(reads).toHaveLength(1)
  expect(reads[0][2]).toEqual({ ids: [sent.id] })
  expect(writes()).toHaveLength(1)
  await page.getByRole('button', { name: 'Show this session' }).press('Enter')
  await expect(check).toBeFocused()
  await page.getByRole('button', { name: 'Inspect ring assertion' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Relay accepted this event.' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Publish selected event' })).toBeDisabled()
  expect(traffic.sockets).toEqual([relayUrl, relayUrl])
  expect(traffic.requests).toEqual([])
})

test('keeps the inspected recap readable and keyboard operable at 320 pixels', async ({ page, browserName }) => {
  const traffic = await observeExternalTraffic(page)
  await page.setViewportSize({ width: 320, height: 720 })
  await openRingAssertion(page)

  const row = page.getByRole('button', { name: 'Inspect ring assertion' })
  await row.press('Enter')
  await expect(row).toHaveAttribute('aria-expanded', 'false')
  const timestamp = row.getByText(/\d{1,2}:\d{2}:\d{2}/)
  const contrast = await timestamp.evaluate(element => {
    const luminance = (colour: string) => {
      const [red, green, blue] = [...colour.matchAll(/\d+(?:\.\d+)?/g)].map(([value]) => {
        const channel = Number(value) / 255
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue
    }
    const text = luminance(getComputedStyle(element).color)
    const background = luminance(getComputedStyle(element.closest('button')!).backgroundColor)
    return (Math.max(text, background) + 0.05) / (Math.min(text, background) + 0.05)
  })
  expect(contrast).toBeGreaterThanOrEqual(4.5)

  await row.press('Enter')
  await expect(row).toHaveAttribute('aria-expanded', 'true')
  const details = page.getByRole('region', { name: 'NIP-85 Ring Assertion' })
  await expect(details.getByRole('heading', { name: 'NIP-85 Ring Assertion' })).toBeFocused()
  const close = details.getByRole('button', { name: 'Close event details' })
  // Safari on macOS uses Option-Tab to reach buttons with its default keyboard settings.
  await page.keyboard.press(browserName === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab')
  await expect(close).toBeFocused()

  for (const name of ['sig 1', 'Raw JSON']) {
    const toggle = details.getByRole('button', { name: new RegExp(`^${name}\\b`, 'i') })
    await toggle.press('Enter')
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  }
  const overflow = await details.evaluate(element => ({
    panel: element.scrollWidth - element.clientWidth,
    page: document.documentElement.scrollWidth - window.innerWidth,
  }))
  expect(overflow).toEqual({ panel: 0, page: 0 })

  await close.press('Enter')
  await expect(details).toHaveCount(0)
  await expect(row).toBeFocused()
  expect(traffic.sockets).toEqual([])
})

test('offers manual event copy when the clipboard write is denied', async ({ page }) => {
  const traffic = await observeExternalTraffic(page)
  const errors: Error[] = []
  page.on('pageerror', error => errors.push(error))
  await page.exposeFunction('denyClipboardWrite', () => {
    throw new Error('Clipboard permission denied by the test')
  })
  await page.addInitScript(() => {
    const mock = window as unknown as { denyClipboardWrite: (value: string) => Promise<void> }
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: mock.denyClipboardWrite } })
  })

  await openRingAssertion(page)
  const copy = page.getByRole('button', { name: /^copy all/i })
  await copy.press('Enter')
  await expect(page.getByRole('status').filter({ hasText: 'Clipboard access failed. Select the text to copy it manually.' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^copied/i })).toHaveCount(0)
  const manual = page.getByRole('textbox', { name: 'Signed event JSON' })
  await expect(manual).toBeVisible()
  await expect(manual).not.toBeEditable()
  const exported = JSON.parse(await manual.inputValue()) as Parameters<typeof verifySignedEvent>[0][]
  expect(exported).toHaveLength(4)
  expect(exported.every(verifySignedEvent)).toBe(true)

  await copy.press('Tab')
  await expect(manual).toBeFocused()
  expect(errors).toEqual([])
  expect(traffic.requests).toEqual([])
  expect(traffic.sockets).toEqual([])
})

test('reports a copied key only after the clipboard has updated', async ({ page }) => {
  const traffic = await observeExternalTraffic(page)
  const written: string[] = []
  let finishWrite = () => {}
  const clipboardUpdate = new Promise<void>(resolve => { finishWrite = resolve })
  await page.exposeFunction('writeClipboardKey', (value: string) => {
    written.push(value)
    return clipboardUpdate
  })
  await page.addInitScript(() => {
    const mock = window as unknown as { writeClipboardKey: (value: string) => Promise<void> }
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: mock.writeClipboardKey } })
  })

  await page.goto('./')
  await page.getByRole('button', { name: 'Start demo' }).click()
  try {
    await page.getByRole('button', { name: /^copy(?: master public key)?$/i }).first().click()
    await expect.poll(() => written.length).toBe(1)
    expect(written[0]).toMatch(/^npub1/)
    await expect(page.getByRole('button', { name: /^copied/i })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^copying.*master public key/i })).toBeDisabled()
    await expect(page.getByRole('status').filter({ hasText: 'Master public key copied.' })).toHaveCount(0)
  } finally {
    finishWrite()
  }
  await expect(page.getByRole('status').filter({ hasText: 'Master public key copied.' })).toHaveCount(1)
  await expect(page.getByRole('textbox', { name: 'Master public key' })).toHaveCount(0)
  expect(traffic.sockets).toEqual([])
})

test('opens the signer only on request and keeps hardware-signed events local', async ({ page }) => {
  const traffic = await observeExternalTraffic(page)
  const signer = await useSigner(page)
  await page.goto('./')
  const connect = page.getByRole('button', { name: 'Connect Heartwood' })
  await expect(connect).toBeVisible()
  expect(signer.publicKeyRequests).toEqual([])
  await connect.click()
  await expect(page.getByRole('heading', { name: /the circle/i })).toBeVisible()
  expect(signer.publicKeyRequests).toHaveLength(1)
  await reachVerification(page)
  await page.getByRole('button', { name: 'Sign assertion with Bark' }).click()
  await page.getByRole('button', { name: 'Create verifier attestation' }).click()
  await expect(page.getByText(/verifier attestation saved/i)).toBeVisible()
  await page.getByRole('button', { name: /^continue$/i }).click()
  await page.getByRole('button', { name: 'Reveal identity' }).click()
  await page.getByRole('button', { name: 'Sign disclosure with Bark' }).click()
  await expect(page.getByText(/signed disclosure saved/i)).toBeVisible()
  await page.getByRole('button', { name: 'Recap' }).click()
  await expect(page.getByText('4 events in this session')).toBeVisible()
  expect(signer.signRequests).toEqual([31000, 30382, 1, 31000])
  expect(traffic.sockets).toEqual([])
})
