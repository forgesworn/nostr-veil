import { useEffect, useState } from 'react'
import WorkshopWorker from '../workshop-worker.ts?worker&inline'
import type { Sample } from '../../../examples/workshop/simulate.js'
import type {
  ChapterStatus, WorkshopEvidence, WorkshopPlan, WorkshopResult, WorkshopRule,
} from '../../../examples/workshop/verify.js'
import './workshop.css'

const samples: Record<Sample, string> = {
  'west-only': 'West only', short: 'Uneven support', both: 'Separate signers',
  overlap: 'One shared signer', swapped: 'Swapped publishers',
}
const rules = { chapters: 'Chapter thresholds', 'six-keys': 'Six distinct keys' }
const states: Record<ChapterStatus, string> = {
  met: 'Threshold met', missing: 'No result', 'below-threshold': 'Below threshold',
  invalid: 'Rejected', unchecked: 'Unchecked',
}

interface Round {
  closesAt: number
  plan: WorkshopPlan
  evidence: WorkshopEvidence
  result: WorkshopResult
}

function Options<T extends string>({ name, options, value, select }: {
  name: string, options: Record<T, string>, value: T, select: (value: T) => void,
}) {
  return <fieldset className="work-options">
    <legend>{name}</legend>
    {(Object.keys(options) as T[]).map(id => <label key={id}>
      <input type="radio" name={name} checked={id === value} onChange={() => select(id)} />
      {options[id]}
    </label>)}
  </fieldset>
}

function Chapter({ name, status }: { name: string, status?: ChapterStatus }) {
  return <div className="work-chapter" data-state={status}>
    <svg viewBox="0 0 120 120" aria-hidden="true">
      <circle cx="60" cy="60" r="48" fill="none" stroke="currentColor" strokeWidth="1.4"/>
      <circle cx="60" cy="60" r="36" fill="none" stroke="currentColor" strokeDasharray="1 5"/>
      {Array.from({ length: 8 }, (_, i) =>
        <circle key={i} cx="60" cy="12" r="5" fill="currentColor" transform={`rotate(${45 * i} 60 60)`}/>)}
      <text x="60" y="71" textAnchor="middle" fontSize="34" fill="currentColor">{name[0]}</text>
    </svg>
    <h3>{name}</h3>
    <span>{status ? states[status] : 'Checking…'}</span>
  </div>
}

function verdict({ decision, distinctKeys }: WorkshopResult): [string, string] {
  switch (decision) {
    case 'waiting': return ['Waiting for East', 'West met its threshold. East has supplied no result.']
    case 'below-threshold': return ['East fell short', 'Extra support in West cannot make up for a shortfall in East.']
    case 'too-few-keys': return [`Only ${distinctKeys} distinct keys`, 'Both chapters met their thresholds. A key that signed in both counts once towards six.']
    case 'approved': return distinctKeys === undefined
      ? ['Both chapters agreed', 'Each chapter met its threshold. This rule makes no claim about the total number of keys.']
      : [`${distinctKeys} distinct keys confirmed`, 'Both chapters met their thresholds and the combined count passed.']
    case 'invalid': return ['Results rejected', 'The publishers signed for the wrong chapters. Neither result can be used.']
    case 'not-open': return ['Round pending', 'The proposal is not open yet.']
    case 'expired': return ['Round closed', 'The five-minute window ended. Start a new round to collect fresh signatures.']
  }
}

function download(value: unknown) {
  return 'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(value, null, 2))
}

function Evidence({ plan, evidence }: Round) {
  return <details className="work-evidence">
    <summary>Check the evidence</summary>
    <p>Proposal ID</p>
    <code>{evidence.proposal.id}</code>
    <p>Anyone reading these proofs can see the rosters, signature counts and key images.
      Matching public keys can reveal roster overlap under either rule.</p>
    <div>
      <a download="workshop-plan.json" href={download(plan)}>Download plan</a>
      <a download="workshop-events.json" href={download(evidence)}>Download events</a>
    </div>
    <p>Check the files locally from the repository root before the deadline. For a real decision,
      obtain the plan separately from the people who agreed the terms.</p>
    <code>npx tsx examples/workshop/check.ts workshop-plan.json workshop-events.json</code>
  </details>
}

