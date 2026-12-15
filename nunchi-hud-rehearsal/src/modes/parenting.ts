import type { AppMode } from '../hud/modes'
import { bestReplyIndex } from '../hud/controller'
import { decodeNuance, type NuanceResult } from '../services/nuanceEngine'

// The packaged app uses the team relay. Transform both stages before they
// reach the shared presenter, so a choice list never flashes in parenting.
export function parentingMessage(result: NuanceResult): NuanceResult {
  const s = result.suggestion
  if (s?.kind === 'message') return result
  const items = s?.items ?? result.replies
  const index = s?.preferred ?? bestReplyIndex(result.likability)
  const pick = index >= 0 && index < items.length ? index : 0
  const text = items[pick]?.trim()
  if (!text) return result
  const reason = s?.reasons?.[pick]?.trim() || s?.reason || result.intent
  return {
    ...result, replies: [text], likability: [result.likability[pick] ?? 0],
    suggestion: { kind: 'message', reason, text },
  }
}

const decodeParenting: NonNullable<AppMode['decode']> = async (transcript, mode, turns, extra) => {
  // Only the Vite app supplies these options. Node's evaluation runner
  // selects its own engine and must be able to enumerate every mode.
  const { LLM_OPTIONS } = await import('../services/llmConfig')
  const result = await decodeNuance(transcript, mode, {
    ...LLM_OPTIONS, turns, hint: extra?.hint ?? null, gapMs: extra?.gapMs ?? null,
    shownReplies: extra?.shownReplies,
    onEarly: early => extra?.onEarly?.(parentingMessage(early)),
  })
  return parentingMessage(result)
}

export const parenting: AppMode = {
  key: 'parenting', mode: 'PARENT', label: '육아',
  decode: import.meta.env?.MODE ? decodeParenting : undefined,
}
