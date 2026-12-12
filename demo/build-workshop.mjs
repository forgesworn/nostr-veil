// An optional single-file copy of the same screen and inline worker for offline use.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { build } from 'vite'

const bundles = await build({
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    lib: { entry: 'src/workshop.tsx', name: 'VeilWorkshop', formats: ['iife'] },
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
const html = template
  .replace('</head>', () => `<style>${css.source}</style></head>`)
  .replace(entry, () => `<script>${js.code.replace(/<\/script/gi, '<\\/script')}</script>`)
await mkdir('dist', { recursive: true })
await writeFile('dist/workshop.html', html)
console.log('Built dist/workshop.html')
