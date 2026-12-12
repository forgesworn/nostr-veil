import { createRoot } from 'react-dom/client'
import { Research } from './site/Research.js'
import { Home } from './site/Home.js'
import { Joining } from './site/Joining.js'
import '../public/use-cases/fonts/atlas-fonts.css'

document.title = 'nostr-veil · Offline edition'
const route = new URLSearchParams(location.search)
createRoot(document.getElementById('root')!).render(
  route.has('research') ? <Research/> : route.has('join') ? <Joining/> : <main><Home/></main>
)
