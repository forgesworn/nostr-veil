import { useState } from 'react'
import type { CircleManifest } from 'nostr-veil'
import { createExercise, type Policy } from './enrolment.js'
import { Brand, Icon } from './Icons.js'
import { github } from './links.js'
import './home.css'
import './joining.css'

const rules = {
  newsroom: {
    title: 'Newsroom', check: 'An editor checks a private staff list and confirms that the reporter has no other place in this ring.',
    approve: 'Confirm staff record', decline: 'Try an unlisted applicant', reason: 'This applicant is missing from the staff list.',
  },
  conference: {
    title: 'Conference', check: 'The organiser checks an unused ticket and marks it redeemed for this ring. Two tickets could still belong to one person.',
    approve: 'Redeem an unused ticket', decline: 'Try a used ticket', reason: 'The organiser has already accepted this ticket.',
  },
  community: {
    title: 'Community', check: 'Two named members each check that they know the applicant and sign the same request. The first members were chosen at a founding meeting.',
    approve: 'Ask the first sponsor', decline: 'Ask the same sponsor again', reason: 'One sponsor cannot fill both places.',
  },
}

function Exercise({ policy }: {policy: Policy}) {
  const rule = rules[policy]
  const [demo] = useState(() => createExercise(policy))
  const [proved, prove] = useState(false)
  const [approvals, setApprovals] = useState(0)
  const [after, setAfter] = useState<CircleManifest>()
  const [checked, setChecked] = useState<boolean>()
  const [message, setMessage] = useState('')
  const ready = approvals === demo.required
  function approve(eligible: boolean) {
    const ok = demo.authorise(eligible ? approvals : 0, eligible || policy === 'community')
    if (ok) setApprovals(n => n + 1)
    setMessage(ok ? '' : rule.reason + ' The roster stays the same.')
  }
  const members = after?.members ?? demo.before.members
  return <div className="nv-exercise">
    <div>
      <small>01 / Applicant</small>
      <h3>Prove you control a fresh key</h3>
      <p>Sign a one-time request with a key just for this ring. If you join, your public key appears on the roster. Keep your private key on your device.</p>
      {proved ? <b>Key control verified</b> : <button onClick={() => prove(demo.prove())}>Sign practice request</button>}
      <hr/>
      <small>02 / Organiser</small>
      <h3>Check who qualifies</h3>
      <p>{rule.check}</p>
      {!ready ? <div>
        <button disabled={!proved} onClick={() => approve(true)}>{approvals ? 'Ask the second sponsor' : rule.approve}</button>
        {(policy !== 'community' || approvals > 0) && <button disabled={!proved} onClick={() => approve(false)}>{rule.decline}</button>}
      </div> : <b>Eligibility approved</b>}
      <p role="status">{message}</p>
      <hr/>
      <small>03 / Circle</small>
      <h3>Agree on the new roster</h3>
      <p>Adding a key changes the circle ID. Start a fresh round so a mid-round membership change cannot give someone another turn.</p>
      {!after ? <button disabled={!ready} onClick={() => setAfter(demo.admit())}>Create six-key ring</button> : <b>New circle created</b>}
    </div>
    <aside>
      <small>Public roster</small>
      <div className="nv-roster" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => <span key={i} style={{transform:`rotate(${i * 60}deg) translateY(-69px) rotate(${-i * 60}deg)`}}
          data-candidate={i === 5} data-admitted={!!after}>{i === 5 && !after ? '+' : <Icon name="Identity"/>}</span>)}
        <strong>{members.length} keys</strong>
      </div>
      <p>{after ? 'New circle ID' : 'Original circle ID'}</p>
      <code>{after?.circleId ?? demo.before.circleId}</code>
      <details><summary>Inspect {members.length} public keys</summary>{members.map(key => <code key={key}>{key}</code>)}
        {after && <><p>Superseded circle ID</p><code>{demo.before.circleId}</code></>}
      </details>
      <hr/>
      {after ? <>
        <small>04 / Reader</small>
        <h3>Which roster do you trust?</h3>
        <p>Three members, including the new one, signed a sample score. Compare the circle ID with the one you obtained directly from the organisers.</p>
        <button onClick={() => setChecked(demo.check(demo.before.circleId))}>Check against old roster</button>
        <button onClick={() => setChecked(demo.check(after.circleId))}>Check against new roster</button>
        <p role="status">{checked === undefined ? '' : checked
          ? 'Proof accepted. Three distinct keys signed in the new ring.'
          : 'Proof rejected. The old roster does not include this circle.'}</p>
      </> : <>
        <small>Private application</small>
        <p>The organiser sees the new public key and checks the applicant privately. Neither the request nor the evidence goes in the proof.</p>
        <code>{demo.applicant}</code>
      </>}
    </aside>
  </div>
}

export function Joining() {
  const [policy, select] = useState<Policy>('newsroom')
  const [key, reset] = useState(0)
  const offline = location.protocol === 'file:'
  return <div className="nv">
    {!offline && <link rel="stylesheet" href="./use-cases/fonts/atlas-fonts.css" />}
    <header className="nv-wrap nv-nav">{offline ? <><strong>nostr-veil</strong><small>Offline exercise</small></>
      : <><Brand/><a href="./#examples">Back to examples</a></>}</header>
    <main className="nv-wrap nv-joining">
      <small>Circle membership</small>
      <h1>How do people join a ring?</h1>
      <p>Ask the group for its membership rules and apply privately to its organiser. An invitation starts the conversation. You can sign for the ring once the group accepts your public key into its roster.</p>
      <p>Choose a rule and play all four roles. This simulation uses new practice keys and fictional checks. Nothing is sent or saved.</p>
      {!offline && import.meta.env.PROD && <a className="nv-save" href="./use-cases/joining.html" download="joining.html">
        Download offline exercise <Icon name="down" size={16}/></a>}
      <div className="nv-filters" role="group" aria-label="Enrolment rule">
        {(Object.keys(rules) as Policy[]).map(id => <button key={id} aria-pressed={id === policy}
          onClick={() => select(id)}>{rules[id].title}</button>)}
        <button onClick={() => reset(n => n + 1)}>Start over</button>
      </div>
      <Exercise key={policy + key} policy={policy}/>
      <section className="nv-how"><h2>Who chooses the first members?</h2>
        <p>A newsroom might recognise its editor, a conference its ticket issuer, and a co-operative its founding members. Agree on those people and their public keys through a channel you already trust. A signed roster alone cannot settle whether they are trustworthy.</p>
        <p>Anyone comparing public rosters can see which keys joined or left. Use a private application channel, keep identifying records separate and agree how to replace lost keys. Retire an old roster with each reader when a key leaves. That cannot erase earlier proofs.</p>
        <p>A voucher, ticket or sponsor can be wrong. Veil checks membership of a key. The people who run the ring must deal with duplicate identities, eligibility disputes and appeals.</p>
        {!offline && <>
          <a href={github + '/blob/main/docs/circle-governance.md'} rel="noreferrer">Read the governance guide <Icon name="external" size={16}/></a>
          <a href="./?demo">Try the original newsroom demo <Icon name="arrow" size={16}/></a>
        </>}
      </section>
    </main>
  </div>
}