function Check({ rule, sample }: { rule: WorkshopRule, sample: Sample }) {
  const [round, setRound] = useState<Round>()
  const [failed, setFailed] = useState(false)
  const [expired, setExpired] = useState(false)
  useEffect(() => {
    const opensAt = Math.floor(Date.now() / 1000)
    let worker: Worker | undefined
    function stop() {
      clearTimeout(timeout)
      if (!worker) return
      worker.onmessage = worker.onmessageerror = worker.onerror = null
      worker.terminate()
      worker = undefined
    }
    function fail() { stop(); setFailed(true) }
    const timeout = window.setTimeout(fail, 30_000)
    try {
      worker = new WorkshopWorker()
      worker.onmessage = ({ data }: MessageEvent<Round>) => {
        stop()
        setExpired(Date.now() >= data.closesAt * 1000)
        setRound(data)
      }
      worker.onerror = worker.onmessageerror = fail
      worker.postMessage({ rule, sample, opensAt })
    } catch { fail() }
    return stop
  }, [rule, sample])

  // The signed deadline is also checked by every independent verification.
  const closesAt = round?.closesAt
  useEffect(() => {
    if (!closesAt) return
    const close = () => { if (Date.now() >= closesAt * 1000) setExpired(true) }
    const timer = window.setTimeout(close, Math.max(0, closesAt * 1000 - Date.now()))
    document.addEventListener('visibilitychange', close)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', close) }
  }, [closesAt])

  const result = expired ? { decision: 'expired', west: 'unchecked', east: 'unchecked' } as const : round?.result
  const [title, explanation] = failed ? ['Check failed', 'Start a new round to try again.']
    : result ? verdict(result) : ['Checking signatures…', 'Generating fresh keys and verifying the proposal on this device.']
  const tone = failed || result?.decision === 'invalid' ? 'negative'
    : result?.decision === 'approved' ? 'positive' : result ? 'hold' : 'pending'

  return <section className="work-result" aria-label="Verification">
    <div className="work-caption"><strong>Joint workshop</strong>
      {closesAt && !expired && <span>Closes at {new Date(closesAt * 1000).toLocaleTimeString()}</span>}
    </div>
    <div className="work-chart">
      <Chapter name="West" status={failed ? 'unchecked' : result?.west} />
      <div className="work-join" aria-hidden="true"><span>&amp;</span></div>
      <Chapter name="East" status={failed ? 'unchecked' : result?.east} />
    </div>
    <div className="work-verdict" role="status" aria-atomic="true" data-tone={tone}>
      <h2>{title}</h2>
      <p>{explanation}</p>
    </div>
    {round && <Evidence {...round} />}
  </section>
}

export function Workshop() {
  const [rule, setRule] = useState<WorkshopRule>('chapters')
  const [sample, setSample] = useState<Sample>('west-only')
  const [sequence, setSequence] = useState(0)
  return <main className="workshop">
    <nav>{location.protocol === 'file:' ? <strong>Veil</strong> : <a href="./">← Veil demo</a>}<span>Local simulation</span></nav>
    <h1>Can the workshop go ahead?</h1>
    <p>West and East want to run a joint bicycle repair workshop at the community centre.
      Each chapter needs support from at least three enrolled keys.</p>
    <div className="work-layout">
      <section className="work-controls" aria-label="Simulation choices">
        <Options name="Approval rule" options={rules} value={rule} select={setRule} />
        <p>{rule === 'chapters'
          ? 'Check each chapter separately. A member can support both.'
          : 'Also require six different keys in total. A shared scope reveals repeat signing across chapters.'}</p>
        <Options name="Example" options={samples} value={sample} select={setSample} />
        <button onClick={() => setSequence(n => n + 1)}>New round</button>
      </section>
      <Check key={`${rule}-${sample}-${sequence}`} rule={rule} sample={sample} />
    </div>
    <footer>
      Each change starts a fresh five-minute proposal. Both rosters contain eight keys and share three.
      The rings show membership, never which keys signed. All keys are synthetic. Nothing is sent to a relay.
      {import.meta.env.PROD && location.protocol !== 'file:' && <div className="work-downloads">
        <a href="./use-cases/workshop.html" download="workshop.html">Download the offline workshop</a>
        <p>Would a signed report from each chair be enough? Compare reports and member proofs in a ten-minute trial.
          Give both readers copies of the same download so they see identical proposals.</p>
        <a href="./use-cases/workshop-trial.html" download="workshop-trial.html">Download the two-reader trial</a>
      </div>}
    </footer>
  </main>
}
