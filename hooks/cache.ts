import type { TurnUsage } from 'claude-code'
import type { LastCall, Rebuilt } from '../types'

const MINUTE = 60_000
/** Smaller losses are not worth a line on the receipt. */
const FLOOR = 10_000

/** The record to compare the next call with. */
export function remember(prev: LastCall | null, u: TurnUsage, messages: number, at: number): LastCall {
  // Only a call that wrote to the cache says how long it lasts. Until one does, assume the shorter life.
  const lifeMs = u.ephemeral_1h_input_tokens ? 60 * MINUTE : u.ephemeral_5m_input_tokens ? 5 * MINUTE : prev?.lifeMs ?? 5 * MINUTE
  return { cached: u.cache_read_input_tokens + u.cache_creation_input_tokens, lifeMs, messages, model: u.model, at }
}

/** What this call had to read again. `startedAt` is when it was sent. Undefined on a normal call. */
export function rebuilt(prev: LastCall | null, u: TurnUsage, messages: number, startedAt: number): Rebuilt | undefined {
  // Fewer messages than before: the chat was compacted, rewound or cleared. A smaller cache is expected then.
  if (!prev || messages < prev.messages) return undefined
  const read = u.cache_read_input_tokens
  const prompt = read + u.cache_creation_input_tokens + u.input_tokens
  const tokens = Math.min(prev.cached, prompt) - read
  if (tokens < FLOOR || read >= prev.cached / 2) return undefined
  if (u.model !== prev.model) return { tokens, why: 'model' }
  const idleMs = startedAt - prev.at
  return idleMs >= prev.lifeMs ? { tokens, why: 'idle', idleMs } : { tokens }
}

/** One reply's rebuilt calls as one: all their tokens, under the cause of the largest. */
export function together(list: readonly Rebuilt[]): Rebuilt | undefined {
  const [largest] = [...list].sort((a, b) => b.tokens - a.tokens)
  return largest && { ...largest, tokens: list.reduce((sum, r) => sum + r.tokens, 0) }
}
