// Self-check for the Codex hook against a made-up session file: node codex/check.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readTurn, formatNote, fiveHourReset, bookAlarm } from './stop-hook.mjs'

const t0 = Date.parse('2026-12-15T10:00:00.000Z')
const ev = (ms, payload) => JSON.stringify({ timestamp: new Date(t0 + ms).toISOString(), type: 'event_msg', payload })
const count = (input, cached, output, resetsAt) => ({
  type: 'token_count',
  info: { last_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output } },
  rate_limits: { primary: { used_percent: 12, window_minutes: 300, resets_at: resetsAt }, secondary: { used_percent: 80, window_minutes: 10080, resets_at: 1 } },
})
const jsonl = [
  ev(-60000, { type: 'task_started' }), ev(-50000, count(9, 0, 9, 1)), // an earlier turn
  ev(0, { type: 'task_started' }),
  'not json',
  ev(4000, count(20000, 18000, 120, 1765800000)),
  ev(9000, count(21500, 20000, 300, 1765800000)),
].join('\n')

const turn = readTurn(jsonl)
assert.equal(turn.calls, 2, 'counts only the last turn\'s calls')
assert.equal(formatNote(turn, t0 + 12300), '⏱ 12.3 s · 2 calls · in 21.5k (cached 20.0k, new 1.5k) · out 300')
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
const out = JSON.parse(execFileSync('node', [new URL('./stop-hook.mjs', import.meta.url).pathname], {
  input: JSON.stringify({ hook_event_name: 'Stop', transcript_path: file }),
  env: { ...process.env, PLUGIN_DATA: data, TURN_STATS_RESET_ALARM: '0' },
}))
assert.match(out.systemMessage, /2 calls · in 21\.5k \(cached 20\.0k, new 1\.5k\) · out 300$/)
assert.deepEqual(JSON.parse(execFileSync('node', ['codex/stop-hook.mjs'], { input: 'garbage' })), {}, 'bad input shows nothing, never fails the turn')
console.log('codex hook: all checks pass')
