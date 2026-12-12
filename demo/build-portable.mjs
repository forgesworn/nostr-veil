// The offline edition embeds the UI, fonts and executable workers.
// esbuild preserves lazy import boundaries inside a single module, even
// for recipes with top-level await. Only the chosen recipe runs.
import { build } from 'esbuild'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { Script } from 'node:vm'

const options = {
  bundle: true, write: false, platform: 'browser', minify: true, target: 'es2022',
  tsconfig: 'tsconfig.json', define: {
    'process.env.NODE_ENV': '"production"',
    'import.meta.env.MODE': '"portable"',
    'import.meta.env.PROD': 'true',
  },
}

const recipes = {
  name: 'local-recipes',
  setup(context) {
    context.onLoad({ filter: /\/site\/recipes\.ts$/ }, async ({ path }) => {
      const dir = '../../../examples/use-cases/'
      const files = await readdir(resolve(dirname(path), dir))
      const entries = files.filter(file => /^[a-z0-9-]+\.ts$/.test(file)).sort().map(file => {
        const name = JSON.stringify(dir + file)
        return name + ': () => import(' + name + ')'
      })
      if (!entries.length) throw new Error('No offline examples found')
      return { contents: 'export const recipes = {' + entries.join(',') + '}', resolveDir: dirname(path) }
    })
  },
}

const workers = {
  name: 'local-workers',
  setup(context) {
    context.onResolve({ filter: /\.ts\?worker$/ }, args => ({
      path: resolve(args.resolveDir, args.path.split('?')[0]), namespace: 'worker',
    }))
    context.onLoad({ filter: /.*/, namespace: 'worker' }, async ({ path }) => {
      // Compile async imports as lazy ESM initialisers. Chrome rejects a
      // module worker from file://, so require the resulting entry point to
      // parse as a standalone classic script with no imports or exports.
      const { outputFiles } = await build({ ...options, entryPoints: [path], format: 'esm', plugins: [recipes] })
      if (outputFiles.length !== 1) throw new Error('Expected one embedded worker')
      new Script(outputFiles[0].text)
      return { contents: `
        const url = URL.createObjectURL(new Blob([${JSON.stringify(outputFiles[0].text)}], {type:'text/javascript'}))
        export default class extends Worker { constructor() { super(url) } }
      ` }
    })
  },
}

const { outputFiles } = await build({
  ...options, entryPoints: ['src/portable.tsx'], outdir: 'dist', format: 'iife',
  plugins: [workers], loader: { '.woff2': 'dataurl', '.md': 'text' },
})
const js = outputFiles.find(f => f.path.endsWith('.js'))
const css = outputFiles.find(f => f.path.endsWith('.css'))
if (!js || !css || outputFiles.length !== 2) throw new Error('Expected one script and one stylesheet')

const licences = await Promise.all(['inter', 'jetbrains-mono'].map(
  name => readFile('public/use-cases/fonts/' + name + '-OFL.txt', 'utf8')))
licences.push(await readFile('public/research-licences.txt', 'utf8'))
const html = await readFile('index.html', 'utf8')
const entry = '<script type="module" src="/src/main.tsx"></script>'
if (!html.includes(entry)) throw new Error('Missing entry point')
const output = html
  .replace('</head>', () => '<style>' + css.text + '</style></head>')
  .replace(entry, () => '<script>' + js.text.replace(/<\/script/gi, '<\\/script') + '</script>')
  .replace('</body>', () => '<!--\n' + licences.join('\n').replaceAll('-->', '-- >') + '\n--></body>')
await mkdir('dist/use-cases', { recursive: true })
await writeFile('dist/use-cases/veil.html', output)
console.log('Built dist/use-cases/veil.html')
