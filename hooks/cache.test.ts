import { expect, test } from 'claude-code/testing'
import type { LastCall } from '../types'
import { rebuilt, remember, together } from './cache'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const NOW = Date.UTC(2026, 11, 23, 12, 0)

// One call's numbers: read from the cache, written to it, and the rest.
const usage = (read: number, write: number, more: object = {}) => ({
  input_tokens: 2, output_tokens: 100, cache_read_input_tokens: read, cache_creation_input_tokens: write, model: 'claude-opus-5-5', ...more,
})
// The call before: 80k in a one-hour cache, 10 messages, ended this long ago.
const before = (ago: number, more: Partial<LastCall> = {}): LastCall => ({
  cached: 80_000, lifeMs: HOUR, messages: 10, model: 'claude-opus-5-5', at: NOW - ago, ...more,
})

test('nothing on the first call of a session, or when everything is read back', () => {
  expect(rebuilt(null, usage(0, 80_000), 1, NOW)).toBeUndefined()
  expect(rebuilt(before(MINUTE), usage(80_000, 500), 12, NOW)).toBeUndefined()
})

test('nothing for a very large paste: the old part is still read back', () => {
  expect(rebuilt(before(MINUTE), usage(80_000, 300_000), 12, NOW)).toBeUndefined()
})

test('idle for longer than the cache lives: flagged with the idle time, unless the cache was still there', () => {
  expect(rebuilt(before(72 * MINUTE), usage(0, 81_000), 12, NOW)).toEqual({ tokens: 80_000, why: 'idle', idleMs: 72 * MINUTE })
  expect(rebuilt(before(HOUR), usage(0, 81_000), 12, NOW)?.why).toEqual('idle')
  expect(rebuilt(before(72 * MINUTE), usage(80_000, 1_000), 12, NOW)).toBeUndefined()
})

test('rebuilt while a one-hour cache should still live: flagged, with no cause', () => {
  expect(rebuilt(before(HOUR - 1), usage(0, 81_000), 12, NOW)).toEqual({ tokens: 80_000 })
})

test('six minutes idle on a five-minute cache: flagged as idle', () => {
  expect(rebuilt(before(6 * MINUTE, { lifeMs: 5 * MINUTE }), usage(0, 81_000), 12, NOW)?.why).toEqual('idle')
})

test('only the system prompt is read back, the chat is not: flagged', () => {
  expect(rebuilt(before(MINUTE), usage(20_000, 61_000), 12, NOW)).toEqual({ tokens: 60_000 })
  expect(rebuilt(before(MINUTE), usage(40_000, 41_000), 12, NOW)).toBeUndefined() // half of it came back: not a rebuild
})

test('the model changed: flagged as model, even after a long break', () => {
  const other = usage(0, 81_000, { model: 'claude-fable-5-2' })
  expect(rebuilt(before(MINUTE), other, 12, NOW)).toEqual({ tokens: 80_000, why: 'model' })
  expect(rebuilt(before(5 * HOUR), other, 12, NOW)).toEqual({ tokens: 80_000, why: 'model' })
})

test('nothing after compacting, rewinding or /clear: the chat has fewer messages', () => {
  expect(rebuilt(before(MINUTE), usage(0, 30_000), 3, NOW)).toBeUndefined()
})

test('nothing for less than 10,000 tokens, or with caching switched off', () => {
  expect(rebuilt(before(MINUTE, { cached: 9_999 }), usage(0, 81_000), 12, NOW)).toBeUndefined()
  expect(rebuilt(before(MINUTE, { cached: 10_000 }), usage(0, 81_000), 12, NOW)).toEqual({ tokens: 10_000 })
  expect(rebuilt(before(MINUTE, { cached: 0 }), usage(0, 0, { input_tokens: 81_000 }), 12, NOW)).toBeUndefined()
})

test('the record takes the life its cache write names, and keeps the last known one when none was made', () => {
  const life = (prev: LastCall | null, more: object) => remember(prev, usage(1_000, 500, more), 12, NOW).lifeMs
  expect(life(null, { ephemeral_1h_input_tokens: 500, ephemeral_5m_input_tokens: 0 })).toEqual(HOUR)
  expect(life(before(0), { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 500 })).toEqual(5 * MINUTE)
  expect(life(before(0), {})).toEqual(HOUR)
  expect(life(null, {})).toEqual(5 * MINUTE)
  expect(remember(null, usage(1_000, 500), 12, NOW)).toEqual({ cached: 1_500, lifeMs: 5 * MINUTE, messages: 12, model: 'claude-opus-5-5', at: NOW })
})

test('several rebuilt calls in one reply: their tokens add up, under the cause of the largest', () => {
  expect(together([])).toBeUndefined()
  expect(together([{ tokens: 20_000 }, { tokens: 80_000, why: 'model' }, { tokens: 30_000 }])).toEqual({ tokens: 130_000, why: 'model' })
})
