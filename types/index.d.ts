/** Every token of the session so far, main replies and subagents together. */
export type Total = { input: number; output: number }

/** The main conversation's last model call: how much of it is in the cache, for how long, and what it was. */
export type LastCall = { cached: number; lifeMs: number; messages: number; model: string; at: number }

/** Tokens that should have come from the cache but were read again, and why, when that is known. */
export type Rebuilt = { tokens: number; why?: 'model' | 'idle'; idleMs?: number }

/** What one finished turn measured: numbers and names only, since it is kept with the conversation. */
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
  /** Claude Code reported no token counts for this reply (interrupted, or an API error): the four above are not known. */
  noUsage?: true
  /** Which model answered. */
  model?: string
  /** How hard Claude was asked to think, at the reply's first and last model call. Absent unless both have a name. */
  effort?: [first: string, last: string]
  /** What the reply had to read again because the cache was rebuilt. Absent on a normal reply. */
  rebuilt?: Rebuilt
  /** Subagents that ended since the last reply, and what they used (not included above). */
  subagents: { runs: number; input: number; output: number }
  /** The whole session so far, subagents included. */
  total: Total
  /**
   * The 5-hour limit when the reply ended. Absent without a subscription.
   * `took` is this reply's share in points (0: too small to see; absent: nothing to compare with),
   * `isNew` says the limit started again from zero since the last reply here, `resetsAt` is when it resets next.
   */
  fiveHour?: { used: number; took?: number; isNew?: true; resetsAt?: string }
  /** A guess at how many more replies fit in the 5-hour limit. Absent until there is enough to go on. */
  left?: number
  /** Percent of the 7-day limit used. */
  weekly?: number
  /** Percent of the context window filled, as reported. */
  context?: number
  /** Estimated value of the session at API prices, in dollars, when the reply ended and when it began. */
  cost?: { session: number; before?: number }
  /** When the reply finished, in epoch milliseconds. */
  at?: number
}

/**
 * The numbers of the last 20 replies, each under the id of its stored row. An app names a drawn block its
 * own way, so that name is kept too, as a short pointer: its value is the row's id.
 */
export type Receipts = Record<string, Stats | string>

declare module 'claude-code' {
  interface PluginState {
    'turn-stats': { total: Total; receipts: Receipts; shares: number[]; lastCall: LastCall | null; isOpen: StateFamily<boolean> }
  }
}
