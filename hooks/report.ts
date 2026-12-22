// What one finished turn measured. register.ts fills this in; formatReport turns it into the note.

import type { Total } from '../types'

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
  /** The whole session so far, subagents included. */
  total: Total
  /** Percent of the 5-hour limit used, now and when the turn began. Absent without a subscription. */
  fiveHour?: { used: number; before?: number }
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

/** "claude-opus-5-5[1m]" -> "opus-5-5", "claude-haiku-4-5-20251001" -> "haiku-4-5". */
export const shortModel = (m: string): string =>
  m.replace(/^claude-/, '').replace(/\[.*\]$/, '').replace(/-\d{8}$/, '')

// This reply's share. Nothing when the start is unknown or the window reset mid-reply (the difference is negative).
const share = ({ used, before }: { used: number; before?: number }): string => {
  if (before === undefined || used < before) return ''
  const points = Math.round((used - before) * 10) / 10
  return points === 0 ? ' (+<1%)' : ` (+${points}%)`
}

/**
 * The note shown under each reply, on one line:
 *   ⏱ 20.3 s · opus-5-5 · 2 calls · in 88.0k (52% cached) · out 154 · total in 1.20M / out 14.3k · 5h 34% (+2%)
 * Extras appear only when they say something: subagents when any ran, the reason when it isn't a normal answer.
 */
export function formatReport(s: Stats): string {
  const input = s.cacheRead + s.cacheWrite + s.fresh
  const hit = input > 0 ? ` (${Math.round((s.cacheRead / input) * 100)}% cached)` : ''
  const parts = [
    `⏱ ${seconds(s.durationMs)}`,
    ...(s.model ? [shortModel(s.model)] : []),
    `${s.calls} call${s.calls === 1 ? '' : 's'}`,
    `in ${k(input)}${hit}`,
    `out ${k(s.output)}`,
  ]
  const a = s.subagents
  if (a.runs > 0) parts.push(`+${a.runs} agent${a.runs === 1 ? '' : 's'} ${k(a.input)}/${k(a.output)}`)
  if (s.reason !== 'answer') parts.push(s.reason)
  parts.push(`total in ${k(s.total.input)} / out ${k(s.total.output)}`)
  if (s.fiveHour) parts.push(`5h ${s.fiveHour.used}%${share(s.fiveHour)}`)
  return parts.join(' · ')
}
