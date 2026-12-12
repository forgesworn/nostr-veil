import { useState } from 'react'
import { Icon } from './Icons.js'
import { Emblem } from './Ring.js'
import { site } from './links.js'
import './how.css'

const steps = [
  {
    title: 'Who can vote?',
    text: 'The group agrees on six public keys. Together they form a ring. The group still has to check who qualifies and whether one person controls several keys.',
    link: '?join', action: 'Try enrolment',
  },
  {
    title: 'What stays private?',
    text: 'Each answer is public. A ring signature shows that one of the six keys signed it without saying which one. A small group or a distinctive answer can still give someone away.',
  },
  {
    title: 'Who can check the count?',
    text: 'Anyone with the agreed ring and the motion can check all three signatures, count distinct keys and add the votes. A publisher could still leave a ballot out.',
    link: site + 'use-cases/#contract', action: 'Read the verification guide',
  },
]

// A fixed illustration of the monthly forum fixture. No one-to-one paths
// between the eligible keys on the left and the three signatures on the right.
function Forum({ step }: { step: number }) {
  return <figure className="nv-forum" data-step={step}>
    <figcaption>Should we hold a monthly forum?</figcaption>
    <div className="nv-map" aria-hidden="true">
      <svg viewBox="0 0 500 260" fill="none">
        <defs>
          <linearGradient id="nv-thread" gradientUnits="userSpaceOnUse" x1="46" x2="441">
            <stop stopColor="#a39bff"/><stop offset=".52" stopColor="#c69fff"/><stop offset="1" stopColor="#80e7cc"/>
          </linearGradient>
          <radialGradient id="nv-light"><stop stopColor="#b486ff" stopOpacity=".28"/><stop offset="1" stopColor="#5120a0" stopOpacity="0"/></radialGradient>
        </defs>
        <g stroke="url(#nv-thread)" strokeWidth="1">
          {Array.from({length:6}, (_,i) => <path className="nv-wire" key={i}
            d={`M35 ${30 + 40*i} C119 ${30 + 40*i}, 129 130, 206 130`}/>)}
          {Array.from({length:3}, (_,i) => <path className="nv-wire" key={i}
            d={`M288 130 C364 130, 348 ${62 + 68*i}, 437 ${62 + 68*i}`}/>)}
        </g>
        <g transform="translate(248 130)" className="nv-knot">
          <circle r="119" fill="url(#nv-light)"/>
          <circle r="86" stroke="#ac95ff66" strokeDasharray="1 5"/>
          {Array.from({length:30}, (_,i) => <ellipse key={i} transform={`rotate(${i*6})`} rx="40" ry="72" stroke="#c9adff" strokeWidth=".9" opacity=".68"/>)}
          <circle r="39" fill="#141226"/>
          <path d="M0 -19Q2 -2 19 0Q2 2 0 19Q-2 2 -19 0Q-2 -2 0 -19" fill="#dac2ff"/>
        </g>
      </svg>
      {[0,1,2,3,4,5].map(i => <span key={i} className="nv-public" style={{top: (30+40*i)/2.6+'%'}}><Emblem index={i}/></span>)}
      {['Yes','Yes','No'].map((vote,i) => <span className="nv-public-vote" key={i} style={{top:(62+68*i)/2.6+'%'}}>{vote}</span>)}
    </div>
    <div className="nv-map-labels"><span>6 keys</span><span>Ring signatures</span><span>3 votes</span></div>
    <a href="#example/anonymous-group-decisions">Run the forum vote <Icon name="arrow" size={17}/></a>
  </figure>
}

export function How() {
  const [step, select] = useState(0)
  return <section className="nv-wrap nv-how" id="how" aria-labelledby="nv-how-title">
    <div>
      <h2 id="nv-how-title">How it works</h2>
      {steps.map(({ title, text, link, action }, i) => <div key={title} className="nv-step">
        <h3><button aria-expanded={step === i} aria-disabled={step === i} aria-controls={'nv-step-' + i} onClick={() => select(i)}>
          <small>0{i+1}</small>{title}<Icon name="down" size={18}/>
        </button></h3>
        <div id={'nv-step-' + i} hidden={step !== i}>
          <p>{text}</p>
          {link && <a href={link}>{action} <Icon name="arrow" size={16}/></a>}
        </div>
      </div>)}
    </div>
    <Forum step={step}/>
  </section>
}
