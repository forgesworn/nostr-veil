import { useState } from 'react'
import { Icon } from './Icons.js'
import type { ResearchRun } from './research-worker.js'

type Report = Extract<ResearchRun, { id: 'roster' }>['report']

export function ClubWalk({ report }: { report: Report }) {
  const [step, move] = useState(0)
  const [used, tryUsed] = useState(false)
  const { club, journey } = report
  const stages = [
    ['Ticket desk', 'An invitation arrives', 'A reading club has three founders. You have a ticket for the fourth place. The ticket desk can sign a concealed request without seeing your new club key.', 'Accept the invitation', club.invitation && club.usedRefused],
    ['Registrar', 'Fresh key enrolled', 'The registrar checked your pass and your signature. Two stewards agree on a list of four. The door gets a signed fingerprint of that list. Your ticket stays at the desk.', 'Enter the room', club.enrolled && journey.members === 4],
    ['East door', 'One place used', 'You answered a fresh challenge. The door checked the agreed list and marked a one-use code as spent. It learnt neither your name nor your club key.', 'Try the other door', journey.admitted],
    ['West door', 'Second entry refused', 'The other door issued a different challenge. Your new proof checked out, but the code was the same. Both doors consult one record of admissions.', 'Renew and restore', journey.repeatDenied],
    ['Recovery', 'Same place after recovery', 'The registrar extended your term. You restored the same secret from a private backup and received an updated path. The old entry still counts. Losing the secret and every backup would require help from the club.', 'Withdraw the place', club.renewed && journey.renewed && journey.recoveryDenied],
    ['Withdrawal', 'Old proof refused', 'The registrar withdrew your place. Both doors stopped while the stewards approved the smaller list. Even a door with no record of your first visit would now turn you away.', 'Appeal the decision', club.withdrawn && journey.withdrawalDenied],
    ['Reviewer', 'Review complete', 'You signed an appeal. A separate reviewer overturned the withdrawal. That clears you to apply again. Only a fresh invitation and acceptance can put you back on the list.', 'Apply again', club.cleared && journey.appealStillDenied],
    ['Reapplication', 'Back on the list', 'You accepted a fresh invitation for the same place. You are a member again. Your previous entry still uses up this meeting’s allowance.', 'Open the next meeting', club.readmitted && journey.rejoinStillSpent],
    ['Next meeting', 'Welcome back', 'The new meeting has its own opening time. Your proof now produces a different code, and you can enter once again. Timing and network records could still link visits.', 'Start again', journey.nextRoundAdmitted],
  ] as const
  const [role, title, summary, action, checked] = stages[step]
  const denied = used || step === 3 || step === 5 || step === 6
  if (!checked) return <p role="alert">Unable to verify this step.</p>
  return <section id="journey" className="lab-walk" aria-labelledby="walk-heading">
    <div className="walk-story">
      <small>Private membership · Walkthrough</small>
      <h2 id="walk-heading">One guest, two doors</h2>
      <p>Follow a club member from invitation to appeal. Your browser runs the ticket and signature checks with fresh keys. For the door checks it replays seven proofs from a separate practice meeting.</p>
      <ol aria-label="Membership steps">{stages.map(([label], i) =>
        <li key={label} aria-current={step === i ? 'step' : undefined} data-complete={step > i}>
          <span>{label}</span>
        </li>)}</ol>
    </div>
    <div className="walk-card" data-denied={denied}>
      <div aria-live="polite" aria-atomic="true">
        <small>{step + 1} / {stages.length} · {role}</small>
        <h3>{used ? 'Already claimed' : title}</h3>
        <p>{used ? 'The desk recognised the ticket and refused to issue another pass for a different key. You can continue with the first pass.' : summary}</p>
      </div>
      <div className="walk-controls">
        <button onClick={() => { tryUsed(false); move((step + 1) % stages.length) }}>{action}<Icon name="arrow" size={17}/></button>
        {step === 0 ? <button onClick={() => tryUsed(true)} disabled={used}>Try a used ticket</button> :
          <button onClick={() => move(step - 1)}>Back</button>}
      </div>
    </div>
  </section>
}
