import { generate, type GenerateRequest } from './generator'
import { dealTraining } from './training'

export type TrainingRequest = { kind: 'training'; seed: number; budgetMs: number }

export type TrainingResult =
  | {
      ok: true
      kind: 'training'
      mines: Uint8Array
      revealed: Uint8Array
      flagged: Uint8Array
      goalSafe: Uint8Array
      goalMine: Uint8Array
    }
  | { ok: false; kind: 'training' }

self.onmessage = (event: MessageEvent<GenerateRequest | TrainingRequest>) => {
  const data = event.data
  if ('kind' in data) {
    const deal = dealTraining(data.seed, data.budgetMs)
    const result: TrainingResult = deal
      ? {
          ok: true,
          kind: 'training',
          mines: deal.mines,
          revealed: deal.revealed,
          flagged: deal.flagged,
          goalSafe: deal.goalSafe,
          goalMine: deal.goalMine,
        }
      : { ok: false, kind: 'training' }
    self.postMessage(result)
    return
  }
  self.postMessage(generate(data))
}
