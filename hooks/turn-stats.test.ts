import { expect, test } from 'claude-code/testing'
import { formatReport } from './report'

const USAGE = {
  input_tokens: 2,
  cache_read_input_tokens: 45481,
  cache_creation_input_tokens: 42479,
  output_tokens: 154,
  model: 'claude-opus-5-5',
}

test('a main-loop turn gets a note with its time, calls and tokens', async ($, on) => {
  // These three stand in for core.
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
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
  }))
  expect(r.text).toContain('20.3 s')
  expect(r.text).toContain('in 88.0k')
})

test("a subagent's turn passes through untouched", async ($, on) => {
  on('turn.complete', (_, e) => ({ text: e.answer }))
  const r = await $.turn.complete({
    answer: 'report', durationMs: 5000, isAborted: false, turnId: 'a1t', agentId: 'a1', reason: 'answer', usage: USAGE,
  })
  expect(r.text).toEqual('report')
})
