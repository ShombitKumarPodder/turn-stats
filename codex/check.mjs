// Self-check for the Codex hook against a made-up session file: node codex/check.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readTurn, formatNote, fiveHourReset, bookAlarm } from './stop-hook.mjs'

const t0 = Date.parse('2026-12-15T10:00:00.000Z')
const ev = (ms, payload) => JSON.stringify({ timestamp: new Date(t0 + ms).toISOString(), type: 'event_msg', payload })
// Codex events carry running totals for the session (total_token_usage).
const count = (input, cached, output, resetsAt) => ({
  type: 'token_count',
  info: { total_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output } },
  rate_limits: { primary: { used_percent: 12, window_minutes: 300, resets_at: resetsAt }, secondary: { used_percent: 80, window_minutes: 10080, resets_at: 1 } },
})
const jsonl = [
  ev(-60000, { type: 'task_started' }), ev(-50000, count(1000, 0, 100, 1)), // an earlier turn: 1000 in, 100 out
  ev(0, { type: 'task_started' }),
  'not json',
  ev(4000, count(21000, 18000, 220, 1765800000)), // call 1: 20000 in (18000 cached), 120 out
  ev(4500, count(21000, 18000, 220, 1765800000)), // the same totals again: not a new call
  ev(9000, count(42500, 38000, 400, 1765800000)), // call 2: 21500 in (20000 cached), 180 out
].join('\n')

const turn = readTurn(jsonl)
assert.equal(turn.calls, 2, "only the last turn's calls, a repeated event counted once")
assert.equal(formatNote(turn, t0 + 12300), '⏱ 12.3 s · 2 calls · in 41.5k (cached 38.0k, new 3.5k) · out 300', 'both calls summed')
assert.equal(formatNote(readTurn(jsonl + '\n' + ev(20000, { type: 'task_started' })), t0 + 21000), undefined, "a new turn with no counts yet shows nothing, not the last turn's")
assert.equal(fiveHourReset(turn.limits), 1765800000 * 1000, 'seconds become ms; picks the 300-minute slot')
assert.equal(fiveHourReset({ primary: { window_minutes: 10080, resets_at: 5 } }), undefined, 'a weekly-only plan has no 5-hour reset')
assert.equal(formatNote(readTurn(''), t0), undefined)

const data = mkdtempSync(join(tmpdir(), 'turn-stats-'))
assert.equal(bookAlarm(t0 - 1000, t0, data), 'out of range', 'a past reset books nothing')
process.env.TURN_STATS_RESET_ALARM = '0'
assert.equal(bookAlarm(t0 + 3600e3, t0, data), 'off', 'the off switch')
assert.ok(!existsSync(join(data, 'reset-alarm-booked')))

// The real script end to end: stdin in, one JSON object out. Alarm off so no timer is left running.
const file = join(data, 'rollout-test.jsonl'); writeFileSync(file, jsonl)
const out = JSON.parse(execFileSync('node', [fileURLToPath(new URL('./stop-hook.mjs', import.meta.url))], {
  input: JSON.stringify({ hook_event_name: 'Stop', transcript_path: file }),
  env: { ...process.env, PLUGIN_DATA: data, TURN_STATS_RESET_ALARM: '0' },
}))
assert.match(out.systemMessage, /2 calls · in 41\.5k \(cached 38\.0k, new 3\.5k\) · out 300$/)
assert.deepEqual(JSON.parse(execFileSync('node', ['codex/stop-hook.mjs'], { input: 'garbage' })), {}, 'bad input shows nothing, never fails the turn')
console.log('codex hook: all checks pass')
