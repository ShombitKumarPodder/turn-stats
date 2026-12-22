/** One reading of the 5-hour window, as Claude Code reports it. */
export type Reading = { percentUsed: number; resetsAt?: string }

/** This reply's share of the 5-hour limit, in percentage points. */
export type Share = { took?: number; isNew?: true }

const HOUR = 3_600_000
// Readings have one decimal, and subtracting them adds float noise (32.7 - 31.4 = 1.3000000000000007).
const round1 = (n: number) => Math.round(n * 10) / 10

/** before = the reading when the reply began (undefined if there was none), now = the reading when it ended. */
export function share(before: Reading | undefined, now: Reading): Share {
  // The first reply has nothing to compare with.
  if (!before) return {}
  // The reset time wobbles by seconds or minutes inside one window, so only a jump of more than an hour is a new window.
  // A missing or unreadable time gives NaN, which fails this comparison: same window.
  if (Date.parse(now.resetsAt ?? '') - Date.parse(before.resetsAt ?? '') > HOUR) return { took: round1(now.percentUsed), isNew: true }
  const took = round1(now.percentUsed - before.percentUsed)
  // A drop means a reset we could not see, and a negative share would be a lie.
  return took < 0 ? {} : { took }
}

/** A guess at how many more replies fit in the 5-hour limit. */
export function repliesLeft(shares: readonly number[], used: number): number | undefined {
  // Older replies say little about what the next ones will cost.
  const recent = shares.slice(-10)
  const sum = recent.reduce((a, b) => a + b, 0)
  // Small replies read as 0, so a short or cheap run gives a wild average (or a division by zero).
  if (recent.length < 5 || sum < 3) return undefined
  const left = Math.max(0, ((100 - used) * recent.length) / sum)
  // A broken reading must not reach the screen as a number.
  if (!Number.isFinite(left)) return undefined
  // It is only a guess, so above 10 it moves in steps of 5 instead of pretending to be exact.
  return left > 10 ? Math.round(left / 5) * 5 : Math.round(left)
}
