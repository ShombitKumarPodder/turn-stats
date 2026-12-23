import { expect, test } from 'claude-code/testing'
import { shortModel, type Stats } from './report'

const USAGE = {
  input_tokens: 2,
  cache_read_input_tokens: 45481,
  cache_creation_input_tokens: 42479,
  output_tokens: 154,
  model: 'claude-opus-5-5',
}
const RESETS = '2026-12-22T22:10:00.000Z'

// What $.session.usage() answers; no percentage stands for an API key. `more` replaces any part of the reading.
const usage = (percentUsed?: number, resetsAt?: string, more: object = {}): any => ({
  startedAt: 0, context: { window: 200000 }, cost: {},
  rateLimits: percentUsed === undefined ? [] : [{ kind: 'five_hour', percentUsed, resetsAt }],
  ...more,
})

// A block of the model's reply being stored, as the engine raises it.
const row = (uuid: string, text = 'ok', agentId?: string): any => ({
  message: { type: 'assistant', role: 'assistant', content: [{ type: 'text', text }] },
  door: 'response', origin: { kind: 'model', model: 'claude-opus-5-5' }, uuid, agentId,
})
const toolRow = (uuid: string): any => ({
  ...row(uuid), message: { type: 'assistant', role: 'assistant', content: [{ type: 'tool_use', id: 'x', name: 'Bash', input: {} }] },
})

// A block being drawn in the transcript: under the stored row's id, or under an app's own name for it.
const drawn = ($: any, requestId: string, text = 'ok', surface = 'desktop') => $.ui.mount({
  plugin: 'turn-stats', surface, component: 'AssistantMessage', requestId, props: { text, isFirstOfReply: true },
})
// The same, drawn once and gone: one step of a block being written.
const draw = async ($: any, requestId: string, text: string) => (await drawn($, requestId, text)).unmount()
// Whether a block, drawn now, has the line and its phrase.
const hasLine = async ($: any, requestId: string, text = 'ok') => {
  const ui = await drawn($, requestId, text)
  const found = (await ui.find({ key: 'receipt' })) !== undefined
  await ui.unmount()
  return found
}

// Every text a drawing shows, top to bottom.
const texts = async (ui: any): Promise<string[]> => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text)
// The number on a line of the open receipt: its name, then its explanation, then the number.
const valueOf = (all: string[], name: string) => all[all.indexOf(name) + 2]
// A reply's receipt, read as a person would: open it, read it, close it again.
const receiptOf = async ($: any, requestId: string, text = 'ok'): Promise<string[]> => {
  const ui = await drawn($, requestId, text)
  await ui.press({ key: 'receipt' })
  const all = await texts(ui)
  await ui.press({ key: 'receipt' })
  await ui.unmount()
  return all
}

// The hooks that stand in for core in most tests, and one whole reply of the main conversation.
const core = (on: any, reading: () => any = () => usage()) => {
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('session.usage', () => ({ value: reading() }))
}
const finish = ($: any, turnId: string, more: object = {}) => $.turn.complete({
  answer: 'ok', durationMs: 1000, isAborted: false, turnId, reason: 'answer', usage: USAGE, ...more,
} as any)

test("a main-loop turn's numbers are drawn under the reply, and its text comes back unchanged", async ($, on) => {
  core(on)
  on('turn.step', async function* (_, e) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
  })

  await $.turn.start({ text: 'hi', turnId: 't1' })
  for (const index of [0, 1]) {
    const stream = $.turn.step({ turnId: 't1', index, model: 'claude-opus-5-5', messageCount: 3 })
    for await (const _ of stream);
  }
  await $.session.append(row('r1', 'Sounds good.'))
  const r = await finish($, 't1', { answer: 'Sounds good.', durationMs: 20300 })

  expect(r.text).toEqual('Sounds good.') // nothing added: the numbers are drawn, not written
  const all = await receiptOf($, 'r1')
  expect(all).toContain('REPLY RECEIPT')
  expect(all).toContain('How long you waited, tools included') // each line carries its plain explanation
  expect(all).toContain('This receipt used 0 tokens.')
  expect(['Time', 'Model calls', 'Tokens in', 'Reused from cache', 'Tokens out', 'Helpers'].map(name => valueOf(all, name)))
    .toEqual(['20.3 s', '2', '88.0k', '52%', '154', 'none'])
  expect(valueOf(all, 'Total tokens in')).toEqual('88.0k')
  expect(all).not.toContain('Your limits') // an API key: no limits to show
  expect(valueOf(all, 'This reply took')).toEqual('88.1k')
})

