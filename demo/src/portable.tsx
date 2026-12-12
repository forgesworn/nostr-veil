import { createRoot } from 'react-dom/client'
import { Home } from './site/Home.js'
import { Joining } from './site/Joining.js'
import '../public/use-cases/fonts/atlas-fonts.css'

document.title = 'nostr-veil · Offline edition'
const join = new URLSearchParams(location.search).has('join')
createRoot(document.getElementById('root')!).render(join ? <Joining/> : <main><Home/></main>)
