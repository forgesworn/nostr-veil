import { useEffect, useState } from 'react'
import { createTrustCircle, type ProofVerification } from 'nostr-veil/proof'
import type { EventTemplate } from 'nostr-veil/nip85'
import { signEvent, type SignedEvent } from '../../../src/signing.js'
import { signWithBark } from '../signer.js'
import { hexToBytes, bytesToHex } from '@noble/hashes/utils.js'
import { fromNsec, derive } from 'nsec-tree/core'
import { journalists } from '../data/journalists.js'
import { Tip } from '../components/Tooltip.js'
import { useRelay } from '../components/RelayProvider.js'
import { CONTRIBUTOR_COUNT, type useVeilFlow } from '../hooks/useVeilFlow.js'

interface Props { flow: ReturnType<typeof useVeilFlow> }

const VERIFY_TIMEOUT_MS = 10_000

const verificationChecks = [
  'Read the member public keys from the veil-ring tag',
  'Read the anonymous signatures from the veil-sig tags',
  'Verify each ring signature against the circle',
  'Check key images for duplicate signers',
  'Check the signer threshold and recompute the score',
]

function signVerifierAttestation(assertion: SignedEvent, verification: ProofVerification, demoKey: string): SignedEvent {
  const root = fromNsec(hexToBytes(demoKey))
  try {
    const verifier = derive(root, 'nostr:persona:verifier', 0)
    const subject = assertion.tags.find(tag => tag[0] === 'd')?.[1] ?? ''
    return signEvent({
      kind: 31871,
      tags: [
        ['d', `veil-attest:${subject}`],
        ['a', `30382:${assertion.pubkey}:${subject}`],
        ['s', 'valid'],
        ['proof-type', 'lsag-ring-signature'],
      ],
      content: `Verification: ${verification.distinctSigners} distinct signers in a circle of ${verification.circleSize}.`,
    }, bytesToHex(verifier.privateKey))
  } finally {
    root.destroy()
  }
}

