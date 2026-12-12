// Single-file offline copies. The comparison gets the same three signed
// proposals on both readers' devices when they open copies of one build.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { build } from 'vite'

const trial = process.argv.includes('--trial')
const screen = trial ? 'workshop-trial' : process.argv.includes('--joining') ? 'joining' : 'workshop'
const bundles = await build({
  // A downloaded file has an opaque origin. Use a classic inline worker
  // here even though the website loads the examples as ES modules.
  worker: { format: 'iife' },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    lib: { entry: `src/${screen}.tsx`, name: 'VeilWorkshop', formats: ['iife'] },
    write: false,
  },
})
const files = [bundles].flat().flatMap(bundle => bundle.output)
const js = files.find(file => file.type === 'chunk')
const css = files.find(file => file.fileName.endsWith('.css'))
if (!js || !css || files.length !== 2 || js.imports.length || js.dynamicImports.length) {
  throw new Error('Expected one self-contained script and stylesheet')
}
const template = await readFile('index.html', 'utf8')
const entry = '<script type="module" src="/src/main.tsx"></script>'
if (!template.includes(entry)) throw new Error('Missing demo entry point')
let cases = ''
if (trial) {
  const { makeComparison } = await import('../examples/workshop/simulate.ts')
  const packets = ['west-only', 'both', 'short'].map((sample, index) =>
    makeComparison(sample, Date.UTC(2026, 0, 15 + index, 12) / 1000))
  cases = `<script type="application/json" id="cases">${JSON.stringify(packets).replaceAll('<', '\\u003c')}</script>`
}
const html = template
  .replace('</head>', () => `<style>${css.source}</style></head>`)
  .replace(entry, () => `${cases}<script>${js.code.replace(/<\/script/gi, '<\\/script')}</script>`)
// The demo host serves standalone HTML under the use-case atlas.
const output = `dist/use-cases/${screen}.html`
await mkdir('dist/use-cases', { recursive: true })
await writeFile(output, html)
console.log(`Built ${output}`)
