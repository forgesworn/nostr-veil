import { runPracticeVote } from './practice-vote.js'

self.onmessage = ({ data }: MessageEvent<boolean>) => {
  void runPracticeVote(data).then(result => self.postMessage(result)).catch(() => self.postMessage(null))
}
