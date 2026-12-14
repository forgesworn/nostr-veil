import { useEffect, useRef, useState } from 'react'
import { relatedDestination, type Example } from './catalogue.js'
import type { Run } from './example-worker.js'
import ExampleWorker from './example-worker.ts?worker'
import { colours, Icon } from './Icons.js'
import { destinationLink, github, portable, site } from './links.js'

function Outcome({ example, run }: { example: Example, run: Run }) {
  const [mode, setMode] = useState<'original' | 'more' | 'change'>('original')
  const changed = mode === 'change'
  const events = changed ? run.changed : run.events
  const extra = mode === 'more'
  const title = changed ? run.rejected ? 'Proof rejected' : 'Change undetected'
    : extra ? 'Threshold missed' : 'Proof verified'
  const explanation = changed
    ? `The first published value changed from ${run.values[0]} to ${run.edited}. ` +
      (run.rejected ? 'The signatures still describe the original result.' : 'This check did not reject the edited value.')
    : extra ? `The signatures are valid. Your new rule requires ${run.keys + 1} distinct keys, but only ${run.keys} signed.`
    : example.meaning
  const value = changed ? [run.edited, ...run.values.slice(1)] : run.values
  const vote = example.slug === 'anonymous-group-decisions'
  const result = vote && !changed
    ? `${value[0]} yes · ${run.keys - Number(value[0])} no` : value.join(' / ')
  const raw = JSON.stringify(events.length === 1 ? events[0] : events, null, 2)
  return <>
    <div className="nv-proof" data-state={mode} role="status">
      <b><Icon name={mode === 'original' ? 'check' : 'close'} size={19} />{title}</b>
      <dl>
        <div><dt>{vote ? 'Votes' : (run.method === 'median' ? 'Median' : 'Sum') + (events.length > 1 ? ' per circle' : '')}</dt><dd>{result}</dd></div>
        <div><dt>Distinct keys</dt><dd>{run.keys}</dd></div>
        <div><dt>Signatures</dt><dd>{run.signatures}</dd></div>
      </dl>
      <p>{explanation}</p>
    </div>
    <div className="nv-try">
      <button type="button" aria-pressed={extra} onClick={() => setMode('more')}>Require one more key</button>
      <button type="button" aria-pressed={changed} onClick={() => setMode('change')}>Change published result</button>
      {mode !== 'original' && <button type="button" onClick={() => setMode('original')}>Restore original</button>}
    </div>
    <p className="nv-note">The proof exposes the roster and individual values. {run.members === run.keys
      ? 'All roster keys signed here, so participation is visible.'
      : `There are ${run.members} keys on the roster${events.length > 1 ? 's combined' : ''}. A key count alone cannot tell you how many people took part.`}</p>
    <details>
      <summary>Inspect {changed ? 'edited' : 'original'} event data · kind {events[0].kind}</summary>
      <pre tabIndex={0}>{raw}</pre>
      <a href={'data:application/json;charset=utf-8,' + encodeURIComponent(raw)}
        download={example.slug + (changed ? '-edited' : '') + '.json'}>Download JSON</a>
    </details>
  </>
}

type Browse = { current: number, total: number, step: (direction: number) => void }

export function ExampleDialog({ example, close, browse }: { example: Example, close: () => void, browse?: Browse }) {
  const related = relatedDestination(example.slug)
  const dialog = useRef<HTMLDialogElement>(null)
  const [round, setRound] = useState(0)
  const [run, setRun] = useState<Run | null>()
  const [share, setShare] = useState(false)
  const link = useRef<HTMLInputElement>(null)
  useEffect(() => { if (share) link.current?.select() }, [share])
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  useEffect(() => {
    let worker: Worker | undefined
    const timer = window.setTimeout(() => finish(null), 30000)
    function stop() {
      clearTimeout(timer)
      if (worker) {
        worker.onmessage = worker.onerror = worker.onmessageerror = null
        worker.terminate()
      }
    }
    function finish(value: Run | null) {
      stop()
      setRun(value)
    }
    try {
      worker = new ExampleWorker()
      worker.onmessage = ({ data }) => finish(data)
      worker.onerror = worker.onmessageerror = () => finish(null)
      worker.postMessage(example.slug)
    } catch { finish(null) }
    return stop
  }, [example, round])

  return <dialog ref={dialog} className="nv-dialog" aria-labelledby="nv-title"
    onCancel={event => { event.preventDefault(); close() }}
    onClick={event => { if (event.target === event.currentTarget) close() }}>
    <div>
      <div className="nv-dialog-head">
        <span style={{ color: colours[example.topic] }}><Icon name={example.topic} />{example.topic}</span>
        {browse && <div className="nv-browse">
          <button aria-label="Previous example" onClick={() => browse.step(-1)}><Icon name="arrow" size={17}/></button>
          <span>{browse.current + 1} / {browse.total}</span>
          <button aria-label="Next example" onClick={() => browse.step(1)}><Icon name="arrow" size={17}/></button>
        </div>}
        <button aria-label="Close example" onClick={close}><Icon name="close" /></button>
      </div>
      <h2 id="nv-title">{example.title}</h2>
      <p>{example.prompt}</p>
      <p className="nv-note">Checked on your device with public test keys and a fixed example time.</p>
      {run ? <Outcome run={run} example={example} /> : run === null
        ? <p role="alert">Couldn’t finish verification. Check that the example loaded and try again.</p>
        : <p role="status" className="nv-progress">Creating and checking signatures…</p>}
      {related && <p className="nv-note">{related.stage} · <a href={destinationLink(related.href).href}>
        {related.title}{destinationLink(related.href).online && ' (online)'} <Icon name="arrow" size={14}/>
      </a></p>}
      <div className="nv-dialog-links">
        <button disabled={run === undefined} onClick={() => { setRun(undefined); setRound(n => n + 1) }}>
          {run === null ? 'Try again' : 'Run again'}</button>
        <a href={`${site}use-cases/${example.slug}/`} rel="noreferrer">Read the guide</a>
        <a href={`${github}/blob/main/examples/use-cases/${example.slug}.ts`} rel="noreferrer" target="_blank">Source code <Icon name="external" size={14}/></a>
        <button aria-expanded={share} onClick={() => setShare(!share)}>Share example</button>
      </div>
      {share && <label className="nv-share">Copy this link to run the same example
        <input ref={link} readOnly aria-label="Example link" value={(portable ? site : location.origin + location.pathname) + location.hash} onClick={event => event.currentTarget.select()}/>
      </label>}
    </div>
  </dialog>
}
