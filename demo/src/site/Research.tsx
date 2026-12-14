import { useEffect, useState } from 'react'
import { ClubWalk } from './ClubWalk.js'
import { Brand, Icon } from './Icons.js'
import { github, portable } from './links.js'
import { labs, scenarios, type Exercise, type Scenario } from './research-results.js'
import type { ResearchRun } from './research-worker.js'
import ResearchWorker from './research-worker.ts?worker'
import roadmap from '../../../docs/research/README.md?raw'
import inclusion from '../../../docs/research/inclusion.md?raw'
import blind from '../../../docs/research/blind.md?raw'
import hidden from '../../../docs/research/hidden.md?raw'
import roster from '../../../docs/research/roster.md?raw'
import confidential from '../../../docs/research/confidential.md?raw'
import scale from '../../../docs/research/scale.md?raw'
import review from '../../../docs/research/review.md?raw'
import './home.css'
import './research.css'

// Keep the notes readable away from the repo. Source links still open online.
const guide = [roadmap, inclusion, blind, hidden, roster, confidential, scale, review].join('\n---\n\n')
  .replace(/\]\((\.[^)]+)\)/g, (_, path) => '](' + new URL(path, github + '/blob/main/docs/research/').href + ')')

const phases = [
  ['Verifiable inclusion', 'Research prototype', 'A meeting organiser can leave out an accepted vote. Try the receipt check above. Two simulated collectors can agree on the total while holding different ballots. Compare both signed closing records or challenge an omission with a receipt. The guide also walks through a two-collector rehearsal on disk.'],
  ['Private membership', 'Research prototype', 'Separate ticket checks from enrolment. Walk through invitation, recovery and appeal at two doors without showing either a member number. Compare an issuer’s promise with a proof against a fixed roster, then try adding a late guest.'],
  ['Confidential contributions', 'Research prototype', 'Open an encrypted count with two trustees. Each checks that the witnessed ballots came from eligible keys and contain only an allowed choice. Check both signed witness records before agreeing a closing set. Independent review remains open.'],
  ['Repeat participation', 'Open question', 'Give each member three questions per meeting without linking them. Then try private attendance records, reputation and delegation. A fourth question must fail even if two rooms receive it at once.'],
  ['Larger groups', 'Research prototype', 'Time 2,048 individual checks. A reader missing one packet withholds the count. Compare a second group where nine members prove participation without showing a roster.'],
]

function selected(): Exercise {
  const value = new URLSearchParams(location.search).get('research')
  return value && Object.hasOwn(labs, value) ? value as Exercise : 'reader'
}

// A woven line for each possible route through the aperture.
function Weave() {
  return <svg className="lab-weave" aria-hidden="true" viewBox="0 0 520 220" fill="none">
    <defs>
      <linearGradient id="lab-ink" x1="0" x2="1">
        <stop stopColor="#aa90ff" stopOpacity="0"/><stop offset=".24" stopColor="#ac87ff"/>
        <stop offset=".52" stopColor="#e7d5ff"/><stop offset=".76" stopColor="#73d8fe"/>
        <stop offset="1" stopColor="#6bf7d4" stopOpacity="0"/>
      </linearGradient>
    </defs>
    <g stroke="url(#lab-ink)" strokeWidth=".8">
      {Array.from({ length: 92 }, (_, i) => {
        const a = i * Math.PI / 46
        const x = 68 * Math.sin(a), y = 80 * Math.cos(a)
        return <path key={i} opacity={.52 + .32 * Math.cos(a)} d={
          'M0 ' + (118 + y * .95) + ' C170 ' + (146 + x) + ' 200 ' + (84 - y) + ' 272 ' + (110 + x)
          + ' S390 ' + (140 + y) + ' 520 ' + (96 - y * .9)
        }/>
      })}
    </g>
  </svg>
}

