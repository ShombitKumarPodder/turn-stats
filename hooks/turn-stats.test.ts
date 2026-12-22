import { expect, test } from 'claude-code/testing'
import { formatReport, shortModel, type Stats } from './report'

const USAGE = {
  input_tokens: 2,
  cache_read_input_tokens: 45481,
  cache_creation_input_tokens: 42479,
  output_tokens: 154,
  model: 'claude-opus-5-5',
}

// What $.session.usage() answers; no percentage stands for an API key.
const usage = (percentUsed?: number, resetsAt?: string): any => ({
  startedAt: 0, context: { window: 200000 }, cost: {},
  rateLimits: percentUsed === undefined ? [] : [{ kind: 'five_hour', percentUsed, resetsAt }],
})

test('a main-loop turn gets a note with its time, calls and tokens', async ($, on) => {
  // These three stand in for core.
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('session.usage', () => ({ value: usage() }))
  on('turn.step', async function* (_, e) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
  })
  on('turn.complete', (_, e) => ({ text: e.answer }))

  await $.turn.start({ text: 'hi', turnId: 't1' })
  for (const index of [0, 1]) {
    const stream = $.turn.step({ turnId: 't1', index, model: 'claude-opus-5-5', messageCount: 3 })
    for await (const _ of stream);
  }
  const r = await $.turn.complete({
    answer: 'Sounds good.', durationMs: 20300, isAborted: false, turnId: 't1', reason: 'answer', usage: USAGE,
  })

  expect(r.text).toEqual(formatReport({
    durationMs: 20300, calls: 2, cacheRead: 45481, cacheWrite: 42479, fresh: 2, output: 154,
    model: 'claude-opus-5-5', subagents: { runs: 0, input: 0, output: 0 }, reason: 'answer',
    total: { input: 87962, output: 154 },
  }))
  expect(r.text).toContain('20.3 s')
  expect(r.text).toEqual('⏱ 20.3 s · opus-5-5 · 2 calls · in 88.0k (52% cached) · out 154 · total in 88.0k / out 154')
})

test("a subagent's turn passes through untouched", async ($, on) => {
  on('turn.complete', (_, e) => ({ text: e.answer }))
  const r = await $.turn.complete({
    answer: 'report', durationMs: 5000, isAborted: false, turnId: 'a1t', agentId: 'a1', reason: 'answer', usage: USAGE,
  })
  expect(r.text).toEqual('report')
})

const BASE: Stats = {
  durationMs: 4000, calls: 1, cacheRead: 0, cacheWrite: 0, fresh: 0, output: 0,
  subagents: { runs: 0, input: 0, output: 0 }, reason: 'answer', total: { input: 0, output: 0 },
}

test('model names are shortened', () => {
  expect(shortModel('claude-opus-5-5[1m]')).toEqual('opus-5-5')
  expect(shortModel('claude-haiku-4-5-20251001')).toEqual('haiku-4-5')
})

test('extras show only when they matter', () => {
  expect(formatReport(BASE)).toEqual('⏱ 4.0 s · 1 call · in 0 · out 0 · total in 0 / out 0')
  expect(formatReport({ ...BASE, subagents: { runs: 2, input: 30000, output: 1200 }, reason: 'aborted' }))
    .toEqual('⏱ 4.0 s · 1 call · in 0 · out 0 · +2 agents 30.0k/1.2k · aborted · total in 0 / out 0')
})

test('the total adds up two turns and a subagent, input and output apart', async ($, on) => {
  let used: number | undefined
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('session.usage', () => ({ value: usage(used) }))
  const end = (turnId: string, agentId?: string) => $.turn.complete({
    answer: 'ok', durationMs: 1000, isAborted: false, turnId, agentId, reason: 'answer', usage: USAGE,
  } as any)

  await $.turn.start({ text: 'one', turnId: 't1' })
  used = 32 // the first response brings the first percentage: nothing to compare it with yet
  await end('a1t', 'a1')
  const first = await end('t1')
  expect(first.text).toContain('total in 175.9k / out 308 · 5h 32%')
  expect(first.text!.endsWith('5h 32%')).toEqual(true)

  await $.turn.start({ text: 'two', turnId: 't2' })
  used = 34
  const second = await end('t2')
  expect(second.text).toContain('total in 263.9k / out 462 · 5h 34% (+2%)')
})

test('no share when the limit reset mid-reply, even if the percentage went up', async ($, on) => {
  let now = usage(3, '2026-12-22T17:10:00.000Z')
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('session.usage', () => ({ value: now }))
  const reply = async (turnId: string, after: any) => {
    await $.turn.start({ text: 'hi', turnId })
    now = after
    return (await $.turn.complete({
      answer: 'ok', durationMs: 1000, isAborted: false, turnId, reason: 'answer', usage: USAGE,
    })).text!
  }

  const reset = await reply('t1', usage(5, '2026-12-22T22:10:00.000Z'))
  expect(reset.split(' · ').at(-1)).toEqual('5h 5%')
  const sameWindow = await reply('t2', usage(7, '2026-12-22T22:10:00.000Z'))
  expect(sameWindow.split(' · ').at(-1)).toEqual('5h 7% (+2%)')
})

test("this reply's share of the 5-hour limit", () => {
  const tail = (fiveHour: Stats['fiveHour']) => formatReport({ ...BASE, fiveHour }).split('out 0')[2]
  expect(tail({ used: 32.7, before: 31.4 })).toEqual(' · 5h 32.7% (+1.3%)')
  expect(tail({ used: 34, before: 34 })).toEqual(' · 5h 34% (+<1%)') // too small to move the number
  expect(tail({ used: 2, before: 97 })).toEqual(' · 5h 2%') // the window reset mid-reply
  expect(tail(undefined)).toEqual('') // API key
})
