import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { verifySignedEvent, type SignedEvent } from '../../../src/signing.js'
import { nip19 } from 'nostr-tools'
import { DEMO_RELAY, fetchPublishedEvents, publishToRelay, type RelayPublication } from '../publish.js'
import { ClipboardCopy } from '../components/ClipboardCopy.js'
import type { useVeilFlow } from '../hooks/useVeilFlow.js'

interface Props { flow: ReturnType<typeof useVeilFlow> }

type RelayEvent = SignedEvent

const RELAY_HOST = new URL(DEMO_RELAY).host

// ─── kind metadata ────────────────────────────────────────────────────────────

interface KindMeta {
  label: string
  colour: string
  nip: string
  badge: string
  explain: (ev: RelayEvent) => string
}

const KIND_META: Record<number, KindMeta> = {
  31000: {
    label: 'NIP-VA Attestation',
    colour: '#4ade80',
    nip: 'NIP-VA',
    badge: 'ATTRIBUTABLE',
    explain: (ev) => {
      if (isDisclosure(ev)) {
        const masterPk = ev.tags.find(t => t[0] === 'master-pubkey')?.[1] ?? ''
        return `Voluntary proof linking the anonymous persona key to the journalist's Heartwood master key (${truncate(masterPk, 6)}…). The master signed a kind 1 event declaring ownership of the persona key — that event is embedded verbatim in the content. Anyone can verify it: parse the JSON, call schnorr.verify(sig, id, pubkey). The master-pubkey and child tags form the nsec-tree linkage.`
      }
      const rank = ev.tags.find(t => t[0] === 'rank')?.[1] ?? '?'
      const subject = ev.tags.find(t => t[0] === 'p')?.[1] ?? ''
      return `Personal credibility attestation. The journalist scored the source (${truncate(subject, 6)}…) at rank ${rank}/100. Signed on an ESP32 hardware signer via NIP-46, published under the journalist's real persona pubkey — publicly attributable. In the next step this score is hidden inside an anonymous ring signature.`
    },
  },
  30382: {
    label: 'NIP-85 Ring Assertion',
    colour: '#d97706',
    nip: 'NIP-85',
    badge: 'ANONYMOUS',
    explain: (ev) => {
      const veilSigs = ev.tags.filter(t => t[0] === 'veil-sig')
      const ring = ev.tags.find(t => t[0] === 'veil-ring')
      const ringSize = ring ? ring.length - 1 : '?'
      const rank = ev.tags.find(t => t[0] === 'rank')?.[1] ?? '?'
      return `${veilSigs.length} journalists from a ring of ${ringSize} members each contributed an anonymous score via LSAG ring signatures. The median rank is ${rank}/100. Each veil-sig tag contains a ring signature with a unique key image that prevents double-scoring. No one — not even the relay operator — can determine which journalist gave which score.`
    },
  },
  31871: {
    label: 'Verifier Attestation',
    colour: '#06b6d4',
    nip: 'NIP-ATTEST',
    badge: 'INDEPENDENT',
    explain: (ev) => {
      const aTag = ev.tags.find(t => t[0] === 'a')?.[1] ?? ''
      const status = ev.tags.find(t => t[0] === 's')?.[1] ?? '?'
      return `Independent third-party attestation (kind 31871). A verifier checked the ring-signed assertion (${truncate(aTag, 12)}…) and declared it "${status}". This demonstrates that nostr-veil's ring signature layer is kind-agnostic: the same LSAG proof can be attested by NIP-VA (kind 31000) and NIP-ATTEST (kind 31871) simultaneously.`
    },
  },
  1: {
    label: 'Ownership Attestation',
    colour: '#94a3b8',
    nip: 'NIP-01',
    badge: 'NESTED',
    explain: () => `Signed by the Heartwood master key. Contains a child tag pointing to the persona pubkey, and content in the form nsec-tree:own|master|persona, proving both keys share the same Heartwood root. Embedded verbatim inside the kind 31000 disclosure event (type: ownership-claim).`,
  },
}

// ─── helpers ──────────────────────────────────────────────────────────────────

function truncate(hex: string, n = 8): string {
  if (hex.length <= n * 2 + 3) return hex
  return hex.slice(0, n) + '...' + hex.slice(-6)
}

function isDisclosure(ev: RelayEvent): boolean {
  return ev.kind === 31000 && ev.tags.find(t => t[0] === 'type')?.[1] === 'ownership-claim'
}

