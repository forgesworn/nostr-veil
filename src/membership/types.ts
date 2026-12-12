/** Private. Map one entitlement to one random, stable seatId in the organiser's records. */
export interface MembershipSeat {
  readonly pubkey: string
  readonly seatId: string
}

export interface MembershipPolicy {
  readonly name: string
  readonly purpose: string
  readonly profileIds: readonly string[]
  readonly registrar: string
  readonly reviewer: string
  readonly sponsorsRequired: number
  readonly termSeconds: number
  readonly requestSeconds: number
}

export interface MembershipRecord extends MembershipSeat {
  readonly status: 'member' | 'refused' | 'revoked' | 'upheld' | 'cleared'
  readonly expiresAt: number | null
}

/** Trusted, private storage. Only share the output of membershipManifest with readers. */
export interface MembershipRegistry {
  readonly version: 1
  readonly id: string
  readonly revision: number
  readonly changedAt: number
  readonly rosterIssuedAt: number
  readonly policy: MembershipPolicy
  readonly records: readonly MembershipRecord[]
  readonly lastCircleId: string
  readonly supersedes: string | null
}

export type MembershipAction = 'join' | 'renew' | 'revoke' | 'appeal'
export type MembershipIntent =
  | 'invite' | 'accept' | 'eligible' | 'refuse' | 'sponsor'
  | 'revoke' | 'appeal' | 'uphold' | 'overturn'

/** Private, short-lived challenge. All signers see and sign the same request. */
export interface MembershipRequest {
  readonly version: 1
  readonly registryId: string
  readonly revision: number
  readonly rosterHash: string
  readonly action: MembershipAction
  readonly pubkey: string
  readonly seatCommitment: string
  readonly nonce: string
  readonly issuedAt: number
  readonly expiresAt: number
  readonly termEndsAt: number | null
  readonly sponsorsRequired: number
}

export interface MembershipSignature {
  readonly intent: MembershipIntent
  readonly pubkey: string
  readonly sig: string
}

/** Expectations obtained independently of an incoming invitation. */
export interface MembershipInvitationContext {
  readonly registryId: string
  readonly registrar: string
  readonly rosterHash: string
  readonly pubkey: string
  readonly action: 'join' | 'renew'
}
