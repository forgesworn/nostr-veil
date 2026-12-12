import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { examples, topics, type Topic } from './catalogue.js'
import { Brand, colours, Icon, Laurel } from './Icons.js'
import { featureVideo, github, project } from './links.js'
import { ExampleDialog } from './ExampleDialog.js'
import { Ring } from './Ring.js'
import './home.css'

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
      opener.current.focus({ preventScroll: true })
      opener.current = null
    }
  }, [active])
  useEffect(() => {
    function change() { setHash(location.hash) }
    function shortcut(event: KeyboardEvent) {
      if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !active && event.target !== search.current) {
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
  }, [active])
  function close() {
    if (history.state?.fromLibrary) history.back()
    else {
      history.replaceState(null, '', '#examples')
      setHash('#examples')
      document.getElementById('examples')?.scrollIntoView()
      search.current?.focus({ preventScroll: true })
    }
  }
  const words = query.toLowerCase().trim().split(/\s+/)
  const filtered = examples.filter(item => {
    const text = [item.title, item.topic, item.prompt, item.slug, item.meaning].join(' ').toLowerCase()
    return (topic === 'All' || item.topic === topic) && words.every(word => text.includes(word))
  })
  const visible = expanded || query.trim() || topic !== 'All' ? filtered : filtered.slice(0, 9)
  return <section className="nv-library" id="examples" aria-labelledby="nv-examples">
    <div className="nv-wrap">
      <div className="nv-section-head">
        <h2 id="nv-examples">Working examples <span>{filtered.length}</span></h2>
        <label className="nv-search"><Icon name="search" />
          <input type="search" ref={search} aria-label="Search examples" placeholder="Search examples" value={query}
            onChange={event => setQuery(event.target.value)} />
          {!query && <kbd>/</kbd>}
        </label>
      </div>
      <div className="nv-filters" role="group" aria-label="Filter by topic">
        {(['All', ...topics] as const).map(item => <button key={item} aria-pressed={topic === item}
          onClick={() => { choose(item); expand(false) }}>{item}</button>)}
      </div>
      <div className="nv-grid">
        {visible.map(item => <a key={item.slug} className="nv-card" style={{'--tone': colours[item.topic]} as CSSProperties}
          href={'#example/' + item.slug} onClick={event => {
            if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
            event.preventDefault()
            opener.current = event.currentTarget
            history.pushState({fromLibrary:true}, '', event.currentTarget.href)
            setHash(location.hash)
          }}>
          <div className="nv-card-top">
            <span><Icon name={item.topic} size={23}/></span>{item.topic}
            <Icon name="external" size={19}/>
          </div>
          <h3>{item.title}</h3>
          <p>{item.prompt}</p>
          <span className="nv-run"><Icon name="play" size={13}/>Run example</span>
        </a>)}
      </div>
      {filtered.length === 0 && <div className="nv-empty"><p>No examples match these filters.</p>
        <button onClick={() => { setQuery(''); choose('All'); search.current?.focus() }}>Clear filters</button></div>}
      {visible.length < filtered.length && <button className="nv-all" onClick={() => expand(true)}>Show all {filtered.length} examples <Icon name="more" size={17}/></button>}
      <p className="nv-disclosure">Each example loads its code from this site. Your browser runs the checks with test keys. No scores go to a relay.</p>
      {active && <ExampleDialog key={active.slug} example={active} close={close}/>}
    </div>
  </section>
}

interface Props {
  onDemo: () => void
  onHeartwood: () => void
  connecting: boolean
  connectionError: string
}

export function Home({ onDemo, onHeartwood, connecting, connectionError }: Props) {
  const [menu, setMenu] = useState(false)
  useEffect(() => {
    if (location.hash && !location.hash.startsWith('#example/')) {
      document.getElementById(location.hash.slice(1))?.scrollIntoView()
    }
  }, [])
  return <div className="nv">
    <header className="nv-wrap nv-nav">
      <Brand/>
      <button className="nv-mobile" aria-label="Menu" aria-expanded={menu} aria-controls="nv-links" onClick={() => setMenu(!menu)}>
        <Icon name={menu ? 'close' : 'menu'}/></button>
      <nav id="nv-links" aria-label="Primary" data-open={menu} onClick={() => setMenu(false)}>
        <a href="#examples">Examples</a>
        <a href="?join">Joining a ring</a>
        <a href="?demo">Original demo</a>
        <a href="./use-cases/">Docs <Icon name="external" size={14}/></a>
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
        <p>Let a group rate a source, endorse a proposal or flag a risk on Nostr. Anyone can verify the result without seeing who gave which score.</p>
        <div className="nv-actions">
          <a href="#examples">Explore {examples.length} examples <Icon name="down" size={18}/></a>
          <button disabled={connecting} onClick={onDemo}><Icon name="play" size={15}/>Start demo</button>
        </div>
        <a href="?join" className="nv-join">How do people join a ring? <Icon name="arrow" size={16}/></a>
      </div>
      <Ring/>
    </section>
    <Library/>
    <section className="nv-wrap nv-how" id="how">
      <h2>How it works</h2>
      <div className="nv-grid">
        <div><small>01 / Circle</small><h3>Choose who can sign</h3><p>Agree on a list of public keys and a question. A key can belong to anyone. The group decides how to check membership.</p><a href="?join">Try enrolment <Icon name="arrow" size={16}/></a></div>
        <div><small>02 / Signatures</small><h3>Collect contributions</h3><p>A ring signature proves that a member signed. The roster and values stay visible. Small groups and distinctive scores can give people away.</p></div>
        <div><small>03 / Verification</small><h3>Check the result</h3><p>Verify the signatures and recalculate the score. Different keys can belong to the same person, and a publisher can leave out contributions.</p></div>
      </div>
      <a href="./use-cases/#contract">How to check a NIP-85 proof <Icon name="arrow" size={17}/></a>
    </section>
    <section className="nv-story">
      <div className="nv-wrap">
        <div><small>NosFabrica WoTathon 2026</small><h2>The original newsroom demo</h2>
          <p>Play one of eight journalists rating a source. Follow the signatures through to the final score and choose what to disclose. The Crypto Donkey won the Grand Prize for Nostr Veil.</p>
          <div><a href="?demo">Open the walkthrough</a><a href={featureVideo} rel="noreferrer">Watch the video <Icon name="external" size={14}/></a></div>
          <p>Use practice keys, or ask Bark for your public key to use a Heartwood signer.</p>
          <button onClick={onHeartwood} disabled={connecting}>{connecting ? 'Waiting for Bark' : 'Connect Heartwood'}</button>
          {connectionError && <p role="alert">{connectionError}</p>}
        </div>
        <div><small>Group decisions</small><h2>Can the workshop go ahead?</h2>
          <p>Two chapters need three supporters each. Compare separate thresholds with a rule that requires six distinct keys. Download an offline copy or try the two-reader exercise.</p>
          <a href="?workshop">Try cross-group agreement</a>
        </div>
      </div>
    </section>
    <footer className="nv-wrap"><Brand/><a href="#examples">Examples</a><a href="./use-cases/">Use-case atlas</a>
      <a href="https://www.npmjs.com/package/nostr-veil" rel="noreferrer">npm</a><a href={github} rel="noreferrer">GitHub</a>
    </footer>
  </div>
}