function toNpub(hex: string): string {
  try { return nip19.npubEncode(hex) } catch { return hex }
}

function timeAgo(ts: number): string {
  const diff = Math.floor(Date.now() / 1000) - ts
  if (diff < 60) return `${diff}s ago`
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`
  return `${Math.floor(diff / 3600)}h ago`
}

function formatTime(ts: number): string {
  return new Date(ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

const secondaryText = '#9ca3af'

const disclosureButtonStyle = {
  display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap',
  background: 'none', border: 0, color: secondaryText, cursor: 'pointer',
  padding: '0.2rem 0', fontFamily: 'inherit', textAlign: 'left',
} as const

// ─── sub-components ───────────────────────────────────────────────────────────

function DetailRow({ label, value, colour, mono = true }: {
  label: string; value: string; colour?: string; mono?: boolean
}) {
  return (
    <div style={{ display: 'flex', gap: '0.8rem', padding: '0.25rem 0', borderBottom: '1px solid #0f0f1a' }}>
      <span style={{ color: secondaryText, minWidth: 90, flexShrink: 0, fontSize: '0.75rem', paddingTop: 1 }}>{label}</span>
      <span style={{
        color: colour ?? '#9ca3af',
        wordBreak: 'break-all',
        flex: 1,
        fontSize: '0.78rem',
        fontFamily: mono ? 'monospace' : 'inherit',
      }}>{value}</span>
    </div>
  )
}

function SigChip({ label, value }: { label: string; value: string }) {
  const [open, setOpen] = useState(false)
  const detailsId = useId()
  let parsed: Record<string, unknown> | null = null
  try { parsed = JSON.parse(value) } catch { /* raw string */ }
  const keyImage = parsed && typeof parsed === 'object' && 'ki' in parsed
    ? String(parsed.ki).slice(0, 16) + '…'
    : truncate(value, 8)

  return (
    <div style={{ marginBottom: '0.3rem' }}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailsId}
        onClick={() => setOpen(o => !o)}
        style={{ ...disclosureButtonStyle, fontSize: '0.75rem' }}
      >
        <span aria-hidden="true" style={{ fontSize: '0.65rem', color: '#d97706' }}>{open ? '▾' : '▸'}</span>
        <span>{label}</span>
        <span style={{ fontFamily: 'monospace', overflowWrap: 'anywhere' }}>ki: {keyImage}</span>
      </button>
      <pre id={detailsId} hidden={!open} style={{
        fontSize: '0.7rem', color: secondaryText, whiteSpace: 'pre-wrap',
        wordBreak: 'break-all', background: '#08080d',
        padding: '0.4rem 0.6rem', border: '1px solid #1a1a2e',
        marginTop: '0.2rem', marginLeft: '0.8rem',
        maxHeight: 120, overflowY: 'auto',
      }}>
        {open && (parsed ? JSON.stringify(parsed, null, 2) : value)}
      </pre>
    </div>
  )
}

function TagsTable({ tags }: { tags: string[][] }) {
  const skip = new Set(['veil-sig', 'veil-ring'])
  const rows = tags.filter(t => !skip.has(t[0]))

  if (rows.length === 0) return null
  return (
    <div style={{ marginTop: '0.8rem' }}>
      <SectionLabel>TAGS</SectionLabel>
      <div style={{ border: '1px solid #1a1a2e', overflow: 'hidden' }}>
        {rows.map((t, i) => (
          <div key={i} style={{
            display: 'flex', gap: 0,
            borderBottom: i < rows.length - 1 ? '1px solid #0f0f1a' : 'none',
          }}>
            <span style={{
              background: '#0d0d14', padding: '0.25rem 0.5rem',
              fontSize: '0.72rem', color: '#7b68ee', fontFamily: 'monospace',
              minWidth: 90, flexShrink: 0, borderRight: '1px solid #1a1a2e',
            }}>{t[0]}</span>
            <span style={{
              padding: '0.25rem 0.5rem', fontSize: '0.72rem',
              color: '#9ca3af', fontFamily: 'monospace',
              wordBreak: 'break-all', flex: 1,
            }}>{t.slice(1).join('  ')}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function RawJson({ ev }: { ev: RelayEvent }) {
  const [open, setOpen] = useState(false)
  const detailsId = useId()
  return (
    <div style={{ marginTop: '0.8rem' }}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailsId}
        onClick={() => setOpen(o => !o)}
        style={{ ...disclosureButtonStyle, fontSize: '0.72rem', letterSpacing: '0.08em', textTransform: 'uppercase' }}
      >
        <span aria-hidden="true" style={{ fontSize: '0.65rem' }}>{open ? '▾' : '▸'}</span>
        Raw JSON
      </button>
      <pre id={detailsId} hidden={!open} style={{
        fontSize: '0.7rem', color: secondaryText, whiteSpace: 'pre-wrap',
        wordBreak: 'break-all', background: '#08080d',
        padding: '0.6rem', border: '1px solid #1a1a2e',
        marginTop: '0.4rem', maxHeight: 300, overflowY: 'auto',
      }}>
        {open && JSON.stringify(ev, null, 2)}
      </pre>
    </div>
  )
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ fontSize: '0.68rem', color: secondaryText, letterSpacing: '0.1em', marginBottom: '0.4rem' }}>
      {children}
    </div>
  )
}

function EventHeader({ ev, meta, nested = false }: { ev: RelayEvent; meta: KindMeta; nested?: boolean }) {
  const npub = toNpub(ev.pubkey)
  return (
    <div style={{ marginBottom: nested ? '0.8rem' : '1rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
        <span style={{
          fontSize: '0.68rem', padding: '0.15rem 0.45rem',
          background: `${meta.colour}15`, border: `1px solid ${meta.colour}40`,
          color: meta.colour, letterSpacing: '0.05em',
        }}>
          kind {ev.kind}
        </span>
        {nested && <span style={{ fontSize: '0.9rem', color: '#e0e0e0', fontWeight: 600 }}>{meta.label}</span>}
        <span style={{
          fontSize: '0.62rem', padding: '0.1rem 0.35rem',
          border: `1px solid ${meta.colour}30`, color: meta.colour,
          letterSpacing: '0.08em',
        }}>
          {isDisclosure(ev) ? 'VOLUNTARY' : meta.badge}
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
        <DetailRow label="event id" value={truncate(ev.id, 12)} colour="#9ca3af" />
        <DetailRow label="npub" value={npub} colour="#7b68ee" />
        <DetailRow label="pubkey" value={truncate(ev.pubkey, 12)} />
        <DetailRow label="signed" value={`${formatTime(ev.created_at)}  ·  ${timeAgo(ev.created_at)}`} mono={false} />
        <DetailRow label="sig" value={truncate(ev.sig, 14)} />
      </div>
    </div>
  )
}

function NestedKind1({ content }: { content: string }) {
  let ev: RelayEvent | null = null
  try { ev = JSON.parse(content) } catch { return null }
  if (!ev || ev.kind !== 1 || !verifySignedEvent(ev)) return null

  const meta = KIND_META[1]
  const parts = ev.content.split('|')
  const masterHex = parts[1] ?? ''
  const personaHex = parts[2] ?? ''

  return (
    <div style={{ marginTop: '1.2rem' }}>
      <SectionLabel>EMBEDDED KIND 1 — MASTER OWNERSHIP PROOF</SectionLabel>
      <div style={{
        padding: '0.8rem',
        background: '#08080d',
        border: `1px solid ${meta.colour}30`,
        borderLeft: `3px solid ${meta.colour}`,
      }}>
        <EventHeader ev={ev} meta={meta} nested />

        <div style={{ marginTop: '0.6rem' }}>
          <SectionLabel>nsec-tree OWNERSHIP CLAIM</SectionLabel>
          <div style={{
            padding: '0.5rem 0.7rem',
            background: '#0d0d14',
            border: '1px solid #1a1a2e',
            fontSize: '0.75rem',
            display: 'flex', flexDirection: 'column', gap: '0.3rem',
          }}>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <span style={{ color: secondaryText, width: 60, flexShrink: 0 }}>master</span>
              <span style={{ color: '#94a3b8', fontFamily: 'monospace' }}>{truncate(masterHex, 10)}</span>
              <span style={{ color: secondaryText, fontSize: '0.65rem' }}>{toNpub(masterHex).slice(0, 20)}…</span>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <span style={{ color: secondaryText, width: 60, flexShrink: 0, paddingLeft: 8 }}>↳ owns</span>
              <span style={{ color: '#7b68ee', fontFamily: 'monospace' }}>{truncate(personaHex, 10)}</span>
              <span style={{ color: secondaryText, fontSize: '0.65rem' }}>{toNpub(personaHex).slice(0, 20)}…</span>
            </div>
          </div>
        </div>

        <TagsTable tags={ev.tags} />

        <div style={{ marginTop: '0.8rem' }}>
          <SectionLabel>HOW TO VERIFY</SectionLabel>
          <div style={{
            padding: '0.5rem 0.7rem', background: '#0d0d14',
            border: '1px solid #1a1a2e', fontSize: '0.72rem', color: secondaryText, lineHeight: 1.8,
          }}>
            <div><span style={{ color: secondaryText }}>1.</span> Verify the master signed this event:</div>
            <pre style={{ color: '#9ca3af', paddingLeft: '0.8rem', margin: '0.2rem 0', fontSize: '0.72rem' }}>
              {'echo \'<kind 1 json>\' | nak verify'}
            </pre>
            <div style={{ marginTop: '0.4rem' }}><span style={{ color: secondaryText }}>2.</span> Confirm <code style={{ color: '#7b68ee' }}>kind1.tags.child</code> equals the persona pubkey on the outer kind 31000.</div>
            <div style={{ marginTop: '0.2rem' }}><span style={{ color: secondaryText }}>3.</span> Confirm <code style={{ color: '#7b68ee' }}>kind1.pubkey</code> equals the <code style={{ color: '#7b68ee' }}>master-pubkey</code> tag on the outer kind 31000.</div>
            <div style={{ marginTop: '0.4rem', color: secondaryText }}>Steps 2 and 3 close the chain: master claims persona, persona signed the outer event.</div>
          </div>
        </div>

        <RawJson ev={ev} />
      </div>
    </div>
  )
}

// ─── identity strip ───────────────────────────────────────────────────────────

function IdentityStrip({ events }: { events: RelayEvent[] }) {
  const disclosure = events.find(e => isDisclosure(e))
  const personaHex = disclosure?.pubkey ?? events.find(e => e.kind === 31000)?.pubkey ?? ''
  const masterHex = disclosure?.tags.find(t => t[0] === 'master-pubkey')?.[1] ?? ''

  if (!personaHex && !masterHex) return null

  return (
    <div style={{
      display: 'flex', gap: '1rem', flexWrap: 'wrap',
      padding: '0.7rem 1rem',
      background: '#0a0a12',
      border: '1px solid #1a1a2e',
      marginBottom: '1.2rem',
    }}>
      <div style={{ fontSize: '0.68rem', color: secondaryText, letterSpacing: '0.1em', alignSelf: 'center', marginRight: '0.2rem' }}>
        SIGNING KEYS
      </div>
      {masterHex && (
        <KeyPill label="master" hex={masterHex} colour="#94a3b8" />
      )}
      {personaHex && (
        <KeyPill label="veil-demo-journalist" hex={personaHex} colour="#7b68ee" />
      )}
    </div>
  )
}

function KeyPill({ label, hex, colour }: { label: string; hex: string; colour: string }) {
  const npub = toNpub(hex)
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
      <span style={{
        fontSize: '0.65rem', padding: '0.1rem 0.35rem',
        background: `${colour}10`, border: `1px solid ${colour}30`,
        color: colour, letterSpacing: '0.06em',
      }}>{label}</span>
      <span style={{ fontSize: '0.72rem', color: secondaryText, fontFamily: 'monospace' }}>
        {npub.slice(0, 20)}…{npub.slice(-6)}
      </span>
      <span style={{ fontSize: '0.68rem', color: secondaryText, fontFamily: 'monospace' }}>
        ({truncate(hex, 6)})
      </span>
    </div>
  )
}

// ─── detail panel ─────────────────────────────────────────────────────────────

const publicationStatus: Record<RelayPublication, { message: string; colour: string }> = {
  accepted: { message: 'Relay accepted this event.', colour: '#4ade80' },
  refused: { message: 'The relay refused this publication.', colour: '#f87171' },
  unconfirmed: { message: 'Publication is unconfirmed. The event may be public.', colour: '#facc15' },
  'not-sent': { message: 'The relay connection failed before sending the event.', colour: '#f87171' },
}

function DetailPanel({ id, ev, onClose, onPublish, publishing, publication }: {
  id: string
  ev: RelayEvent
  onClose: () => void
  onPublish?: () => void
  publishing: boolean
  publication?: RelayPublication
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  const headingId = useId()
  useEffect(() => { heading.current?.focus() }, [ev.id])
  const meta = KIND_META[ev.kind]
  if (!meta) return null

  const rankTag = ev.tags.find(t => t[0] === 'rank')
  const veilRing = ev.tags.find(t => t[0] === 'veil-ring')
  const veilSigs = ev.tags.filter(t => t[0] === 'veil-sig')
  const publishDisabled = publishing || publication === 'accepted'

  return (
    <section id={id} aria-labelledby={headingId} style={{
      flex: '1 1 21rem', minWidth: 0, maxWidth: 520, overflowWrap: 'anywhere',
      padding: '1.2rem',
      background: '#0a0a12',
      border: `1px solid ${meta.colour}40`,
      borderTop: `3px solid ${meta.colour}`,
      alignSelf: 'flex-start',
      position: 'sticky',
      top: '1rem',
      maxHeight: 'calc(100vh - 4rem)',
      overflowY: 'auto',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem', marginBottom: '0.65rem' }}>
        <h2 id={headingId} ref={heading} tabIndex={-1} style={{ margin: 0, fontSize: '1rem', color: '#e0e0e0' }}>
          {isDisclosure(ev) ? 'Identity Disclosure' : meta.label}
        </h2>
        <button
          type="button"
          aria-label="Close event details"
          onClick={onClose}
          style={{
            background: 'none', border: '1px solid #374151', color: secondaryText,
            padding: '0.15rem 0.5rem', cursor: 'pointer', fontSize: '0.75rem',
          }}
        >
          close
        </button>
      </div>
      <div style={{ fontSize: '0.68rem', color: meta.colour, letterSpacing: '0.1em', marginBottom: '0.5rem' }}>{meta.nip}</div>

      <EventHeader ev={ev} meta={meta} />

      {onPublish && (
        <div style={{ display: 'grid', gap: '0.7rem', marginTop: '1rem' }}>
          <p style={{ fontSize: '0.85rem', color: '#c0c0c0' }}>
            Publishing sends this signed event and its public key to the public relay at {RELAY_HOST}.
            {isDisclosure(ev) && ' This event also links the disclosed identities.'}
          </p>
          <button
            type="button"
            onClick={publishDisabled ? undefined : onPublish}
            aria-disabled={publishDisabled}
            style={{ ...relayButtonStyle, cursor: publishDisabled ? 'default' : 'pointer' }}
          >
            {publishing ? 'Waiting for relay' : 'Publish selected event'}
          </button>
          <p role="status" aria-atomic="true" style={{ color: publication && publicationStatus[publication].colour }}>
            {publication && publicationStatus[publication].message}
          </p>
        </div>
      )}

      {/* Plain-English explanation */}
      <div style={{
        padding: '0.7rem 0.8rem',
        background: `${meta.colour}08`,
        borderLeft: `2px solid ${meta.colour}50`,
        marginBottom: '1rem',
        fontSize: '0.82rem',
        color: '#b0b0b0',
        lineHeight: 1.65,
      }}>
        {meta.explain(ev)}
      </div>

      {rankTag && (
        <div style={{
          display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
          padding: '0.3rem 0.7rem',
          background: '#4ade8010',
          border: '1px solid #4ade8040',
          marginBottom: '0.8rem',
        }}>
          <span style={{ fontSize: '0.7rem', color: secondaryText, letterSpacing: '0.08em' }}>RANK</span>
          <span style={{ fontSize: '1.3rem', color: '#4ade80', fontWeight: 700, lineHeight: 1 }}>{rankTag[1]}</span>
          <span style={{ fontSize: '0.75rem', color: secondaryText }}>/ 100</span>
        </div>
      )}

      <TagsTable tags={ev.tags} />

      {/* Ring members */}
      {veilRing && (
        <div style={{ marginTop: '0.8rem' }}>
          <SectionLabel>RING MEMBERS ({veilRing.length - 1})</SectionLabel>
          <div style={{ border: '1px solid #1a1a2e', overflow: 'hidden' }}>
            {veilRing.slice(1).map((pk, i) => (
              <div key={i} style={{
                display: 'flex', gap: '0.3rem 0.5rem', alignItems: 'center', flexWrap: 'wrap',
                padding: '0.25rem 0.5rem',
                borderBottom: i < veilRing.length - 2 ? '1px solid #0f0f1a' : 'none',
              }}>
                <span style={{ fontSize: '0.68rem', color: secondaryText, width: 16, flexShrink: 0 }}>{i + 1}.</span>
                <span style={{ fontSize: '0.72rem', color: secondaryText, fontFamily: 'monospace' }}>
                  {truncate(pk, 10)}
                </span>
                <span style={{ fontSize: '0.68rem', color: secondaryText, fontFamily: 'monospace' }}>
                  {toNpub(pk).slice(0, 16)}…
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Ring signatures */}
      {veilSigs.length > 0 && (
        <div style={{ marginTop: '0.8rem' }}>
          <SectionLabel>RING SIGNATURES ({veilSigs.length})</SectionLabel>
          {veilSigs.map((sig, i) => (
            <SigChip key={i} label={`sig ${i + 1}`} value={sig[1] ?? ''} />
          ))}
        </div>
      )}

      {/* Embedded kind 1 for disclosure (kind 31000, type: ownership-claim) */}
      {isDisclosure(ev) && ev.content && (
        <NestedKind1 content={ev.content} />
      )}

      {/* Content for non-disclosure, non-NIP-46 events */}
      {ev.content && !isDisclosure(ev) && ev.kind !== 24133 && (
        <div style={{ marginTop: '0.8rem' }}>
          <SectionLabel>CONTENT</SectionLabel>
          <pre style={{
            fontSize: '0.72rem', color: secondaryText, whiteSpace: 'pre-wrap',
            wordBreak: 'break-all', background: '#08080d',
            padding: '0.5rem', border: '1px solid #1a1a2e',
            maxHeight: 120, overflowY: 'auto',
          }}>
            {ev.content.length > 400 ? ev.content.slice(0, 400) + '…' : ev.content}
          </pre>
        </div>
      )}

      <RawJson ev={ev} />
    </section>
  )
}

// ─── nak verify block ─────────────────────────────────────────────────────────

function NakVerify({ events }: { events: RelayEvent[] }) {
  const [open, setOpen] = useState(false)

  const persona = events.find(e => e.kind === 31000 || e.kind === 30382)?.pubkey ?? '<persona-pubkey>'
  const subject = events.find(e => e.kind === 31000)?.tags.find(t => t[0] === 'd')?.[1] ?? '<subject-pubkey>'

  const cmds = [
    { label: 'NIP-VA attestation (kind 31000)', cmd: `nak req -k 31000 -a ${persona} -d ${subject} -l 1 ${DEMO_RELAY} | nak verify` },
    { label: 'ring assertion (kind 30382)',      cmd: `nak req -k 30382 -a ${persona} -d ${subject} -l 1 ${DEMO_RELAY} | nak verify` },
    { label: 'identity disclosure (kind 31000, type: ownership-claim)', cmd: `nak req -k 31000 -a ${persona} -d veil-disclosure:master -l 1 ${DEMO_RELAY} | nak verify` },
    { label: 'verifier attestation (kind 31871)', cmd: `nak req -k 31871 -l 5 ${DEMO_RELAY} | nak verify` },
  ]

  return (
    <div style={{ marginTop: '1.5rem', border: '1px solid #1a1a2e' }}>
      <div
        onClick={() => setOpen(o => !o)}
        style={{
          display: 'flex', alignItems: 'center', gap: '0.4rem',
          padding: '0.6rem 0.9rem', cursor: 'pointer',
          fontSize: '0.72rem', color: secondaryText, letterSpacing: '0.08em',
          userSelect: 'none',
        }}
      >
        <span style={{ fontSize: '0.65rem' }}>{open ? '▾' : '▸'}</span>
        VERIFY INDEPENDENTLY WITH NAK
      </div>

      {open && (
        <div style={{ padding: '0 0.9rem 0.9rem' }}>
          <p style={{ fontSize: '0.78rem', color: secondaryText, marginBottom: '0.9rem', lineHeight: 1.65, marginTop: 0 }}>
            <a href="https://github.com/fiatjaf/nak" target="_blank" rel="noreferrer"
              style={{ color: '#7b68ee' }}>nak</a>{' '}
            fetches each event from the relay and pipes it into{' '}
            <code style={{ color: '#9ca3af' }}>nak verify</code>, which checks the Schnorr signature against the event hash.
            Empty output means valid. All three are parameterised replaceable events (kinds 30xxx) — querying by
            author + kind + <code style={{ color: '#9ca3af' }}>d</code> tag fetches the latest version regardless of event ID.
          </p>

          {cmds.map(({ label, cmd }) => (
            <div key={label} style={{ marginBottom: '0.75rem' }}>
              <div style={{ fontSize: '0.68rem', color: secondaryText, marginBottom: '0.25rem', letterSpacing: '0.05em' }}>
                {label}
              </div>
              <pre style={{
                fontSize: '0.72rem', color: '#9ca3af', background: '#08080d',
                padding: '0.5rem 0.7rem', border: '1px solid #1a1a2e',
                whiteSpace: 'pre-wrap', wordBreak: 'break-all', margin: 0,
              }}>
                {cmd}
              </pre>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── main component ───────────────────────────────────────────────────────────

const relayButtonStyle = {
  padding: '0.45rem 0.8rem',
  background: '#161326',
  border: '1px solid #655cac',
  color: '#e2dcff',
  fontFamily: 'inherit',
  fontSize: '0.85rem',
  cursor: 'pointer',
}

function serialiseEvents(events: RelayEvent[]): string {
  return JSON.stringify(events.map(ev => {
    const meta = KIND_META[ev.kind]
    return {
      kind: ev.kind,
      label: meta ? (isDisclosure(ev) ? 'Identity Disclosure' : meta.label) : `kind ${ev.kind}`,
      id: ev.id,
      pubkey: ev.pubkey,
      npub: toNpub(ev.pubkey),
      created_at: ev.created_at,
      tags: ev.tags,
      content: ev.content,
      sig: ev.sig,
    }
  }), null, 2)
}

export function Network({ flow }: Props) {
  const panelId = useId()
  const selectedButton = useRef<HTMLButtonElement | null>(null)
  const checkRelayButton = useRef<HTMLButtonElement>(null)
  const [relayEvents, setRelayEvents] = useState<RelayEvent[] | null>(null)
  const [loadingRelay, setLoadingRelay] = useState(false)
  const [relayError, setRelayError] = useState('')
  const [selected, setSelected] = useState<RelayEvent | null>(null)
  const [publishing, setPublishing] = useState(false)
  const [publications, setPublications] = useState<Record<string, RelayPublication>>({})
  const events = relayEvents ?? flow.state.generatedEvents
  const eventJson = useMemo(() => serialiseEvents(events), [events])
  const sentIds = Object.keys(publications).filter(id => publications[id] === 'accepted' || publications[id] === 'unconfirmed')
  const checkDisabled = loadingRelay || publishing || sentIds.length === 0
  const status = loadingRelay
    ? 'Fetching published events'
    : relayEvents === null
      ? `${events.length} events in this session`
      : events.length === 0
        ? 'The relay check returned no matching events.'
        : `${events.length} ${events.length === 1 ? 'event' : 'events'} from ${RELAY_HOST}`

  async function loadRelayEvents() {
    setLoadingRelay(true)
    setRelayError('')
    try {
      const received = await fetchPublishedEvents(sentIds)
      const verified = received
        .filter(event => sentIds.includes(event.id) && verifySignedEvent(event))
        .sort((a, b) => a.created_at - b.created_at)
      setRelayEvents(verified)
      setPublications(previous => {
        const next = { ...previous }
        for (const event of verified) next[event.id] = 'accepted'
        return next
      })
      setSelected(null)
    } catch {
      setRelayError('Could not load events from the relay. Try again.')
    } finally {
      setLoadingRelay(false)
    }
  }

  async function publishEvent(event: RelayEvent) {
    setPublishing(true)
    try {
      const result = await publishToRelay(event)
      setPublications(previous => {
        const earlier = previous[event.id]
        // A failed retry cannot settle whether the relay accepted an earlier send.
        if (earlier === 'accepted' || (earlier === 'unconfirmed' && result !== 'accepted')) return previous
        return { ...previous, [event.id]: result }
      })
    } finally {
      setPublishing(false)
    }
  }

  return (
    <div>
      <p style={{ color: '#c0c0c0', fontSize: '1.1rem', marginBottom: '0.8rem', lineHeight: 1.7 }}>
        Inspect a signed event to see its public key, tags and proofs.
        The walkthrough keeps events in this session until you choose to publish.
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', marginBottom: '0.8rem' }}>
        <button
          ref={checkRelayButton}
          type="button"
          onClick={checkDisabled ? undefined : loadRelayEvents}
          aria-disabled={checkDisabled}
          style={{ ...relayButtonStyle, cursor: checkDisabled ? 'default' : 'pointer' }}
        >
          Check relay for sent events
        </button>
        {relayEvents !== null && (
          <button type="button" onClick={() => {
            setRelayEvents(null)
            setSelected(null)
            setRelayError('')
            checkRelayButton.current?.focus()
          }} disabled={loadingRelay} style={relayButtonStyle}>
            Show this session
          </button>
        )}
        <span style={{ color: '#9ca3af', alignSelf: 'center', fontSize: '0.85rem' }}>{RELAY_HOST}</span>
      </div>
      {relayError && <p role="alert" style={{ color: '#f87171', marginBottom: '0.8rem' }}>{relayError}</p>}

      {/* Status bar */}
      <div style={{
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.6rem',
        marginBottom: '1rem',
        padding: '0.5rem 0.8rem',
        background: '#0d0d14',
        border: '1px solid #1a1a2e',
      }}>
        <div style={{
          width: 7, height: 7, borderRadius: '50%',
          background: events.length > 0 ? '#4ade80' : '#facc15',
          flexShrink: 0,
        }} />
        <span role="status" style={{ fontSize: '0.82rem', color: '#9ca3af', flex: 1 }}>{status}</span>
        {events.length > 0 && (
          <ClipboardCopy value={eventJson} valueLabel="Signed event JSON" label="Copy all" rows={6} />
        )}
      </div>

      {/* Identity strip — appears once we have events */}
      <IdentityStrip events={events} />

      <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap' }}>
        {/* Event list */}
        <div style={{ flex: '1 1 18rem', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
          {events.map(ev => {
            const meta = KIND_META[ev.kind]
            if (!meta) return null
            const isSelected = selected?.id === ev.id
            const rankTag = ev.tags.find(t => t[0] === 'rank')
            const veilSigs = ev.tags.filter(t => t[0] === 'veil-sig')

            return (
              <button
                key={ev.id}
                type="button"
                aria-expanded={isSelected}
                aria-controls={isSelected ? panelId : undefined}
                aria-label={`Inspect ${ev.kind === 30382 ? 'ring assertion' : isDisclosure(ev) ? 'identity disclosure' : meta.label}`}
                onClick={event => {
                  selectedButton.current = event.currentTarget
                  setSelected(isSelected ? null : ev)
                }}
                style={{
                  padding: '0.65rem 0.9rem',
                  background: isSelected ? `${meta.colour}0c` : '#08080f',
                  border: isSelected ? `1px solid ${meta.colour}50` : '1px solid #151520',
                  borderLeft: `3px solid ${meta.colour}`,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  textAlign: 'left',
                }}
              >
                <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <span style={{
                      fontSize: '0.65rem', padding: '0.1rem 0.35rem',
                      background: `${meta.colour}15`, border: `1px solid ${meta.colour}40`,
                      color: meta.colour, letterSpacing: '0.05em',
                    }}>
                      {ev.kind}
                    </span>
                    <span style={{ fontSize: '0.85rem', color: '#d0d0d0', fontWeight: 500 }}>
                      {isDisclosure(ev) ? 'Identity Disclosure' : meta.label}
                    </span>
                    {rankTag && (
                      <span style={{ fontSize: '0.75rem', color: '#4ade80', fontWeight: 600 }}>
                        rank {rankTag[1]}
                      </span>
                    )}
                    {veilSigs.length > 0 && (
                      <span style={{ fontSize: '0.72rem', color: '#d97706' }}>
                        {veilSigs.length} ring sigs
                      </span>
                    )}
                    <span style={{
                      fontSize: '0.6rem', padding: '0.05rem 0.3rem',
                      border: `1px solid ${meta.colour}25`, color: meta.colour,
                      letterSpacing: '0.07em',
                    }}>
                      {isDisclosure(ev) ? 'VOLUNTARY' : meta.badge}
                    </span>
                  </span>
                  <span style={{ fontSize: '0.68rem', color: secondaryText, flexShrink: 0, marginLeft: '0.5rem' }}>
                    {formatTime(ev.created_at)}
                  </span>
                </span>
                <span style={{ display: 'block', fontSize: '0.72rem', color: '#9ca3af', marginTop: '0.25rem', fontFamily: 'monospace' }}>
                  {truncate(ev.id, 14)}
                </span>
              </button>
            )
          })}

        </div>

        {/* Detail panel */}
        {selected && (
          <DetailPanel
            id={panelId}
            ev={selected}
            onClose={() => {
              setSelected(null)
              selectedButton.current?.focus()
            }}
            onPublish={relayEvents === null ? () => void publishEvent(selected) : undefined}
            publishing={publishing || loadingRelay}
            publication={publications[selected.id]}
          />
        )}
      </div>

      {relayEvents && relayEvents.length > 0 && <NakVerify events={relayEvents} />}
    </div>
  )
}
