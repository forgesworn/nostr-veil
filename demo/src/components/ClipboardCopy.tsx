import { useEffect, useRef, useState, type CSSProperties } from 'react'

interface Props {
  value: string
  valueLabel: string
  label?: string
  rows?: number
}

const visuallyHidden: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap',
}

export function ClipboardCopy({ value, valueLabel, label = 'Copy', rows = 2 }: Props) {
  const [status, setStatus] = useState<'idle' | 'copying' | 'copied' | 'manual'>('idle')
  const attempt = useRef(0)
  const resetTimer = useRef<number | undefined>(undefined)

  useEffect(() => {
    setStatus('idle')
    return () => {
      attempt.current++
      window.clearTimeout(resetTimer.current)
    }
  }, [value])

  async function copy() {
    if (status === 'copying') return
    const current = ++attempt.current
    window.clearTimeout(resetTimer.current)
    setStatus('copying')

    let outcome: 'copied' | 'manual' = 'copied'
    try {
      await navigator.clipboard.writeText(value)
    } catch {
      outcome = 'manual'
    }
    if (attempt.current !== current) return

    setStatus(outcome)
    if (outcome === 'copied') {
      resetTimer.current = window.setTimeout(() => setStatus('idle'), 1500)
    }
  }

  const copied = status === 'copied'
  const manual = status === 'manual'
  const buttonText = copied ? 'Copied' : status === 'copying' ? 'Copying…' : label

  return (
    <>
      <button
        type="button"
        aria-label={`${buttonText} ${valueLabel}`}
        aria-disabled={status === 'copying'}
        onClick={copy}
        style={{
          background: copied ? 'rgba(74, 222, 128, 0.1)' : 'none',
          border: `1px solid ${copied ? 'rgba(74, 222, 128, 0.3)' : '#374151'}`,
          color: copied ? '#4ade80' : '#9ca3af',
          minHeight: 28,
          padding: '0.2rem 0.6rem',
          cursor: status === 'copying' ? 'wait' : 'pointer',
          fontSize: '0.75rem',
          fontFamily: "'JetBrains Mono', monospace",
          textTransform: 'uppercase',
          flexShrink: 0,
        }}
      >
        {buttonText}
      </button>
      <span role="status" aria-atomic="true" style={manual ? { flexBasis: '100%', color: '#facc15', fontSize: '0.85rem' } : visuallyHidden}>
        {manual ? 'Clipboard access failed. Select the text to copy it manually.' : copied ? `${valueLabel} copied.` : ''}
      </span>
      {manual && (
        <textarea
          aria-label={valueLabel}
          readOnly
          value={value}
          rows={rows}
          onFocus={event => event.currentTarget.select()}
          style={{
            flexBasis: '100%', width: '100%', minWidth: 0, boxSizing: 'border-box',
            background: '#0d0d14', border: '1px solid #655cac', color: '#e2dcff',
            padding: '0.5rem', fontFamily: 'monospace', fontSize: '1rem', resize: 'vertical',
          }}
        />
      )}
    </>
  )
}
