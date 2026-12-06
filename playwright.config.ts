import { defineConfig } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const baseURL = 'http://127.0.0.1:4317'

export default defineConfig({
  testDir: './test/browser',
  use: { baseURL, channel: process.env.VEIL_DEMO_BROWSER_CHANNEL },
  webServer: {
    command: 'npm run build && npm exec -- vite preview --host 127.0.0.1 --port 4317 --strictPort',
    cwd: fileURLToPath(new URL('./demo', import.meta.url)),
    url: baseURL,
  },
})