function Findings({ result }: {result: { data: ResearchRun, views: Scenario[] }}) {
  const [index, choose] = useState(0)
  const active = result.views[index]
  const json = JSON.stringify(result.data.report, null, 2)
  return <>
    <div className="lab-options" role="group" aria-label="Compare scenarios">
      {result.views.map(({ action }, i) => <button key={action} aria-pressed={i === index} onClick={() => choose(i)}>
        <span aria-hidden="true"/>{action}
      </button>)}
    </div>
    <div className="lab-result" role="status" aria-atomic="true" data-warning={active.warning}>
      <div><Icon name={active.warning ? 'close' : 'check'}/><h3>{active.title}</h3></div>
      <p>{active.summary}</p>
      <dl>{active.facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </div>
    <details className="lab-report">
      <summary>Inspect the evidence</summary>
      <p>{result.data.id === 'reader' ? 'Signed test events and reader checks. The four results are alternatives. Nothing was published.'
        : 'This local report contains measurements and check outcomes. It cannot serve as a credential or an independently verifiable proof.'}</p>
      <a href={'data:application/json;charset=utf-8,' + encodeURIComponent(json)} download={'veil-' + result.data.id + '.json'}>
        Save JSON <Icon name="download" size={16}/>
      </a>
      <pre tabIndex={0}>{json}</pre>
    </details>
  </>
}

function Experiment({ id }: {id: Exercise}) {
  const lab = labs[id]
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ data: ResearchRun, views: Scenario[] } | null>()
  useEffect(() => {
    let worker: Worker | undefined
    const timer = window.setTimeout(fail, id === 'scale' ? 90000 : 30000)
    function stop() {
      clearTimeout(timer)
      if (worker) {
        worker.onmessage = worker.onmessageerror = worker.onerror = null
        worker.terminate()
      }
    }
    function fail() { stop(); setResult(null) }
    try {
      worker = new ResearchWorker()
      worker.onerror = worker.onmessageerror = fail
      worker.onmessage = ({ data }: MessageEvent<ResearchRun | null>) => {
        stop()
        if (data?.id !== id) return fail()
        try { setResult({ data, views: scenarios(data) }) }
        catch { fail() }
      }
      worker.postMessage(id)
    } catch { fail() }
    return stop
  }, [id, attempt])
  function retry() {
    setResult(undefined)
    setAttempt(n => n + 1)
  }
  return <><article className="lab-desk">
    <div className="lab-question">
      <small>{lab.stage}</small>
      <h2>{lab.question}</h2>
      <p>{lab.intro}</p>
      {result?.data.id === 'roster' && <a className="walk-link" href="#journey">Walk through a membership <Icon name="down" size={16}/></a>}
    </div>
    <div className="lab-board">
      {result ? <Findings result={result}/> : result === null
        ? <div role="alert">Couldn’t run the checks. Use a current browser with Web Crypto on HTTPS, localhost or the offline file.
          <button onClick={retry}>Try again</button></div>
        : <div className="lab-busy" role="status">{id === 'scale' ? 'Checking 2,048 signatures on this device…'
          : id === 'roster' ? 'Checking the roster and both doors…' : 'Creating test keys and checking signatures…'}</div>}
    </div>
    <div className="lab-limit">
      <h3>{['hidden', 'roster', 'confidential', 'scale'].includes(id) ? 'What stays private' : 'What NIP-85 carries'}</h3>
      <p>{lab.boundary}</p>
      <div>
        {id === 'scale' && <a href={github + '/blob/main/docs/research/scale.md#reproduce-the-measurements'}>
          Read the phone measurements <Icon name="external" size={15}/>
        </a>}
        <a href={github + '/blob/main/examples/research/' + id + '.ts'}>Source <Icon name="external" size={15}/></a>
        {result && <button onClick={retry}>{id === 'roster' || id === 'scale' ? 'Verify again' : 'Run with fresh keys'}</button>}
      </div>
    </div>
  </article>
  {result?.data.id === 'roster' && <ClubWalk report={result.data.report}/>}</>
}

export function Research() {
  const [id, setId] = useState(selected)
  useEffect(() => {
    const navigate = () => setId(selected())
    window.addEventListener('popstate', navigate)
    if (location.hash === '#roadmap') document.getElementById('roadmap')?.scrollIntoView()
    return () => window.removeEventListener('popstate', navigate)
  }, [])
  function choose(next: Exercise) {
    if (next === id) return
    history.pushState(null, '', '?research=' + next)
    setId(next)
  }
  return <div className="nv nv-lab">
    {!portable && <link rel="stylesheet" href="./use-cases/fonts/atlas-fonts.css" />}
    <header className="nv-wrap nv-nav">
      <Brand/>
      <div className="lab-links">
        <a href="#roadmap">Roadmap</a>
        <a href={portable ? '?#examples' : './#examples'}>Examples <Icon name="arrow" size={16}/></a>
      </div>
    </header>
    <main className="nv-wrap">
      <section className="lab-intro">
        <Weave/>
        <small>Research lab</small>
        <h1>How far can a <em>proof</em> go?</h1>
        <p>Try a supported NIP-85 rating and six research prototypes. Every check uses synthetic data in your browser.</p>
      </section>
      <div className="lab-tabs" role="group" aria-label="Choose an exercise">
        {(Object.keys(labs) as Exercise[]).map(key => <button key={key} onClick={() => choose(key)} aria-pressed={id === key}>
          <Icon name={({ reader: 'Publishing', inclusion: 'Governance', blind: 'Identity', hidden: 'Alerts', roster: 'Identity', confidential: 'Governance', scale: 'Research' } as const)[key]} size={18}/>
          {labs[key].title}
        </button>)}
      </div>
      <Experiment id={id} key={id}/>
      <section id="roadmap" className="lab-road">
        <div>
          <small>Capability roadmap</small>
          <h2>What comes next?</h2>
          <p>The prototypes run here and in the source examples. They await independent review before use with real members or ballots. Open questions still need a working design.</p>
          <a href={github + '/blob/main/docs/research/README.md'}>Read the full roadmap <Icon name="external" size={15}/></a>
          <a href={github + '/blob/main/docs/research/review.md'}>What still needs review <Icon name="external" size={15}/></a>
          <a download="veil-research.md" href={'data:text/markdown;charset=utf-8,' + encodeURIComponent(guide)}>
            Save research guide <Icon name="download" size={15}/>
          </a>
        </div>
        <div>{phases.map(([title, status, more], i) => <details key={title}>
          <summary><span>0{i + 1}</span><strong>{title}</strong><em>{status}</em><Icon name="down" size={17}/></summary>
          <p>{more}</p>
        </details>)}</div>
      </section>
    </main>
    <footer className="nv-wrap"><Brand/><a href="?join">Joining a ring</a>
      <a href="https://github.com/nostr-protocol/nips/blob/master/85.md">NIP-85</a>
      {!portable && <a href="./research-licences.txt">Licences</a>}
      {portable && <span>Offline edition · Guides and source open online</span>}
    </footer>
  </div>
}
