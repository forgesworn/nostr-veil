// Only the chosen exercise runs. Private working state dies with this worker.
async function run(id: string) {
  switch (id) {
    case 'reader': return { id, report: (await import('../../../examples/research/reader.js')).runReader() } as const
    case 'inclusion': return { id, report: await (await import('../../../examples/research/inclusion.js')).runInclusion() } as const
    case 'blind': return { id, report: await (await import('../../../examples/research/blind.js')).runBlind() } as const
    case 'hidden': return { id, report: await (await import('../../../examples/research/hidden.js')).runHidden() } as const
    case 'roster': {
      const { runRoster } = await import('../../../examples/research/roster.js')
      const { practiceClub } = await import('../../../examples/research/club.js')
      const { replayJourney } = await import('../../../examples/research/journey.js')
      const { default: sample } = await import('../../../examples/research/roster/journey.json')
      return { id, report: { ...runRoster(), club: await practiceClub(), journey: replayJourney(sample) } } as const
    }
    case 'confidential': return { id, report: (await import('../../../examples/research/confidential.js')).runConfidential() } as const
    case 'scale': return { id, report: (await import('../../../examples/research/scale.js')).runScale() } as const
    default: throw new Error('Unknown experiment')
  }
}

export type ResearchRun = Awaited<ReturnType<typeof run>>
self.onmessage = ({ data }: MessageEvent<string>) => {
  void run(data).then(result => self.postMessage(result)).catch(() => self.postMessage(null))
}
