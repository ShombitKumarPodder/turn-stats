// Turns what one finished turn measured (Stats, filled in by register.tsx) into what is drawn under a reply:
// the closed line, and the receipt with a plain explanation beside every number.

import type { Rebuilt, Stats } from '../types'

export type { Stats }

/** 12345 -> "12.3k", 950 -> "950". From 999,950 up it is millions, so it never reads "1000.0k". */
export const k = (n: number): string =>
  n >= 999_950 ? `${(n / 1_000_000).toFixed(2)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${n}`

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

/** "claude-opus-5-5[1m]" -> "Opus 5.5". A name of another shape is shown as it is, not guessed at. */
export const niceModel = (m: string): string => {
  const short = shortModel(m)
  if (!/^[a-z]+(-\d+)+$/.test(short)) return short
  const [name = '', ...version] = short.split('-')
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${version.join('.')}`
}

/** ["medium", "xhigh"] -> "Medium to extra high effort", ["high", "high"] -> "High effort". */
const effortText = (levels: [string, string]): string => {
  const text = [...new Set(levels)].map(l => (l === 'xhigh' ? 'extra high' : l)).join(' to ')
  return `${text.charAt(0).toUpperCase()}${text.slice(1)} effort`
}

/** 4320000 -> "1 h 12 min". Minutes under an hour, whole days from a day up. */
const idleTime = (ms: number): string => {
  const minutes = Math.round(ms / 60_000)
  if (minutes < 60) return `${minutes} min`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`
  const days = Math.round(minutes / (24 * 60))
  return `${days} day${days === 1 ? '' : 's'}`
}

const rebuiltNote = ({ why, idleMs = 0 }: Rebuilt): string => `Read again, which costs more. ${
  why === 'idle' ? `The chat was idle for ${idleTime(idleMs)}, so the cache had expired`
  : why === 'model' ? 'The model changed, and each model has its own cache'
  : 'The cache could not be reused'}`

// A share of the limit, in points: 0 means it did not move a visible amount.
const points = (took: number): string => (took === 0 ? '<1%' : `${took}%`)
const clock = (d: Date): string => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
const day = (d: Date, year?: 'numeric'): string => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year })
const dollars = (n: number): string => `$${n.toFixed(2)}`

/** The closed line under a reply: "20.3 s · 88.0k in · 154 out · 5h 34% (+2%)". */
export const shortLine = (s: Stats): string => {
  const f = s.fiveHour
  return [
    seconds(s.durationMs),
    ...(s.noUsage ? [] : [`${k(s.cacheRead + s.cacheWrite + s.fresh)} in`, `${k(s.output)} out`]),
    ...(f ? [`5h ${f.used}%${f.took === undefined ? '' : ` (+${points(f.took)})`}`] : []),
  ].join(' · ')
}

/** One line of the receipt: its name, a plain explanation, and the number. */
export type Row = [name: string, note: string, value: string]
export type Receipt = { title: string; sub: string; sections: { title: string; rows: Row[] }[]; bottom: Row; footer: string }

/**
 * The receipt of one reply. A line with no value is left out, and so is a section with no lines.
 * It is built from the stored numbers alone, so an old receipt always reads as it did that moment.
 */
export function receipt(s: Stats): Receipt {
  const input = s.cacheRead + s.cacheWrite + s.fresh
  const known = !s.noUsage // an interrupted reply has no token counts: its token lines are left out, not shown as 0
  const a = s.subagents
  const f = s.fiveHour
  const at = s.at === undefined ? undefined : new Date(s.at)
  const reset = f?.resetsAt === undefined || Number.isNaN(Date.parse(f.resetsAt)) ? undefined : new Date(f.resetsAt)
  // A clock time, not a countdown, so it stays true however late the receipt is opened. The date only when it is another day.
  const resetAt = reset && (at && reset.toDateString() !== at.toDateString() ? `${day(reset)}, ${clock(reset)}` : clock(reset))
  const time: Row = ['Time', 'How long you waited, tools included', seconds(s.durationMs)]
  const rows = (list: (Row | false | undefined)[]): Row[] => list.filter((r): r is Row => Boolean(r))

  const sections = [
    { title: 'This reply', rows: rows([
      time,
      ['Model calls', 'How many times Claude had to think', `${s.calls}`],
      known && ['Tokens in', 'Everything Claude read: the chat, files and tools', k(input)],
      known && input > 0 && ['Reused from cache', 'The part it had read before, which is much cheaper', `${Math.round((s.cacheRead / input) * 100)}%`],
      s.rebuilt && ['Cache rebuilt', rebuiltNote(s.rebuilt), k(s.rebuilt.tokens)],
      known && ['Tokens out', 'What Claude wrote, including its thinking', k(s.output)],
      ['Helpers', 'Extra tokens used by subagents', a.runs > 0 ? `${k(a.input)} in / ${k(a.output)} out` : 'none'],
    ]) },
    { title: 'Your limits', rows: rows([
      f && ['5-hour limit', f.isNew ? 'Started again from zero during this reply' : 'Used so far, all your chats together', `${f.used}%`],
      resetAt !== undefined && ['Resets at', 'When the 5-hour limit starts again from zero', resetAt],
      s.left !== undefined && ['Replies left', 'A guess, based on your last few replies', `about ${s.left}`],
      s.weekly !== undefined && ['Weekly limit', 'Used so far in this 7-day period', `${s.weekly}%`],
    ]) },
    { title: 'This session', rows: rows([
      ['Total tokens in', 'Read since the session began, helpers included', k(s.total.input)],
      ['Total tokens out', 'Written since the session began', k(s.total.output)],
      s.context !== undefined && ['Context filled', "How full Claude's memory of this chat is", `${Math.round(s.context)}%`],
    ]) },
    { title: 'Estimated value', rows: rows([
      // This reply's value is the session's after it, less the session's before it. Never below zero.
      s.cost?.before !== undefined && ['This reply', 'What it would cost at API prices', dollars(Math.max(0, s.cost.session - s.cost.before))],
      s.cost !== undefined && ['This session', 'An estimate. On Pro or Max you are not billed this', dollars(s.cost.session)],
    ]) },
  ].filter(section => section.rows.length > 0)

  return {
    title: 'REPLY RECEIPT',
    sub: [s.model && niceModel(s.model), s.effort && effortText(s.effort), at && `${day(at, 'numeric')}, ${clock(at)}`].filter(Boolean).join(' · '),
    sections,
    // With nothing to compare with (a first reply, an API key) the share gives way to the reply's tokens,
    // and with no token counts either, to its time.
    bottom: f?.took !== undefined
      ? ['This reply took', f.isNew ? 'Share of your new 5-hour limit' : 'Share of your 5-hour limit', points(f.took)]
      : known ? ['This reply took', 'Tokens in and out together', k(input + s.output)] : ['This reply took', time[1], time[2]],
    footer: 'This receipt used 0 tokens.',
  }
}
