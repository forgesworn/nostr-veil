import { createRoot } from 'react-dom/client'
import { Research } from './site/Research.js'

document.title = 'Research lab · nostr-veil'
createRoot(document.getElementById('root')!).render(<Research/>)