test('one line and an underlined phrase under the last block of text: closed, one press opens, a second closes', async ($, on) => {
  let turns = 0
  let modelCalls = 0
  on('turn.start', (_, e) => (turns++, { turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('session.usage', () => ({ value: usage() }))
  on('model.complete', () => (modelCalls++, { isAnswered: false, reason: 'aborted', usage: {} } as any))

  await $.turn.start({ text: 'hi', turnId: 't1' })
  for (const [uuid, text] of [['b1', 'First.'], ['b2', 'Second.'], ['b3', 'Third.']] as const) await $.session.append(row(uuid, text))
  await $.session.append(toolRow('tool'))
  await finish($, 't1', { durationMs: 20300 })

  // Three blocks of text, then a tool call with none: the line goes under the third block only.
  expect([await hasLine($, 'b1', 'First.'), await hasLine($, 'b2', 'Second.'), await hasLine($, 'tool', '')]).toEqual([false, false, false])

  const ui = await drawn($, 'b3', 'Third.')
  expect((await ui.find({ type: 'Text', text: /20\.3 s/ }))?.text).toEqual('20.3 s · 88.0k in · 154 out')
  expect((await ui.find({ key: 'receipt' }))?.text).toEqual('Show receipt')
  expect(await texts(ui)).not.toContain('REPLY RECEIPT')

  await ui.press({ key: 'receipt' })
  expect((await ui.find({ key: 'receipt' }))?.text).toEqual('Hide receipt')
  expect(await texts(ui)).toContain('REPLY RECEIPT')

  await ui.press({ key: 'receipt' })
  expect((await ui.find({ key: 'receipt' }))?.text).toEqual('Show receipt')
  expect(await texts(ui)).not.toContain('REPLY RECEIPT')
  expect([turns, modelCalls]).toEqual([1, 0]) // the presses started no turn and made no model call
  await ui.unmount()

  // Every app can draw the open receipt.
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile']) {
    const there = await drawn($, 'b3', 'Third.', surface)
    await there.press({ key: 'receipt' })
    expect(await texts(there)).toContain('This receipt used 0 tokens.')
    await there.press({ key: 'receipt' })
    await there.unmount()
  }
})

test("an app names a drawn block its own way: the block that was being written when the turn ended gets the line", async ($, on) => {
  core(on)
  await draw($, 'msg_old-t0', 'All done.') // an earlier reply with the very same words, drawn before this turn

  await $.turn.start({ text: 'hi', turnId: 't1' })
  await draw($, 'msg_1-t0', 'Let me look.') // an earlier block of this reply
  await draw($, 'msg_2-t0', 'All') // the last block, as it is written
  await draw($, 'msg_2-t0', 'All done.\n')
  await draw($, 'msg_old-t0', 'All done.') // the old one is only drawn again: it is not being written
  await $.session.append(row('row-t1', 'All done.'))
  await finish($, 't1', { answer: 'All done.' })

  expect(await hasLine($, 'msg_2-t0', 'All done.\n')).toEqual(true)
  expect(await hasLine($, 'row-t1', 'All done.')).toEqual(true) // an app that draws under the row's own id
  expect(await hasLine($, 'msg_1-t0', 'Let me look.')).toEqual(false)
  expect(await hasLine($, 'msg_old-t0', 'All done.')).toEqual(false)
  // A block with the same words that is first drawn only after the turn ended gets nothing.
  expect(await hasLine($, 'msg_late-t0', 'All done.')).toEqual(false)

  // The next reply says the same words again: it gets its own numbers, and the first keeps its own.
  await $.turn.start({ text: 'again', turnId: 't2' })
  await draw($, 'msg_3-t0', 'All done.')
  await $.session.append(row('row-t2', 'All done.'))
  await finish($, 't2', { answer: 'All done.' })
  expect(valueOf(await receiptOf($, 'msg_2-t0', 'All done.\n'), 'Total tokens in')).toEqual('88.0k')
  expect(valueOf(await receiptOf($, 'msg_3-t0', 'All done.'), 'Total tokens in')).toEqual('175.9k')
})

test('three blocks of one reply with the very same words: only the one written last gets the line', async ($, on) => {
  core(on)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  for (const n of [1, 2, 3]) {
    await draw($, `msg_${n}-t0`, 'ok')
    await $.session.append(row(`row-${n}`, 'ok'))
  }
  await finish($, 't1')
  expect([await hasLine($, 'msg_1-t0'), await hasLine($, 'msg_2-t0'), await hasLine($, 'msg_3-t0')]).toEqual([false, false, true])
})

test('the block being written shows other words than the stored reply: no line, never a guess', async ($, on) => {
  core(on)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await draw($, 'msg_1-t0', 'Something else.')
  await $.session.append(row('row-1', 'All done.'))
  await finish($, 't1', { answer: 'All done.' })
  expect(await hasLine($, 'msg_1-t0', 'Something else.')).toEqual(false)
})

test("a subagent's reply inside a main turn gets no line, its text passes through, and its tokens count as helpers", async ($, on) => {
  core(on)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await $.session.append(row('m1', 'The main answer.'))
  await $.session.append(row('s1', 'The helper reports.', 'a1')) // stored after the main text, in the subagent's own conversation
  const r = await finish($, 'a1t', { answer: 'The helper reports.', agentId: 'a1' })
  await finish($, 't1', { answer: 'The main answer.' })

  expect(r.text).toEqual('The helper reports.')
  expect(await hasLine($, 's1', 'The helper reports.')).toEqual(false)
  expect(valueOf(await receiptOf($, 'm1', 'The main answer.'), 'Helpers')).toEqual('88.0k in / 154 out')

  // The helper count starts again with each turn.
  await $.turn.start({ text: 'again', turnId: 't2' })
  await $.session.append(row('m2', 'No helpers this time.'))
  await finish($, 't2')
  expect(valueOf(await receiptOf($, 'm2', 'No helpers this time.'), 'Helpers')).toEqual('none')
})

test('the app is still behind when the turn ends: the half-drawn block gets the line', async ($, on) => {
  core(on)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await draw($, 'msg_1-t0', 'A')
  await draw($, 'msg_old-t0', 'Something older.') // scrolled past while the reply is still being written
  await draw($, 'msg_1-t0', 'All')
  await $.session.append(row('row-1', 'All done.'))
  await finish($, 't1')
  expect(await hasLine($, 'msg_1-t0', 'All done.')).toEqual(true)
})

test('an old block scrolled into view during the turn does not take the place of the reply', async ($, on) => {
  core(on)
  await $.turn.start({ text: 'one', turnId: 't1' })
  await $.session.append(row('msg_0-t0', 'All done.')) // an older reply with the same words and its own numbers
  await finish($, 't1')

  await $.turn.start({ text: 'two', turnId: 't2' })
  await draw($, 'msg_1-t0', 'All done.')
  await $.session.append(row('row-2', 'All done.'))
  await draw($, 'msg_0-t0', 'All done.') // both are drawn for the first time while a tool runs
  await draw($, 'msg_old-t0', 'Something older.')
  await finish($, 't2')
  expect(await hasLine($, 'msg_old-t0', 'Something older.')).toEqual(false)
  expect(valueOf(await receiptOf($, 'msg_1-t0', 'All done.'), 'Total tokens in')).toEqual('175.9k')
  expect(valueOf(await receiptOf($, 'msg_0-t0', 'All done.'), 'Total tokens in')).toEqual('88.0k')
})

test('a helper that ends between two replies is on the next receipt', async ($, on) => {
  core(on)
  await $.turn.start({ text: 'one', turnId: 't1' })
  await $.session.append(row('r1'))
  await finish($, 't1')
  await finish($, 'a1t', { agentId: 'a1' })
  await $.turn.start({ text: 'two', turnId: 't2' })
  await $.session.append(row('r2'))
  await finish($, 't2')
  expect(valueOf(await receiptOf($, 'r1'), 'Helpers')).toEqual('none')
  expect(valueOf(await receiptOf($, 'r2'), 'Helpers')).toEqual('88.0k in / 154 out')
})

test('an interrupted reply gets a receipt with what is known: no token lines, not zeros', async ($, on) => {
  core(on)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await $.session.append(row('cut', 'I was say'))
  await finish($, 't1', { answer: 'I was say', durationMs: 3000, isAborted: true, reason: 'aborted', usage: undefined })

  const ui = await drawn($, 'cut', 'I was say')
  expect((await ui.find({ type: 'Text', text: /3\.0 s/ }))?.text).toEqual('3.0 s')
  await ui.unmount()
  const all = await receiptOf($, 'cut', 'I was say')
  expect(valueOf(all, 'Time')).toEqual('3.0 s')
  expect(all).not.toContain('Tokens in')
  expect(all).not.toContain('Tokens out')
  expect(valueOf(all, 'This reply took')).toEqual('3.0 s')
})

test('a turn with no text at all gets no line, and leaves the reply before it alone', async ($, on) => {
  core(on)
  await $.turn.start({ text: 'one', turnId: 't1' })
  await $.session.append(row('r1', 'The first reply.'))
  await finish($, 't1', { durationMs: 20300 })

  await $.turn.start({ text: 'two', turnId: 't2' })
  await $.session.append(toolRow('tool'))
  await finish($, 't2', { durationMs: 700 })

  expect(await hasLine($, 'tool', '')).toEqual(false)
  expect(valueOf(await receiptOf($, 'r1', 'The first reply.'), 'Time')).toEqual('20.3 s')
})

test('model names are shortened', () => {
  expect(shortModel('claude-opus-5-5[1m]')).toEqual('opus-5-5')
  expect(shortModel('claude-haiku-4-5-20251001')).toEqual('haiku-4-5')
})

test('the total adds up two turns and a subagent, input and output apart, and an old receipt keeps its numbers', async ($, on) => {
  let used: number | undefined
  core(on, () => usage(used))
  const end = async (turnId: string, agentId?: string) => {
    await $.session.append(row(turnId, 'ok', agentId))
    await finish($, turnId, { agentId })
  }

  await $.turn.start({ text: 'one', turnId: 't1' })
  used = 32 // the first response brings the first percentage: nothing to compare it with yet
  await end('a1t', 'a1')
  await end('t1')
  const first = await receiptOf($, 't1')
  expect(['Helpers', '5-hour limit', 'Total tokens in', 'Total tokens out'].map(name => valueOf(first, name)))
    .toEqual(['88.0k in / 154 out', '32%', '175.9k', '308'])
  expect(valueOf(first, 'This reply took')).toEqual('88.1k') // no share yet, so the reply's tokens

  await $.turn.start({ text: 'two', turnId: 't2' })
  used = 34
  await end('t2')
  const second = await receiptOf($, 't2')
  expect(['5-hour limit', 'Total tokens in', 'Total tokens out', 'This reply took'].map(name => valueOf(second, name)))
    .toEqual(['34%', '263.9k', '462', '2%'])
  expect(second).toContain('Share of your 5-hour limit')
  expect(await receiptOf($, 't1')).toEqual(first) // an older reply keeps its own numbers
})

test('the limit is new only when its reset time moves on by more than an hour; then the share is the whole new percentage', async ($, on) => {
  let now = usage(3, '2026-12-22T17:10:00.000Z')
  core(on, () => now)
  const reply = async (turnId: string, after: any) => {
    await $.turn.start({ text: 'hi', turnId })
    now = after
    await $.session.append(row(turnId))
    await finish($, turnId)
    return receiptOf($, turnId)
  }

  const before = await reply('t0', usage(4, '2026-12-22T17:10:00.000Z'))
  const reset = await reply('t1', usage(5, '2026-12-22T22:10:00.000Z'))
  expect(reset).toContain('Started again from zero during this reply')
  expect(reset).toContain('Share of your new 5-hour limit')
  expect(valueOf(reset, 'This reply took')).toEqual('5%')

  const shifted = await reply('t2', usage(7, '2026-12-22T22:10:01.000Z')) // a second later: the same window
  expect(shifted).toContain('Used so far, all your chats together')
  expect(shifted).toContain('Share of your 5-hour limit')
  expect(valueOf(shifted, 'This reply took')).toEqual('2%')

  expect(await receiptOf($, 't0')).toEqual(before) // a receipt from before the reset still reads as it did
  expect(valueOf(before, '5-hour limit')).toEqual('4%')
})

test('the weekly limit and the 5-hour limit reset on their own: one starting again says nothing about the other', async ($, on) => {
  const five = (percentUsed: number, resetsAt: string) => ({ kind: 'five_hour', percentUsed, resetsAt })
  const week = (percentUsed: number, resetsAt: string) => ({ kind: 'seven_day', percentUsed, resetsAt })
  const reading = (...rateLimits: object[]) => usage(undefined, undefined, { rateLimits })
  let now = reading(five(32, RESETS), week(80, '2026-12-23T09:00:00.000Z'))
  core(on, () => now)
  const reply = async (turnId: string, after: any) => {
    await $.turn.start({ text: 'hi', turnId })
    now = after
    await $.session.append(row(turnId))
    await finish($, turnId)
    return receiptOf($, turnId)
  }

  // The week starts again; the 5-hour window is the same one.
  const weekly = await reply('t1', reading(five(34, RESETS), week(3, '2026-12-30T09:00:00.000Z')))
  expect(['5-hour limit', 'Weekly limit', 'This reply took'].map(name => valueOf(weekly, name))).toEqual(['34%', '3%', '2%'])
  expect(weekly).not.toContain('Started again from zero during this reply')

  // The 5-hour window starts again; the week is the same one.
  const hours = await reply('t2', reading(five(4, '2026-12-23T03:10:00.000Z'), week(4, '2026-12-30T09:00:00.000Z')))
  expect(['5-hour limit', 'Weekly limit', 'This reply took'].map(name => valueOf(hours, name))).toEqual(['4%', '4%', '4%'])
  expect(hours).toContain('Started again from zero during this reply')
})

test('replies left: hidden until five replies have used three points between them, then a rounded guess', async ($, on) => {
  let used = 20
  core(on, () => usage(used, RESETS))
  const reply = async (turnId: string) => {
    await $.turn.start({ text: 'hi', turnId })
    used += 1
    await $.session.append(row(turnId))
    await finish($, turnId)
    return receiptOf($, turnId)
  }

  for (const turnId of ['t1', 't2', 't3', 't4']) expect(await reply(turnId)).not.toContain('Replies left')
  const fifth = await reply('t5') // five replies of one point each, 25% used: 75 points left
  expect(valueOf(fifth, 'Replies left')).toEqual('about 75')
})

test('a share measured across a reset is not a reply size: it does not feed replies left', async ($, on) => {
  let now = usage(90, '2026-12-22T17:10:00.000Z')
  core(on, () => now)
  const reply = async (turnId: string, used: number) => {
    await $.turn.start({ text: 'hi', turnId })
    now = usage(used, RESETS)
    await $.session.append(row(turnId))
    await finish($, turnId)
    return receiptOf($, turnId)
  }

  expect(valueOf(await reply('t0', 50), 'This reply took')).toEqual('50%') // the limit started again: 50 points, mostly other chats
  for (const [turnId, used] of [['t1', 51], ['t2', 52], ['t3', 53], ['t4', 54]] as const) {
    expect(await reply(turnId, used)).not.toContain('Replies left') // four real replies so far, not five
  }
  expect(valueOf(await reply('t5', 55), 'Replies left')).toEqual('about 45')
})

test('what is kept with the conversation, and what lasts only while the session runs', async ($, on) => {
  let used = 32
  core(on, () => usage(used, RESETS))
  const kept = new Map<string, unknown>()
  on('state.set', { plugin: 'turn-stats' }, (_, e, next) => (kept.set(e.key, e.lasts), next(e)))

  await $.turn.start({ text: 'hi', turnId: 't1' })
  used = 34
  await $.session.append(row('r1'))
  await finish($, 't1')
  await receiptOf($, 'r1') // open and close: the only write a press makes

  // The totals, the receipts and the shares come back when the session is reopened. Open or closed does not.
  expect(Object.fromEntries(kept)).toEqual({ total: 'transcript', shares: 'transcript', receipts: 'transcript', isOpen: undefined })
})

test('the weekly limit, the context and the value come from the two free readings', async ($, on) => {
  const context = { window: 200000, percent: 21.6 }
  let now = usage(32, RESETS, { context, cost: { usd: 2.81 } })
  core(on, () => now)

  await $.turn.start({ text: 'hi', turnId: 't1' })
  now = usage(34, RESETS, {
    context, cost: { usd: 3.1 },
    rateLimits: [{ kind: 'five_hour', percentUsed: 34, resetsAt: RESETS }, { kind: 'seven_day', percentUsed: 23, resetsAt: '2026-12-28T09:00:00.000Z' }],
  })
  await $.session.append(row('r1'))
  await finish($, 't1')

  const all = await receiptOf($, 'r1')
  expect(['Weekly limit', 'Context filled', 'This reply took'].map(name => valueOf(all, name))).toEqual(['23%', '22%', '2%'])
  expect(valueOf(all, 'Resets at')).toMatch(/\d\d:\d\d$/) // a clock time, never a countdown
  expect(all).toContain('$0.29') // this reply: the session's value after, less its value before
  expect(all).toContain('$3.10')
})

test("the effort level comes from the main conversation's model calls, which go on unchanged", async ($, on) => {
  core(on)
  const sent: unknown[] = []
  on('turn.step', async function* (_, e) {
    sent.push(e.effort)
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
  })
  let n = 0
  // One reply whose model calls have these levels, with a helper's call in between. Answers the receipt's header.
  const header = async (...efforts: any[]) => {
    const turnId = `t${++n}`
    const step = async (index: number, effort: any, agentId?: string) => {
      for await (const _ of $.turn.step({ turnId: agentId ?? turnId, index, model: 'claude-opus-5-5', messageCount: 3, effort, agentId }));
    }
    await $.turn.start({ text: 'hi', turnId })
    await step(0, 'max', 'a1') // a subagent's own level, before the first call here and after the last
    for (const [index, effort] of efforts.entries()) await step(index, effort)
    await step(1, 'max', 'a1')
    await $.session.append(row(turnId))
    await finish($, turnId)
    return (await receiptOf($, turnId)).find(text => text.startsWith('Opus 5.5'))?.replace(/ · \d.*/, '')
  }

  expect(await header('high', 'high')).toEqual('Opus 5.5 · High effort')
  expect(await header('medium', 'low', 'high')).toEqual('Opus 5.5 · Medium to high effort')
  expect(await header(undefined)).toEqual('Opus 5.5') // a model without effort
  expect(await header(50)).toEqual('Opus 5.5') // a number has no name
  expect(await header('high', 50)).toEqual('Opus 5.5')
  expect(await header()).toEqual('Opus 5.5') // nothing is left over from the reply before
  expect(sent.filter(effort => effort !== 'max')).toEqual(['high', 'high', 'medium', 'low', 'high', undefined, 50, 'high', 50])
})

// A session whose model calls answer with these usages in turn (null: the call failed), each one streaming a word.
const calling = (on: any) => {
  const answers: any[] = []
  on('turn.step', async function* (_: any, e: any) {
    yield { kind: 'text', index: 0, text: 'word' }
    return { turnId: e.turnId, index: e.index, answer: 'word', toolUses: [], stopReason: 'end_turn', usage: answers.shift() }
  })
  let messageCount = 1
  // One reply with these calls. A call is its usage, or its usage and the subagent that made it.
  return async ($: any, turnId: string, list: any[], more: object = {}) => {
    await $.turn.start({ text: 'hi', turnId })
    for (const [index, call] of list.entries()) {
      const [answer, agentId] = Array.isArray(call) ? call : [call]
      answers.push(answer)
      const stream = $.turn.step({ turnId: agentId ?? turnId, index, model: 'any', messageCount: agentId ? 1 : (messageCount += 2), agentId })
      const chunks: any[] = []
      let step = await stream.next()
      for (; !step.done; step = await stream.next()) chunks.push(step.value)
      // What the call streams and returns goes on unchanged.
      expect(chunks).toEqual([{ kind: 'text', index: 0, text: 'word' }])
      expect(step.value).toEqual({ turnId: agentId ?? turnId, index, answer: 'word', toolUses: [], stopReason: 'end_turn', usage: answer })
    }
    await $.session.append(row(turnId))
    await finish($, turnId, more)
    return receiptOf($, turnId)
  }
}
const cached = (read: number, write: number, model = 'claude-opus-5-5') => ({
  input_tokens: 2, output_tokens: 10, cache_read_input_tokens: read, cache_creation_input_tokens: write, model,
  ephemeral_1h_input_tokens: write, ephemeral_5m_input_tokens: 0,
})

test('one rebuilt call among several in a reply is found, and a normal reply has no such line', async ($, on) => {
  core(on)
  const reply = calling(on)
  expect(await reply($, 't1', [cached(0, 80_000), cached(80_000, 1_000)])).not.toContain('Cache rebuilt')
  const all = await reply($, 't2', [cached(81_000, 500), cached(0, 82_000), cached(82_000, 500)])
  expect(valueOf(all, 'Cache rebuilt')).toEqual('81.5k')
  expect(all).toContain('Read again, which costs more. The cache could not be reused')
  expect(await reply($, 't3', [cached(82_500, 500)])).not.toContain('Cache rebuilt') // not left over from the reply before
  expect(await reply($, 't4', [cached(0, 83_500, 'claude-fable-5-2')])).toContain('Read again, which costs more. The model changed, and each model has its own cache')
})

test("a subagent's calls and a failed call change nothing, and an interrupted reply's last call still counts", async ($, on) => {
  core(on)
  const reply = calling(on)
  let saves = 0
  on('state.set', { plugin: 'turn-stats', key: 'lastCall' }, (_: any, e: any, next: any) => (saves++, next(e)))
  // The subagent reads nothing back, on another model: its cache is its own.
  const first = await reply($, 't1', [cached(0, 80_000), [cached(0, 60_000, 'claude-haiku-5-5'), 'a1'], null, cached(80_000, 500)])
  expect(first).not.toContain('Cache rebuilt')
  expect(saves).toEqual(1) // once a reply, not once a call
  await reply($, 't2', [cached(0, 200_000, 'claude-fable-5-2')], { isAborted: true, reason: 'aborted', usage: undefined })
  expect(await reply($, 't3', [cached(200_000, 500, 'claude-fable-5-2')])).not.toContain('Cache rebuilt')
})

test('a reopened session is compared with the last call before it was closed', async ($, on) => {
  core(on)
  const reply = calling(on)
  const value = { cached: 80_000, lifeMs: 3_600_000, messages: 2, model: 'claude-opus-5-5', at: Date.now() - 72 * 60_000 }
  let isFirst = true // what was stored before the session was closed; later reads are the session's own
  on('state.get', { plugin: 'turn-stats', key: 'lastCall' }, (_: any, e: any, next: any) =>
    isFirst ? (isFirst = false, { value: { value, version: 0 } }) : next(e))
  const all = await reply($, 't1', [cached(0, 81_000)])
  expect(valueOf(all, 'Cache rebuilt')).toEqual('80.0k')
  expect(all).toContain('Read again, which costs more. The chat was idle for 1 h 12 min, so the cache had expired')
})

const OLD: Stats = {
  durationMs: 4000, calls: 1, cacheRead: 0, cacheWrite: 0, fresh: 0, output: 0,
  subagents: { runs: 0, input: 0, output: 0 }, total: { input: 0, output: 0 },
}

test('a reopened session shows its old receipts, under the row and under the name an app gave the block', async ($, on) => {
  // What an earlier run of the session stored comes back with the conversation.
  const stored = { 'row-1': OLD, 'msg_7-t0': 'row-1', 'msg_8-t0': 'row-gone' }
  on('state.get', { plugin: 'turn-stats', key: 'receipts' }, () => ({ value: { value: stored, version: 1 } }))
  expect(valueOf(await receiptOf($, 'row-1'), 'Time')).toEqual('4.0 s')
  expect((await receiptOf($, 'row-1')).join()).not.toContain('effort') // stored before the level was kept
  expect(await receiptOf($, 'row-1')).not.toContain('Cache rebuilt')
  expect(valueOf(await receiptOf($, 'msg_7-t0'), 'Time')).toEqual('4.0 s')
  expect(await hasLine($, 'msg_8-t0')).toEqual(false) // its numbers are gone: no line, not an error
})

test('the last 20 replies are kept: the 21st pushes out the oldest, with the name an app gave it', async ($, on) => {
  core(on)
  let stored: Record<string, unknown> = {}
  on('state.set', { plugin: 'turn-stats', key: 'receipts' }, (_, e, next) => (stored = e.value as Record<string, unknown>, next(e)))
  for (let i = 0; i <= 20; i++) {
    await $.turn.start({ text: 'hi', turnId: `t${i}` })
    await draw($, `msg_${i}-t0`, `Reply ${i}.`)
    await $.session.append(row(`row-${i}`, `Reply ${i}.`))
    await finish($, `t${i}`)
  }
  // 20 replies and their 20 names: nothing of the oldest is left behind to pile up.
  expect(Object.keys(stored).length).toEqual(40)
  expect([await hasLine($, 'row-0', 'Reply 0.'), await hasLine($, 'msg_0-t0', 'Reply 0.')]).toEqual([false, false])
  expect([await hasLine($, 'row-1', 'Reply 1.'), await hasLine($, 'msg_1-t0', 'Reply 1.')]).toEqual([true, true])
  expect([await hasLine($, 'row-20', 'Reply 20.'), await hasLine($, 'msg_20-t0', 'Reply 20.')]).toEqual([true, true])
})
