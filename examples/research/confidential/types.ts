// Private JSON records for the synthetic experiment. No Nostr event kind.
export interface TrusteeKey {
  point: string
  possession: string
}

export interface ConfidentialElection {
  round: string
  question: string
  opensAt: number
  closesAt: number
  voters: string[]
  collector: string
  trustees: TrusteeKey[]
}

export interface Ciphertext {
  pad: string
  data: string
  proof: [string, string, string, string]
}

export interface EncryptedBallot extends Ciphertext {
  image: string
  c0: string
  responses: string[]
}

export interface Receipt {
  id: string
  receivedAt: number
  signature: string
}

export interface Share {
  trustee: string
  factor: string
  proof: [string, string]
}

export interface ConfidentialReport {
  eligible: number
  turnout: number
  ayes: number
  noes: number
  threshold: number
  witnesses: number
  splitRejected: boolean
  trustees: number
  verified: boolean
  singleShareRejected: boolean
  earlyReleaseRejected: boolean
  replayRejected: boolean
  omissionRejected: boolean
  invalidChoiceRejected: boolean
}
