import type { UseCaseResult } from '../../../examples/use-cases/_shared.js'

// Only load the selected example. The portable build supplies the same map
// with lazy imports compiled into the file instead of separate network chunks.
export const recipes = import.meta.glob<{ result: UseCaseResult }>([
  '../../../examples/use-cases/*.ts', '!../../../examples/use-cases/_*.ts',
])