export function Verification({ flow }: Props) {
  const { addLogEntry } = useRelay()
  const [result, setResult] = useState<ProofVerification | null>(null)
  const [signing, setSigning] = useState(false)
  const [signingError, setSigningError] = useState('')
  const [signedAssertion, setSignedAssertion] = useState<SignedEvent>()
  const [savedAttestation, setSavedAttestation] = useState(false)
  const [verificationError, setVerificationError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    let worker: Worker | undefined
    let timeout: number | undefined

    const stop = () => {
      if (!active) return false
      active = false
      window.clearTimeout(timeout)
      worker?.terminate()
      return true
    }

    const fail = (message: string) => {
      if (stop()) setVerificationError(message)
    }
    const handleWorkerError = () => fail('The walkthrough could not verify this proof.')

    const receiveProof = ({ data: verification }: MessageEvent<ProofVerification>) => {
      if (!stop()) return
      setResult(verification)
      flow.setProofResult(verification)

      addLogEntry({
        kind: 30382, subject: '', anonymous: false,
        timestamp: Math.floor(Date.now() / 1000),
        description: `Verification complete: ${verification.valid ? 'VALID' : 'INVALID'}. ${verification.distinctSigners} distinct signers in a circle of ${verification.circleSize}. ${verification.errors.length === 0 ? 'No errors.' : verification.errors.join(', ')}`,
      })

      if (flow.state.identityMode === 'demo' && verification.valid) {
        const assertion = flow.state.generatedEvents.find(event => event.kind === 30382)
        if (assertion) {
          try {
            const selected = flow.state.selectedJournalistIndex ?? 0
            flow.addGeneratedEvent(signVerifierAttestation(assertion, verification, journalists[selected].privateKey))
          } catch {
            setSigningError('The demo could not create the verifier attestation.')
          }
        }
      }
    }

    // Let React finish the Strict Mode cleanup before creating a worker.
    queueMicrotask(() => {
      if (!active) return
      try {
        const event = flow.state.aggregatedEvent as EventTemplate
        const circle = createTrustCircle(journalists.map(journalist => journalist.publicKey))
        worker = new Worker(new URL('../verify-worker.ts', import.meta.url), { type: 'module' })
        worker.onmessage = receiveProof
        worker.onerror = handleWorkerError
        worker.onmessageerror = handleWorkerError
        timeout = window.setTimeout(() => fail('Proof verification timed out.'), VERIFY_TIMEOUT_MS)
        addLogEntry({
          kind: 30382, subject: '', anonymous: false,
          timestamp: Math.floor(Date.now() / 1000),
          description: 'Verification started. Reading veil-ring and veil-sig tags from the ring-endorsed NIP-85 event.',
        })
        worker.postMessage({ event, circleId: circle.circleId, maxSignatureWork: circle.members.length * CONTRIBUTOR_COUNT })
      } catch {
        handleWorkerError()
      }
    })

    return () => { stop() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt])

  async function signAssertion() {
    const nostr = window.nostr
    if (!nostr) {
      setSigningError('Reconnect Bark to sign the assertion.')
      return
    }
    setSigning(true)
    setSigningError('')
    try {
      const template = flow.state.aggregatedEvent as EventTemplate
      const event = await signWithBark(nostr, {
        kind: template.kind,
        tags: template.tags,
        content: template.content,
        created_at: Math.floor(Date.now() / 1000),
      })
      flow.addGeneratedEvent(event)
      setSignedAssertion(event)
      addLogEntry({
        kind: 30382, subject: '', anonymous: false,
        timestamp: event.created_at,
        description: 'Bark signed the assertion for local review.',
      })
    } catch {
      setSigningError('Bark could not sign this assertion. Check your signer and try again.')
    } finally {
      setSigning(false)
    }
  }

  function saveAttestation() {
    if (!signedAssertion || !result?.valid) return
    try {
      const member = journalists[flow.state.selectedJournalistIndex ?? 0]
      flow.addGeneratedEvent(signVerifierAttestation(signedAssertion, result, member.privateKey))
      setSavedAttestation(true)
      setSigningError('')
    } catch {
      setSigningError('The demo could not create the verifier attestation.')
    }
  }

  return (
    <div>
      <p style={{ color: '#c0c0c0', fontSize: '1.15rem', marginBottom: '0.5rem', lineHeight: 1.7 }}>
        <strong style={{ color: '#e0e0e0' }}>Trust without identity.</strong> Anyone can verify this event came
        from distinct members of the practice circle. The verifier checks that the signed values give the reported score.
      </p>
      <p style={{ color: '#9ca3af', fontSize: '1rem', marginBottom: '2rem', lineHeight: 1.6 }}>
        This is what <code style={{ color: '#7b68ee', background: '#0d0d14', padding: '2px 6px' }}>nostr-veil verify</code> does:
        extract the <Tip term="veil-ring" /> (the circle), parse each <Tip term="veil-sig" /> (anonymous signatures), verify every
        <Tip term="LSAG" /> signature against the ring, and check <Tip term="key image">key images</Tip> for double-signers.
      </p>

      <div style={{ display: 'flex', gap: '3rem', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: '0.9rem', color: '#b0b0b0', letterSpacing: '0.1em', marginBottom: '1rem' }}>
            VERIFICATION CHECKS
          </div>

          <ul style={{ margin: '0 0 2rem', paddingInlineStart: '1.25rem', color: '#c0c0c0', lineHeight: 1.7 }}>
            {verificationChecks.map(check => (
              <li key={check}>{check}</li>
            ))}
          </ul>

          {result && (
            <div style={{ display: 'flex', gap: '0.8rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                disabled={signing}
                onClick={() => {
                  addLogEntry({ kind: 0, subject: '', anonymous: false, timestamp: Math.floor(Date.now() / 1000), separator: 'THE REVEAL' })
                  flow.next()
                }}
                style={{
                  padding: '0.7rem 2rem',
                  background: '#7b68ee',
                  border: '1px solid #7b68ee',
                  color: '#08080d',
                  fontFamily: 'inherit',
                  fontSize: '0.8rem',
                  fontWeight: 500,
                  cursor: 'pointer',
                  letterSpacing: '0.08em',
                }}
              >
                CONTINUE
              </button>

              {result.valid && !signedAssertion && flow.state.identityMode === 'heartwood' && (
                <button onClick={signAssertion} disabled={signing} style={{
                  padding: '0.7rem 2rem',
                  border: '1px solid #10b981',
                  background: 'transparent',
                  color: '#10b981',
                  fontFamily: 'inherit',
                  cursor: 'pointer',
                }}>
                  {signing ? 'Waiting for Bark' : 'Sign assertion with Bark'}
                </button>
              )}

              {signedAssertion && !savedAttestation && (
                <button onClick={saveAttestation} style={{
                  padding: '0.7rem 2rem',
                  border: '1px solid #06b6d4',
                  background: 'transparent',
                  color: '#06b6d4',
                  fontFamily: 'inherit',
                  cursor: 'pointer',
                }}>
                  Create verifier attestation
                </button>
              )}
            </div>
          )}
          {savedAttestation && <p role="status">Verifier attestation saved in this session.</p>}
          {signingError && <p role="alert" style={{ color: '#f87171' }}>{signingError}</p>}
          {verificationError && (
            <>
              <p role="alert" style={{ color: '#f87171' }}>{verificationError}</p>
              <button
                type="button"
                onClick={() => {
                  setVerificationError('')
                  setAttempt(current => current + 1)
                }}
                style={{
                  padding: '0.7rem 2rem',
                  background: '#7b68ee',
                  border: '1px solid #7b68ee',
                  color: '#08080d',
                  fontFamily: 'inherit',
                  fontSize: '0.8rem',
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                Retry verification
              </button>
            </>
          )}
        </div>

        <div style={{ minWidth: 0 }}>
          <div role="status" aria-atomic="true">
            {result && (
              <div style={{
                padding: '2rem',
                background: result.valid ? 'rgba(74, 222, 128, 0.05)' : 'rgba(248, 113, 113, 0.05)',
                border: result.valid ? '2px solid rgba(74, 222, 128, 0.3)' : '2px solid rgba(248, 113, 113, 0.3)',
                textAlign: 'center',
                marginBottom: '2rem',
              }}>
                <div aria-hidden="true" style={{
                  width: 64, height: 64,
                  borderRadius: '50%',
                  background: result.valid ? 'rgba(74, 222, 128, 0.15)' : 'rgba(248, 113, 113, 0.15)',
                  border: result.valid ? '2px solid #4ade80' : '2px solid #f87171',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto 1rem',
                  fontSize: '1.5rem',
                }}>
                  {result.valid ? '\u2713' : '\u2717'}
                </div>
                <div style={{
                  fontSize: '1.2rem',
                  fontWeight: 600,
                  color: result.valid ? '#4ade80' : '#f87171',
                  letterSpacing: '0.15em',
                  marginBottom: '0.3rem',
                }}>
                  {result.valid ? 'VALID' : 'INVALID'}
                </div>
                <div style={{ fontSize: '0.95rem', color: '#c0c0c0' }}>
                  {result.valid ? 'Ring signature proof verified' : 'The ring signature proof failed verification'}
                </div>
              </div>
            )}
            {!result && !verificationError && (
              <div style={{
                padding: '2rem',
                background: '#0d0d14',
                border: '1px dashed #1a1a2e',
                textAlign: 'center',
                fontSize: '0.85rem',
                color: '#9ca3af',
              }}>
                Verifying the proof…
              </div>
            )}
          </div>

          {result && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              <StatRow label="Circle size" value={String(result.circleSize)} />
              <StatRow label="Threshold" value={`${result.threshold} / ${result.circleSize}`} />
              <StatRow label="Distinct signers" value={String(result.distinctSigners)} />
              <StatRow label="Errors" value={result.errors.length === 0 ? 'None' : result.errors.join(', ')} error={result.errors.length > 0} />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function StatRow({ label, value, error }: { label: string; value: string; error?: boolean }) {
  return (
    <div style={{
      display: 'flex',
      justifyContent: 'space-between',
      padding: '0.5rem 0.8rem',
      background: '#0d0d14',
      border: '1px solid #1a1a2e',
    }}>
      <span style={{ fontSize: '0.95rem', color: '#b0b0b0' }}>{label}</span>
      <span style={{ fontSize: '1rem', color: error ? '#f87171' : '#e0e0e0', fontWeight: 500 }}>{value}</span>
    </div>
  )
}
