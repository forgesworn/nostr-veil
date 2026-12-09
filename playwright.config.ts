import { defineConfig } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const localURL = 'http://127.0.0.1:4317'
const deploymentURL = process.env.VEIL_DEMO_BASE_URL
const baseURL = deploymentURL ? `${deploymentURL.replace(/\/+$/, '')}/` : localURL

export default defineConfig({
  testDir: './test/browser',
  use: { baseURL, channel: process.env.VEIL_DEMO_BROWSER_CHANNEL },
  webServer: deploymentURL ? undefined : {
    command: 'npm run build && npm exec -- vite preview --host 127.0.0.1 --port 4317 --strictPort',
    cwd: fileURLToPath(new URL('./demo', import.meta.url)),
    url: localURL,
  },
})
