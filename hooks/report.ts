// What one finished turn measured. register.ts fills this in; formatReport turns it into the note.

export type Stats = {
  /** Wall-clock length of the turn: model time + tools running + any compaction. */
  durationMs: number
  /** How many model calls (API requests) the turn made: 1 + one per round of tool results. */
  calls: number
  /** Input tokens served from the prompt cache (cheap: ~0.1x). */
  cacheRead: number
  /** Input tokens processed fresh and stored in the cache for next time (~1.25x-2x, once). */
  cacheWrite: number
  /** Input tokens processed with no caching at all (1x). */
  fresh: number
  /** Tokens the model generated: thinking + visible text + tool calls (~5x input). */
  output: number
  /** Which model answered. */
  model?: string
  /** Subagents that ran during this turn, and what they used (not included above). */
  subagents: { runs: number; input: number; output: number }
  /** 'answer' | 'aborted' | 'refusal' | 'error'. */
  reason: string
}

/** 12345 -> "12.3k", 950 -> "950". */
export const k = (n: number): string =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${n}`

// Round first, then split, so 119.6 s reads "2 min 0 s", not "1 min 60 s".
export const seconds = (ms: number): string => {
  const tenths = Math.round(ms / 100)
  if (tenths < 600) return `${(tenths / 10).toFixed(1)} s`
  const total = Math.round(ms / 1000)
  return `${Math.floor(total / 60)} min ${total % 60} s`
}

/**
 * The note shown under each reply.
 *
 * TODO(you): this is the part of the mod you'll look at after every reply, so it's yours to shape.
 * The default below works but is plain. Things to decide:
 *   - One line or several? One line stays out of the way; a small table teaches more.
 *   - Show all three input parts, or just total input plus a "cache hit %"?
 *   - Show calls, the model, subagents only when they're interesting (e.g. calls > 1)?
 *   - A rough cost estimate? If so, label it "estimate": the real bill is the server's.
 */
export function formatReport(s: Stats): string {
  const input = s.cacheRead + s.cacheWrite + s.fresh
  return (
    `⏱ ${seconds(s.durationMs)} · ${s.calls} call${s.calls === 1 ? '' : 's'} · ` +
    `in ${k(input)} (cache read ${k(s.cacheRead)}, written ${k(s.cacheWrite)}, new ${k(s.fresh)}) · ` +
    `out ${k(s.output)}`
  )
}
