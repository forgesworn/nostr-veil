import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { examples, exercises, findDestinations, findExamples, topics, type Topic } from './catalogue.js'
import { Brand, colours, Icon, Laurel } from './Icons.js'
import { destinationLink, featureVideo, github, portable, project, site } from './links.js'
import { ExampleDialog } from './ExampleDialog.js'
import './home.css'
import { How } from './How.js'
import { CollectiveRequests } from './CollectiveRequests.js'
import { FirstVote } from './FirstVote.js'
import { Engraving, Engravings } from './Engraving.js'

function Library() {
  const [query, setQuery] = useState('')
  const [topic, choose] = useState<Topic | 'All'>('All')
  const [expanded, expand] = useState(false)
  const [hash, setHash] = useState(location.hash)
  const search = useRef<HTMLInputElement>(null)
  const opener = useRef<HTMLAnchorElement | null>(null)
  const active = examples.find(item => hash === '#example/' + item.slug)
  useEffect(() => {
    if (!active && opener.current) {
      if (location.hash !== '#requests') opener.current.focus({ preventScroll: true })
      opener.current = null
    }
  }, [active])
  useEffect(() => {
    function change() { setHash(location.hash) }
    function shortcut(event: KeyboardEvent) {
      if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !document.querySelector('dialog[open]') && event.target !== search.current) {
        event.preventDefault()
        search.current?.focus()
      }
    }
    window.addEventListener('hashchange', change)
    window.addEventListener('keydown', shortcut)
    return () => {
      window.removeEventListener('hashchange', change)
      window.removeEventListener('keydown', shortcut)
    }
  }, [])
  function close() {
    if (history.state?.fromLibrary) history.back()
    else {
      history.replaceState(null, '', '#examples')
      setHash('#examples')
      document.getElementById('examples')?.scrollIntoView()
      search.current?.focus({ preventScroll: true })
    }
  }
  const filtered = findExamples(query, topic)
  const related = findDestinations(query, topic)
  const current = active ? filtered.indexOf(active) : -1
  function step(direction: number) {
    const next = filtered[(current + direction + filtered.length) % filtered.length]
    history.replaceState(history.state, '', '#example/' + next.slug)
    setHash(location.hash)
  }
  const visible = expanded || query.trim() || topic !== 'All' ? filtered : filtered.slice(0, 9)
  return <section className="nv-library" id="examples" aria-labelledby="nv-examples">
    <Engravings/>
    <div className="nv-wrap">
      <div className="nv-section-head">
        <h2 id="nv-examples">{related.length ? 'Search results' : 'Working examples'} <span aria-live="polite">{filtered.length + related.length}</span></h2>
        {!portable && import.meta.env.PROD && <a className="nv-portable" href="./use-cases/veil.html" download="veil.html">
          <Icon name="download" size={18}/>Download offline edition
        </a>}
        <label className="nv-search"><Icon name="search" />
          <input type="search" ref={search} aria-label="Search examples" placeholder="Try “recap” or “polls”" autoComplete="off" spellCheck={false} value={query}
            onChange={event => setQuery(event.target.value)} />
          {!query && <kbd>/</kbd>}
        </label>
      </div>
      <div className="nv-filters" role="group" aria-label="Filter by topic">
        {(['All', ...topics] as const).map(item => <button key={item} aria-pressed={topic === item}
          onClick={() => { choose(item); expand(false) }}>{item}</button>)}
      </div>
      {related.length > 0 && <div className="nv-related">
        {related.map(item => {
          const { online, href } = destinationLink(item.href)
          return <a key={item.href} href={href}>
            <span>{item.title}{online && ' (online)'}<span>{item.question}</span></span>
            <small>{item.stage}</small><Icon name={online ? 'external' : 'arrow'} size={16}/>
          </a>
        })}
      </div>}
      {filtered.length > 0 && <p className="nv-supported">Supported profiles{related.length > 0 && ' · ' + filtered.length}</p>}
      <div className="nv-grid">
        {visible.map(item => <a key={item.slug} className="nv-card" style={{'--tone': colours[item.topic]} as CSSProperties}
          href={'#example/' + item.slug} onClick={event => {
            if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
            event.preventDefault()
            opener.current = event.currentTarget
            history.pushState({fromLibrary:true}, '', event.currentTarget.href)
            setHash(location.hash)
          }}>
          <Engraving topic={item.topic}/>
          <div className="nv-card-top"><Icon name={item.topic} size={19}/>{item.topic}</div>
          <h3>{item.title}</h3>
          <p>{item.prompt}</p>
          <span className="nv-run">Run example <Icon name="arrow" size={16}/></span>
        </a>)}
      </div>
      {filtered.length === 0 && related.length === 0 && <div className="nv-empty"><p>No examples match these filters.</p>
        <button onClick={() => { setQuery(''); choose('All'); search.current?.focus() }}>Clear filters</button></div>}
      {visible.length < filtered.length && <button className="nv-all" onClick={() => expand(true)}>Show all {filtered.length} examples <Icon name="more" size={17}/></button>}
      <p className="nv-disclosure">{portable ? 'All examples run from this file. Guides and source links open online.' : 'Your browser runs each example with test keys. No scores go to a relay.'}</p>
      {active && <ExampleDialog key={active.slug} example={active} close={close}
        browse={current >= 0 && filtered.length > 1 ? { current, total: filtered.length, step } : undefined}/>}
    </div>
  </section>
}

interface Props {
  onDemo?: () => void
  onHeartwood?: () => void
  connecting?: boolean
  connectionError?: string
}

