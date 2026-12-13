// This local preflight grants nothing. Only a committed 'admit' at the
// shared store may open a door. The session binding stays with the host.
import { checkPresentation, type Context } from './verify.js'

export function forward(context: Context, proof: unknown) {
  if (!checkPresentation(context, proof, new Set())) throw new Error('Invalid presentation')
  return { nonce: context.request.nonce, proof }
}
