import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Workshop } from './screens/Workshop.js'

document.title = 'Joint workshop · Veil'
createRoot(document.getElementById('root')!).render(<StrictMode><Workshop /></StrictMode>)