export function Home({ onDemo, onHeartwood, connecting, connectionError }: Props) {
  const [menu, setMenu] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (location.hash && !location.hash.startsWith('#example/')) {
      document.getElementById(location.hash.slice(1))?.scrollIntoView()
    }
  }, [])
  return <div className="nv">
    <header className="nv-wrap nv-nav" onKeyDown={event => {
      if (event.key === 'Escape' && menu) { setMenu(false); menuButton.current?.focus() }
    }} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setMenu(false)
    }}>
      <Brand/>{portable && <span className="nv-edition">Offline edition</span>}
      <button className="nv-mobile" ref={menuButton} aria-label="Menu" aria-expanded={menu} aria-controls="nv-links" onClick={() => setMenu(!menu)}>
        <Icon name={menu ? 'close' : 'menu'}/></button>
      <nav id="nv-links" aria-label="Primary" data-open={menu} onClick={() => setMenu(false)}>
        <a href="#requests">Veil in action</a>
        <a href="#examples">Examples</a>
        <a href="#how">How it works</a>
        <a href="?join">Joining a ring</a>
        <a href="?research">Research</a>
        {!portable && <a href="?demo">Original demo</a>}
        <a href={site + 'use-cases/'}>Docs <Icon name="external" size={14}/></a>
        <a href={github} rel="noreferrer" className="nv-github">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 1a11 11 0 0 0-3.48 21.44c.55.1.75-.24.75-.53v-2.06c-3.06.67-3.7-1.3-3.7-1.3-.5-1.27-1.22-1.61-1.22-1.61-1-.69.08-.67.08-.67 1.1.08 1.68 1.13 1.68 1.13.98 1.68 2.57 1.2 3.2.92.1-.71.39-1.2.7-1.47-2.44-.28-5.01-1.22-5.01-5.44 0-1.2.43-2.19 1.13-2.95-.11-.28-.49-1.4.11-2.91 0 0 .93-.3 3.03 1.12a10.43 10.43 0 0 1 5.5 0c2.1-1.42 3.03-1.12 3.03-1.12.6 1.51.22 2.63.11 2.91.7.76 1.13 1.75 1.13 2.95 0 4.23-2.58 5.16-5.03 5.43.4.34.75 1.01.75 2.04v3.03c0 .29.2.64.76.53A11 11 0 0 0 12 1Z"/>
          </svg>GitHub</a>
      </nav>
    </header>
    <section className="nv-wrap nv-hero">
      <div className="nv-headline">
        <a className="nv-award" href={project} rel="noreferrer">
          <Laurel/><span>NosFabrica WoTathon 2026 <i>·</i> Grand Prize Winner</span><Laurel/>
        </a>
        <h1>Public proof.<br/><em>Private voices.</em></h1>
        <p>Verify a group request, vote or trust score on Nostr. The proof shows what was signed without naming the signers.</p>
        <div className="nv-actions">
          <a href="#examples">Explore {examples.length} examples <Icon name="down" size={18}/></a>
          {portable ? <a href="#how">How it works</a> :
            <button disabled={connecting} onClick={onDemo}><Icon name="play" size={15}/>Start demo</button>}
        </div>
        <a href="?join" className="nv-join">How do people join a ring? <Icon name="arrow" size={16}/></a>
      </div>
      <FirstVote/>
    </section>
    <CollectiveRequests/>
    <section className="nv-story">
      <div className="nv-wrap">
        <div><small>NosFabrica WoTathon 2026</small><h2>The original newsroom demo</h2>
          <p>The Crypto Donkey won the Grand Prize with Nostr Veil. Play one of eight journalists rating a source, verify the final score and decide what to disclose.</p>
          <div><a href={destinationLink('?demo').href}>Open the walkthrough {portable && 'online'}</a><a href={featureVideo} rel="noreferrer">Watch the video <Icon name="external" size={14}/></a></div>
          {onHeartwood && <><p>Use practice keys, or ask Bark for your public key to use a Heartwood signer.</p>
          <button onClick={onHeartwood} disabled={connecting}>{connecting ? 'Waiting for Bark' : 'Connect Heartwood'}</button></>}
          {connectionError && <p role="alert">{connectionError}</p>}
        </div>
        <div><small>Supported example · Group decisions</small><h2>Can the workshop go ahead?</h2>
          <p>Two chapters need three supporters each. Compare separate thresholds with a rule that requires six distinct keys. Download an offline copy or try the two-reader exercise.</p>
          <a href={destinationLink('?workshop').href}>Try cross-group agreement {portable && 'online'}</a>
        </div>
      </div>
    </section>
    <Library/>
    <How/>
    <section className="nv-wrap nv-research-link">
      <div><small>Research lab</small>
        <h2>Can a valid result leave someone out?</h2>
        <p>Swap one ballot for another. The total still checks out. A witness with the original receipts can spot the change.</p>
        <a href="?research=inclusion">Try the experiments <Icon name="arrow" size={18}/></a>
      </div>
      <div className="nv-lab-list">
        <small>Research prototypes · Synthetic data</small>
        {exercises.filter(item => item.stage === 'Research prototype').map(item =>
          <a key={item.href} href={item.href}>{item.title}<Icon name="arrow" size={15}/></a>)}
      </div>
    </section>
    <footer className="nv-wrap"><Brand/><a href="#examples">Examples</a><a href={site + 'use-cases/'}>Use-case atlas</a>
      <a href="https://www.npmjs.com/package/nostr-veil" rel="noreferrer">npm</a><a href={github} rel="noreferrer">GitHub</a>
    </footer>
  </div>
}
