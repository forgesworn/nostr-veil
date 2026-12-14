import { useEffect, useRef, useState } from 'react'
import type { Progress } from './collective-requests.js'
import { Icon } from './Icons.js'
import { choices, type Choice, type Action } from './requests.js'
import RequestsWorker from './requests-worker.ts?worker'
import './requests.css'

const release = 'https://github.com/forgesworn/kithmoot/releases/tag/veil-collective-requests-v0.1.1'
const reply = {
  recap: 'The host can write a recap. The request gives no permission to record or transcribe.',
  break: 'The host can offer a five-minute break. The call keeps going.',
  ballot: 'The host can arrange a secret ballot. No vote has started.',
  'follow-up': 'The host can suggest a time. No meeting has been booked.',
}

// Each seal represents a distinct signature. Positions never identify members.
function Seals({ count, target }: { count: number, target: number }) {
  return <svg className="rq-seals" aria-hidden="true" viewBox="0 0 440 72" fill="none">
    {Array.from({ length: 13 }, (_, i) => {
      const y = 11 + i * 4
      return <path key={i} d={`M0 ${y} C80 ${y}, 88 ${72-y}, 152 36 S270 ${y}, 307 36 S380 ${72-y}, 440 ${y}`}
        stroke="currentColor" opacity=".25" strokeWidth=".75"/>
    })}
    {Array.from({ length: target }, (_, i) =>
      <g key={i} transform={`translate(${220 + (i - (target-1)/2) * 77} 36)`} data-lit={i < count}>
        <circle r="27" fill="#121422" stroke="currentColor" strokeDasharray={i < count ? undefined : '3 4'}/>
        {i < count ? <g className="rq-mark">
          {Array.from({ length: 12 }, (_, n) =>
            <ellipse key={n} rx="10" ry="21" transform={`rotate(${n*15})`} stroke="currentColor" strokeWidth=".85"/>)}
          <circle r="5" fill="currentColor"/>
        </g> : <circle r="3" fill="currentColor"/>}
      </g>)}
  </svg>
}

function Challenges({ checks }: { checks: NonNullable<Progress['comparisons']> }) {
  const [mode, select] = useState<'wrongRequest' | 'afterClose'>()
  return <div className="rq-challenges">
    <div className="nv-try">
      <button aria-pressed={mode === 'wrongRequest'} onClick={() => select('wrongRequest')}>
        Check as a {checks.other === 'break' ? 'break' : 'recap'}
      </button>
      <button aria-pressed={mode === 'afterClose'} onClick={() => select('afterClose')}>Check after close</button>
    </div>
    <p aria-live="polite">{mode && (checks[mode] ? 'Unexpected acceptance. Discard this round.' :
      mode === 'wrongRequest' ? 'Different request rejected. The signatures cover only the original choice.'
        : 'Expired request rejected. The host can only act within the five-minute window.')}</p>
  </div>
}

function Evidence({ packet, id }: { packet: NonNullable<Progress['packet']>, id: Action }) {
  const json = JSON.stringify(packet, null, 2)
  return <details>
    <summary>View signed evidence</summary>
    <p>The host signed the four choices. The operator signed this result. Veil checked the request, the eight eligible keys and one signature per supporting key. All keys are synthetic.</p>
    <a href={'data:application/json;charset=utf-8,' + encodeURIComponent(json)} download={'veil-' + id + '.json'}>
      Download evidence <Icon name="download" size={16}/>
    </a>
    <pre tabIndex={0}>{json}</pre>
  </details>
}

export function CollectiveRequests() {
  const [choice, choose] = useState<Choice>(choices[0])
  const [results, update] = useState<Partial<Record<Action, Progress>>>({})
  const [state, set] = useState<'ready' | 'busy' | 'failed'>('ready')
  const worker = useRef<Worker | null>(null)
  const timer = useRef<number>(undefined)
  const { id, target } = choice
  const { count = 0, duplicate, packet, comparisons } = results[id] ?? {}
  const busy = state === 'busy'

  function stop() {
    clearTimeout(timer.current)
    worker.current?.terminate()
    worker.current = null
  }
  useEffect(() => stop, [])

  function reset(failed: boolean) {
    stop()
    update({})
    set(failed ? 'failed' : 'ready')
  }

  function submit(repeat: boolean) {
    if (busy || packet) return
    set('busy')
    try {
      const current = worker.current ??= new RequestsWorker()
      function fail() { if (current === worker.current) reset(true) }
      timer.current = window.setTimeout(fail, 30000)
      current.onerror = current.onmessageerror = fail
      current.onmessage = ({ data }: MessageEvent<Progress | null>) => {
        if (worker.current !== current) return
        if (!data) return fail()
        clearTimeout(timer.current)
        update(previous => ({ ...previous, [id]: data }))
        set('ready')
      }
      current.postMessage({ action: id, repeat })
    } catch { reset(true) }
  }

  return <section id="requests" className="nv-wrap nv-requests" aria-label="KithMoot collective requests">
    <div className="rq-story">
      <small>Veil in action <span>Working pilot</span></small>
      <h2>Who wants to <em>ask first?</em></h2>
      <p>The meeting is moving fast. You’d like a written recap. In KithMoot, three of eight enrolled keys can ask together without putting names on the request.</p>
      <p>Add one test key at a time. Switch requests or try the same key twice. Only this simulation shows you the count as it grows.</p>
      <div className="rq-privacy">
        <h3>Who can see the first request?</h3>
        <p>The operator sees it and may also be the host. Ticket holders see the roster and completed proofs. One person can hold several keys.</p>
        <a href={release} rel="noreferrer">KithMoot pilot 0.1.1 · Test use only <Icon name="external" size={15}/></a>
      </div>
    </div>
    <article className="rq-desk">
      <header><h3>Collective requests</h3><button onClick={() => reset(false)}>New round</button></header>
      <div className="rq-pick" role="group" aria-label="Choose a request">
        {choices.map(item => <button key={item.id} aria-pressed={id === item.id} disabled={busy}
          onClick={() => choose(item)}>{item.title}</button>)}
      </div>
      <p className="rq-question">{choice.statement}</p>
      <Seals count={count} target={target}/>
      {state === 'failed' ? <p role="alert">Couldn’t verify this round. Choose New round to try again.</p> : <>
        <div role="status" aria-atomic="true">
          {busy ? 'Checking signatures…' : <>{duplicate && 'Already counted · '}{count} of {target} signatures</>}
        </div>
        {!packet && <div className="rq-controls">
          <button aria-disabled={busy} onClick={() => submit(false)}>{count ? 'Add another key' : 'Count me in'} <Icon name="arrow" size={16}/></button>
          {count > 0 && <button aria-disabled={busy} onClick={() => submit(true)}>Try the first key again</button>}
        </div>}
        <div className="rq-host" data-ready={!!packet} aria-live="polite">
          <small>Host panel</small>
          {packet ? <><strong><Icon name="check" size={18}/> Verified request</strong><p>{reply[id]}</p></>
            : <p>No prompt yet. Each request needs its own support.</p>}
        </div>
        {packet && comparisons && <div key={id}>
          <Challenges checks={comparisons}/>
          <Evidence packet={packet} id={id}/>
        </div>}
      </>}
      <p className="rq-note">Local simulation · Five-minute window with the clock paused. Nothing is sent.</p>
    </article>
  </section>
}
