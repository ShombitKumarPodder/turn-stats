import { atom, update } from 'claude-code'
import type { EngineInterface, Register, SessionRateLimit, TurnUsage } from 'claude-code'
import { formatReport, k, seconds, type Stats } from './report'

// The nudge you get when a fresh 5-hour window starts. Change it to whatever gets you moving.
export const RESET_MESSAGE = 'Your 5-hour limit just reset. Fresh hours, get back to work!'

// Kept with the conversation, so reopening the session brings it back. Never sent to the model.
const total = atom({ plugin: 'turn-stats', key: 'total' } as const, { input: 0, output: 0 })

const inputOf = (u: TurnUsage) => u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens

// The 5-hour window as of the last model response. Undefined with an API key, or before the first response.
const fiveHour = async ($: EngineInterface) =>
  (await $.session.usage()).rateLimits.find(w => w.kind === 'five_hour')

export const register: Register = (on, options) => {
  // Model calls counted per main-loop turn, keyed by turnId.
  const calls = new Map<string, number>()
  // What subagents used while the current main turn ran.
  let sub = { runs: 0, input: 0, output: 0 }
  // The 5-hour window when the current main turn began.
  let before: SessionRateLimit | undefined

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      calls.set(e.turnId, 0)
      sub = { runs: 0, input: 0, output: 0 }
      before = await fiveHour($)
    }
    return next(e)
  })

  // turn.step is one model request; it streams, so its hook is a generator that passes every chunk on untouched.
  on('turn.step', async function* ($, e, next) {
    if (e.agentId === undefined && calls.has(e.turnId)) calls.set(e.turnId, calls.get(e.turnId)! + 1)
    return yield* next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)
    const u = e.usage
    const session = await update($, total, t => ({
      input: t.input + (u ? inputOf(u) : 0),
      output: t.output + (u?.output_tokens ?? 0),
    }), { lasts: 'transcript' })

    // A subagent's turn: add it to the running main turn's subagent total.
    if (e.agentId !== undefined) {
      if (u) {
        sub.runs++
        sub.input += inputOf(u)
        sub.output += u.output_tokens
      }
      return done
    }

    const now = await fiveHour($)
    // Another reset time means another window: the two percentages can't be compared.
    const sameWindow = now?.resetsAt === before?.resetsAt
    const stats: Stats = {
      durationMs: e.durationMs,
      calls: calls.get(e.turnId) ?? 0,
      cacheRead: u?.cache_read_input_tokens ?? 0,
      cacheWrite: u?.cache_creation_input_tokens ?? 0,
      fresh: u?.input_tokens ?? 0,
      output: u?.output_tokens ?? 0,
      model: u?.model,
      subagents: sub,
      total: session,
      fiveHour: now && { used: now.percentUsed, before: sameWindow ? before?.percentUsed : undefined },
      reason: e.reason,
    }
    calls.delete(e.turnId)

    // Short form on the status line; the full note under the reply.
    $.ui.status(`${seconds(stats.durationMs)} · in ${k(stats.cacheRead + stats.cacheWrite + stats.fresh)} · out ${k(stats.output)}`)
    return { ...done, text: formatReport(stats) }
  }) // if this throws after next(e), the engine keeps the normal result, so the reply is never lost

  // Reset alarm: book a notification for the moment the 5-hour window resets.
  // The app holds it, so it fires even with Claude Code idle. Same key: a newer window's alarm replaces the old one.
  if (options.resetAlarm === false) return // switched off in the plugin's settings
  let booked: string | undefined
  on('session.measure', async ($, e, next) => {
    const resetsAt = e.rateLimits.find(w => w.kind === 'five_hour')?.resetsAt
    const at = resetsAt ? Date.parse(resetsAt) : NaN
    // Only an app holds a notification until `at`; a terminal alone would show it now, at the wrong moment.
    if (resetsAt && resetsAt !== booked && at > Date.now() && (await $.session.surfaces()).some(s => s !== 'terminal')) {
      booked = resetsAt
      await $.ui.notify(RESET_MESSAGE, { title: '5-hour reset', key: 'five-hour-reset', at })
    }
    return next(e)
  })
}
