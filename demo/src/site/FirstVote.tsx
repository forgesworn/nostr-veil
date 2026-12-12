import { useEffect, useRef, useState } from 'react'
import BallotWorker from './ballot-worker.ts?worker'
import { question, type PracticeVote } from './practice-vote.js'
import { Emblem, Ring } from './Ring.js'
import { Icon } from './Icons.js'
import './first-vote.css'

const readback = `import { readFileSync } from 'node:fs'
import { createAdvisoryVote, createTrustCircle } from 'nostr-veil'

const { members, motion, tally } =
  JSON.parse(readFileSync('vote.json', 'utf8'))
const vote = createAdvisoryVote(
  motion, createTrustCircle(members), motion.pubkey
)
console.log(vote.verifyTally(tally))`

function Inspection({ vote, close }: { vote: PracticeVote, close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [edited, edit] = useState(false)
  const { result, packet, altered } = vote
  const showing = edited ? altered : packet.tally
  const yes = Number(showing.tags.find(t => t[0] === 'rank')![1])
  const raw = JSON.stringify({ ...packet, tally: showing }, null, 2)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} className="nv-dialog nv-inspection" aria-labelledby="nv-ballot-title"
    onCancel={event => { event.preventDefault(); close() }}
    onClick={event => { if (event.target === event.currentTarget) close() }}>
    <div>
      <div className="nv-dialog-head">
        <span><Icon name="Governance" />Practice vote</span>
        <button onClick={close} aria-label="Close proof"><Icon name="close"/></button>
      </div>
      <h2 id="nv-ballot-title">What can a reader see?</h2>
      <p>Your browser played all the roles. It added one Yes and one No to your vote on making the meetup free.</p>
      <div className="nv-register">
        <div>
          <h3>{packet.members.length} eligible keys</h3>
          <div className="nv-keyring">{packet.members.map((key,i) =>
            <div key={key} title={key}><Emblem index={i}/><code>{key.slice(0,5)}</code></div>)}</div>
        </div>
        <div>
          <h3>{result.turnout} signed votes</h3>
          <div className="nv-slips">{Array.from({length: result.turnout}, (_,i) =>
            <span key={i}>{i < result.ayes ? 'Yes' : 'No'}</span>)}</div>
        </div>
      </div>
      <p>The proof shows the keys and each vote. It leaves out the link between them. People who know how others voted may still work out your choice.</p>
      <div className="nv-proof" data-state={edited ? 'change' : 'original'} role="status">
        <b><Icon name={edited ? 'close':'check'}/>{edited ? 'Proof rejected' : 'Proof verified'}</b>
        <strong>{yes} yes · {result.turnout - yes} no</strong>
        <p>{edited
          ? 'The organiser signed a different total. The three original ballots still add up to ' + result.ayes + ' yes.'
          : 'Three different keys from the ring signed. The organiser’s total matches their votes.'}</p>
      </div>
      <div className="nv-try">
        <button onClick={() => edit(!edited)}>{edited ? 'Restore tally' : 'Change tally'}</button>
        <a href="?join">How did the keys get in? <Icon name="arrow" size={15}/></a>
      </div>
      <details>
        <summary>Verify it yourself</summary>
        <p className="nv-note">The sample has two known votes. Sharing the original total reveals your choice.</p>
        <p className="nv-note">Download the {edited ? 'altered' : 'original'} tally, motion and public keys. Save this code as <code>check.mjs</code> alongside <code>vote.json</code>. Run <code>npm install nostr-veil</code> and then <code>node check.mjs</code>.</p>
        <pre tabIndex={0}>{readback}</pre>
        <p className="nv-note">This checks the sample’s own keys. For a real vote, get the organiser key, motion and roster independently from the group.</p>
        <a href={'data:application/json;charset=utf-8,' + encodeURIComponent(raw)} download="vote.json">Download proof</a>
      </details>
    </div>
  </dialog>
}

export function FirstVote() {
  const [state, set] = useState<'ready' | 'busy' | 'failed' | PracticeVote>('ready')
  const [inspect, show] = useState(false)
  const stop = useRef<() => void>(() => {})
  const controls = useRef<HTMLDivElement>(null)
  const inspectButton = useRef<HTMLButtonElement>(null)
  const moveFocus = useRef(false)
  useEffect(() => () => stop.current(), [])
  useEffect(() => {
    if (moveFocus.current && state !== 'busy' && document.activeElement === document.body) {
      controls.current?.querySelector('button')?.focus({ preventScroll: true })
    }
    if (state !== 'busy') moveFocus.current = false
  }, [state])
  function cast(choice: boolean) {
    moveFocus.current = true
    set('busy')
    let worker: Worker | undefined
    const timer = window.setTimeout(() => finish(null), 30000)
    stop.current = () => {
      clearTimeout(timer)
      if (worker) {
        worker.onmessage = worker.onerror = worker.onmessageerror = null
        worker.terminate()
      }
    }
    function finish(value: PracticeVote | null) {
      stop.current()
      set(value ?? 'failed')
    }
    try {
      worker = new BallotWorker()
      worker.onmessage = ({data}) => finish(data)
      worker.onerror = worker.onmessageerror = () => finish(null)
      worker.postMessage(choice)
    } catch { finish(null) }
  }
  function reset() {
    moveFocus.current = true
    set('ready')
  }
  return <section className="nv-vote" aria-label="Practice vote" data-phase={typeof state === 'string' ? state : 'done'}>
    <Ring verified={typeof state === 'object'}/>
    <div ref={controls} className="nv-dial" aria-live="polite" aria-atomic="true">
      {state === 'ready' ? <>
        <small>Practice vote</small>
        <h2>{question}</h2>
        <div>
          <button onClick={() => cast(true)} aria-label="Vote yes">Yes</button>
          <button onClick={() => cast(false)} aria-label="Vote no">No</button>
        </div>
        <p>Local only · Test keys</p>
      </> : state === 'busy' ? <>
        <small>Signing locally</small>
        <h2>Checking votes…</h2>
      </> : state === 'failed' ? <>
        <p role="alert">Couldn’t verify this round.</p>
        <button onClick={reset}>Reset vote</button>
      </> : <>
        <small><Icon name="check" size={16}/>Proof verified</small>
        <h2>{state.result.ayes} yes · {state.result.noes} no</h2>
        <button ref={inspectButton} onClick={() => show(true)}>Inspect proof <Icon name="arrow" size={16}/></button>
        <button className="nv-again" onClick={reset}>Vote again</button>
      </>}
    </div>
    {inspect && typeof state === 'object' && <Inspection vote={state} close={() => {
      show(false)
      requestAnimationFrame(() => inspectButton.current?.focus({preventScroll:true}))
    }}/>}
  </section>
}
