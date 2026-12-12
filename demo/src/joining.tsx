import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Joining } from './site/Joining.js'

document.title = 'Joining a ring · nostr-veil'
createRoot(document.getElementById('root')!).render(<StrictMode><Joining /></StrictMode>)
