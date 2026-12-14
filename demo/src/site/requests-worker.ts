import { openWindow } from './collective-requests.js'
import type { Action } from './requests.js'

// Freeze the exercise clock within the five-minute window so there is no
// time pressure. Ending a round in the UI discards this entire worker.
const start = Math.floor(Date.now() / 1000)
const round = openWindow(start)
self.onmessage = ({ data }: MessageEvent<{ action: Action, repeat: boolean }>) => {
  try {
    self.postMessage(round.submit(data.action, data.repeat, start))
  } catch {
    self.postMessage(null)
  }
}
