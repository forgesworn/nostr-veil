import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

const route = new URLSearchParams(location.search)
if (route.has('research')) {
  void import('./research.js')
} else if (route.has('workshop')) {
  void import('./workshop.js')
} else if (route.has('join')) {
  void import('./joining.js')
} else {
  const root = createRoot(document.getElementById('root')!)
  void import('./App.js').then(({ App }) => root.render(<StrictMode><App /></StrictMode>))
}
