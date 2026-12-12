import { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { reviewCase, schedule, type Reader, type TrialCase } from '../../examples/workshop/compare.js'
import './screens/workshop.css'
import './workshop-trial.css'

const packets: TrialCase[] = JSON.parse(document.getElementById('cases')!.textContent!)
const methods = { reports: 'Signed chair reports', proofs: 'Member proofs' }
const finding = {
  met: 'Threshold met', missing: 'No result', 'below-threshold': 'Below threshold',
  invalid: 'Could not verify', unchecked: 'Unchecked',
}
const choices = ['Schedule the workshop', 'Request the missing result', 'Do not schedule', 'Unsure', 'Skip']
const preferences = ['Signed chair reports', 'Member proofs', 'Either method', 'Neither method', 'Unsure', 'Skip']

function Question({ title, answers, onAnswer, last }: {
  title: string, answers: string[], onAnswer: (answer: string) => void, last?: boolean,
}) {
  const [selected, select] = useState('')
  return <form autoComplete="off" onSubmit={event => { event.preventDefault(); if (selected) onAnswer(selected) }}>
    <fieldset className="work-options">
      <legend>{title}</legend>
      {answers.map(answer => <label key={answer}>
        <input type="radio" name="choice" checked={selected === answer} onChange={() => select(answer)} />
        {answer}
      </label>)}
    </fieldset>
    <button disabled={!selected}>{last ? 'Review my answers' : 'Continue'}</button>
  </form>
}

function Exercise({ reader }: { reader: Reader }) {
  const [answers, setAnswers] = useState<string[]>([])
  const current = answers.length
  const order = schedule(reader)
  const item = order[current]
  const packet = item && packets[item.index]
  const result = useMemo(() => item && reviewCase(packet, item.method), [packet, item?.method])
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [current])
  const record = (answer: string) => setAnswers([...answers, answer])

  if (current === order.length) return <>
    <h1 ref={heading} tabIndex={-1}>Which would you use?</h1>
    <p>Imagine a real decision with another group. Consider the work of issuing keys,
      trusting the chairs and sharing evidence.</p>
    <section className="work-controls">
      <Question key={current} title="I would use" answers={preferences} onAnswer={record} last />
    </section>
  </>

  if (current > order.length) return <>
    <h1 ref={heading} tabIndex={-1}>Your private comparison</h1>
    <p>Your choice this time was <strong>{answers[current - 1]}</strong>.</p>
    <table>
      <thead><tr><th>Case</th><th>{methods[order[0].method]}</th><th>{methods[order[3].method]}</th></tr></thead>
      <tbody>{packets.map((packet, i) => <tr key={packet.proofs.proposal.id}>
        <th scope="row">{i + 1}</th><td>{answers[i]}</td><td>{answers[i + packets.length]}</td>
      </tr>)}</tbody>
    </table>
    <p>Case 1 lacked an East result. Both met the rule in case 2. East fell short in case 3.
      Both methods covered the same cases.</p>
    <h2>Would it change a decision?</h2>
    <p>Before comparing notes, think of one occasion when your group would need the additional
      evidence. Would you volunteer for another rehearsal? What would make you decline?</p>
    <p>Share only what you choose. Clear this screen before handing the device to anyone else.</p>
  </>

  return <>
    <h1 ref={heading} tabIndex={-1}>{methods[item.method]}</h1>
    <p>Case {item.index + 1} of 3 · Method {current < 3 ? 1 : 2} of 2</p>
    <section className="work-controls">
      <h2>{packet.plan.agenda}</h2>
      <p>Each chapter needs support from at least three enrolled keys.</p>
      <dl>{(['west', 'east'] as const).map(side => <div key={side}>
        <dt>{side === 'west' ? 'West' : 'East'}</dt>
        <dd data-testid={side}>{finding[result[side]]}</dd>
      </div>)}</dl>
      <p>{item.method === 'reports'
        ? 'The file checks which appointed chair signed each available report. You rely on the chair to count support. These reports contain no member list.'
        : 'The file checks each available proof against the agreed roster and counts supporting keys. A proof reader sees the roster and signature count. A publisher can leave out support.'}</p>
      <details>
        <summary>Which proposal did I check?</summary>
        <p>Fictional replay at {new Date((packet.plan.opensAt + 60) * 1000).toUTCString()}.
          Compare the full proposal ID across methods or devices.</p>
        <code>{packet.proofs.proposal.id}</code>
      </details>
    </section>
    <section className="work-controls">
      <Question key={current} title="What would you do with this evidence?" answers={choices} onAnswer={record} />
    </section>
  </>
}

function Trial() {
  const [reader, choose] = useState<Reader>()
  return <main className="workshop trial">
    <nav><strong>Veil · Reader {reader ?? 'exercise'}</strong><span>Fictional replay</span></nav>
    {reader ? <>
      <Exercise reader={reader} />
      <button className="clear" onClick={() => choose(undefined)}>Clear and exit</button>
    </> : <>
      <h1>Would you book the workshop?</h1>
      <p>Two cycling groups are considering a joint repair session. You’ll see three cases
        twice, once with reports from the chairs and once with evidence from members.
        Decide what you would do each time.</p>
      <section className="work-controls">
        <h2>Work separately</h2>
        <p>Open the same file on both devices. One person chooses A and the other B.
          This changes which method comes first. Wait until both have finished before discussing.</p>
        <p>The groups are fictional. The file checks real signatures made with test keys offline.
          Nothing here authorises a booking. There is no account, submission or saved response.
          Skip a question or stop at any time.</p>
        <div className="readers">{(['A', 'B'] as const).map(id =>
          <button key={id} onClick={() => choose(id)}>Reader {id}</button>)}</div>
      </section>
    </>}
    <footer>Answers stay in this tab until you clear, reload or close it.</footer>
  </main>
}

document.title = 'Workshop comparison · Veil'
createRoot(document.getElementById('root')!).render(<Trial />)
