import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

if (new URLSearchParams(location.search).has('workshop')) {
  void import('./workshop.js')
} else {
  const root = createRoot(document.getElementById('root')!)
  void import('./App.js').then(({ App }) => root.render(<StrictMode><App /></StrictMode>))
}
