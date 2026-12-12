// The subset of @digitalbazaar/bbs-signatures 3.1.0 used by this experiment.
declare module '@digitalbazaar/bbs-signatures' {
  interface Suite {
    ciphersuite: 'BLS12-381-SHA-256'
  }
  interface Statement extends Suite {
    publicKey: Uint8Array
    header: Uint8Array
  }
  interface Disclosure extends Statement {
    presentationHeader: Uint8Array
    disclosedMessageIndexes: number[]
  }
  export function generateKeyPair(options: Suite): Promise<{ publicKey: Uint8Array, secretKey: Uint8Array }>
  export function sign(options: Statement & {
    secretKey: Uint8Array
    messages: Uint8Array[]
  }): Promise<Uint8Array>
  export function deriveProof(options: Disclosure & {
    signature: Uint8Array
    messages: Uint8Array[]
  }): Promise<Uint8Array>
  export function verifyProof(options: Disclosure & {
    proof: Uint8Array
    disclosedMessages: Uint8Array[]
  }): Promise<boolean>
}
