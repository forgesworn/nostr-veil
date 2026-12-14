// Signed wording and order from KithMoot's collective requests v0.1.1.
// Short labels belong to the demo and are never used as proof subjects.
export const choices = [
  { id: 'recap', title: 'Written recap', target: 3, statement: 'Ask the host for a human-written recap in this room only.' },
  { id: 'break', title: 'Short break', target: 3, statement: 'Ask the host to offer this room a five-minute break.' },
  { id: 'ballot', title: 'Secret ballot', target: 5, statement: 'Ask the host to arrange a secret ballot for this room.' },
  { id: 'follow-up', title: 'Follow-up', target: 3, statement: 'Ask the host to arrange a follow-up meeting for this room.' },
] as const

export type Choice = typeof choices[number]
export type Action = Choice['id']
