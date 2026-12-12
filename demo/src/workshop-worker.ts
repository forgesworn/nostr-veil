import { simulateWorkshop, type Sample } from '../../examples/workshop/simulate.js'
import { verifyWorkshop, workshopSeconds, type WorkshopRule } from '../../examples/workshop/verify.js'

self.onmessage = ({ data }: MessageEvent<{ rule: WorkshopRule, sample: Sample, opensAt: number }>) => {
  const { plan, evidence } = simulateWorkshop(data.rule, data.sample, data.opensAt)
  const result = verifyWorkshop(plan, evidence, data.opensAt)
  self.postMessage({ plan, evidence, result, closesAt: plan.opensAt + workshopSeconds })
}
