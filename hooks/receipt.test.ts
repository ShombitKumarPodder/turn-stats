import { expect, test } from 'claude-code/testing'
import { k, receipt, shortLine, type Stats } from './report'

// Local times, so the receipt reads the same in any time zone.
const AT = new Date(2026, 11, 22, 21, 4).getTime()
const RESET = new Date(2026, 11, 22, 23, 0).toISOString()

const FULL: Stats = {
  durationMs: 20300, calls: 2, cacheRead: 45760, cacheWrite: 42238, fresh: 2, output: 154,
  model: 'claude-opus-5-5', subagents: { runs: 0, input: 0, output: 0 },
  total: { input: 1200000, output: 14300 }, at: AT,
  fiveHour: { used: 34, took: 2, resetsAt: RESET }, left: 30, weekly: 23, context: 21.6, cost: { session: 3.1, before: 2.81 },
}

const names = (s: Stats, section: string) => receipt(s).sections.find(x => x.title === section)?.rows.map(r => r[0])

test('the full receipt: every line with its name, its plain explanation and its number, in order', () => {
  expect(receipt(FULL)).toEqual({
    title: 'REPLY RECEIPT',
    sub: 'Opus 5.5 · 22 Dec 2026, 21:04',
    sections: [
      { title: 'This reply', rows: [
        ['Time', 'How long you waited, tools included', '20.3 s'],
        ['Model calls', 'How many times Claude had to think', '2'],
        ['Tokens in', 'Everything Claude read: the chat, files and tools', '88.0k'],
        ['Reused from cache', 'The part it had read before, which is much cheaper', '52%'],
        ['Tokens out', 'What Claude wrote, including its thinking', '154'],
        ['Helpers', 'Extra tokens used by subagents', 'none'],
      ] },
      { title: 'Your limits', rows: [
        ['5-hour limit', 'Used so far, all your chats together', '34%'],
        ['Resets at', 'When the 5-hour limit starts again from zero', '23:00'],
        ['Replies left', 'A guess, based on your last few replies', 'about 30'],
        ['Weekly limit', 'Used so far in this 7-day period', '23%'],
      ] },
      { title: 'This session', rows: [
        ['Total tokens in', 'Read since the session began, helpers included', '1.20M'],
        ['Total tokens out', 'Written since the session began', '14.3k'],
        ['Context filled', "How full Claude's memory of this chat is", '22%'],
      ] },
      { title: 'Estimated value', rows: [
        ['This reply', 'What it would cost at API prices', '$0.29'],
        ['This session', 'An estimate. On Pro or Max you are not billed this', '$3.10'],
      ] },
    ],
    bottom: ['This reply took', 'Share of your 5-hour limit', '2%'],
    footer: 'This receipt used 0 tokens.',
  })
})

test('a line with no value is left out, and so is a section with no lines', () => {
  expect(names({ ...FULL, weekly: undefined }, 'Your limits')).toEqual(['5-hour limit', 'Resets at', 'Replies left'])
  expect(names({ ...FULL, left: undefined }, 'Your limits')).toEqual(['5-hour limit', 'Resets at', 'Weekly limit'])
  expect(names({ ...FULL, fiveHour: { used: 34, resetsAt: 'soon' } }, 'Your limits')).not.toContain('Resets at') // unreadable
  expect(names({ ...FULL, context: undefined }, 'This session')).toEqual(['Total tokens in', 'Total tokens out'])
  expect(names({ ...FULL, cost: { session: 3.1 } }, 'Estimated value')).toEqual(['This session'])
  expect(names({ ...FULL, cost: undefined }, 'Estimated value')).toBeUndefined()
  expect(names({ ...FULL, cacheRead: 0, cacheWrite: 0, fresh: 0 }, 'This reply')).not.toContain('Reused from cache')
})

test('an interrupted reply has no token counts: its token lines are left out, not shown as 0', () => {
  const cut: Stats = { ...FULL, cacheRead: 0, cacheWrite: 0, fresh: 0, output: 0, noUsage: true }
  expect(names(cut, 'This reply')).toEqual(['Time', 'Model calls', 'Helpers'])
  expect(receipt(cut).bottom).toEqual(['This reply took', 'Share of your 5-hour limit', '2%'])
  expect(receipt({ ...cut, fiveHour: undefined }).bottom).toEqual(['This reply took', 'How long you waited, tools included', '20.3 s'])
  expect(shortLine(cut)).toEqual('20.3 s · 5h 34% (+2%)')
})

test('with an API key there are no limits: no such section, and the bottom line counts tokens', () => {
  const r = receipt({ ...FULL, fiveHour: undefined, left: undefined, weekly: undefined })
  expect(r.sections.map(s => s.title)).toEqual(['This reply', 'This session', 'Estimated value'])
  expect(r.bottom).toEqual(['This reply took', 'Tokens in and out together', '88.2k'])
})

test("the bottom line: this reply's share of the 5-hour limit", () => {
  const bottom = (fiveHour: Stats['fiveHour']) => receipt({ ...FULL, fiveHour }).bottom
  expect(bottom({ used: 34, took: 2 })).toEqual(['This reply took', 'Share of your 5-hour limit', '2%'])
  expect(bottom({ used: 32.7, took: 1.3 })[2]).toEqual('1.3%')
  expect(bottom({ used: 34, took: 0 })[2]).toEqual('<1%') // it did not move a visible amount
  expect(bottom({ used: 34 })).toEqual(['This reply took', 'Tokens in and out together', '88.2k']) // a first reply: nothing to compare with
})

test('the limit started again: the share is of the new limit, and the receipt says so', () => {
  const r = receipt({ ...FULL, fiveHour: { used: 5, took: 5, isNew: true, resetsAt: RESET } })
  expect(r.sections[1]?.rows[0]).toEqual(['5-hour limit', 'Started again from zero during this reply', '5%'])
  expect(r.bottom).toEqual(['This reply took', 'Share of your new 5-hour limit', '5%'])
})

test('the reset is a clock time, with the date when it is not the same day', () => {
  const at = (resetsAt: string) => receipt({ ...FULL, fiveHour: { used: 34, resetsAt } }).sections[1]?.rows[1]?.[2]
  expect(at(RESET)).toEqual('23:00')
  expect(at(new Date(2026, 11, 23, 1, 56).toISOString())).toEqual('23 Dec, 01:56')
})

test("this reply's value is the session's after it less the session's before it, and never below zero", () => {
  const reply = (cost: Stats['cost']) => receipt({ ...FULL, cost }).sections.at(-1)?.rows[0]?.[2]
  expect(reply({ session: 3.1, before: 2.81 })).toEqual('$0.29')
  expect(reply({ session: 3.1, before: 3.2 })).toEqual('$0.00')
})

test('helpers and the header', () => {
  const r = receipt({ ...FULL, model: 'claude-fable-5-2[1m]', subagents: { runs: 2, input: 30000, output: 1200 } })
  expect(r.sub).toEqual('Fable 5.2 · 22 Dec 2026, 21:04')
  expect(r.sections[0]?.rows.at(-1)).toEqual(['Helpers', 'Extra tokens used by subagents', '30.0k in / 1.2k out'])
  expect(receipt({ ...FULL, model: undefined }).sub).toEqual('22 Dec 2026, 21:04')
  // A model name of another shape is shown as it is, not guessed at.
  expect(receipt({ ...FULL, model: 'claude-3-5-sonnet-20241022' }).sub).toEqual('3-5-sonnet · 22 Dec 2026, 21:04')
})

test("the effort level stands right after the model, and a receipt without one reads as before", () => {
  const sub = (effort: Stats['effort']) => receipt({ ...FULL, effort }).sub
  expect(sub(['high', 'high'])).toEqual('Opus 5.5 · High effort · 22 Dec 2026, 21:04')
  expect(sub(['xhigh', 'xhigh'])).toEqual('Opus 5.5 · Extra high effort · 22 Dec 2026, 21:04')
  expect(sub(['medium', 'high'])).toEqual('Opus 5.5 · Medium to high effort · 22 Dec 2026, 21:04')
  expect(sub(['low', 'xhigh'])).toEqual('Opus 5.5 · Low to extra high effort · 22 Dec 2026, 21:04')
  expect(sub(undefined)).toEqual('Opus 5.5 · 22 Dec 2026, 21:04')
  expect(shortLine({ ...FULL, effort: ['high', 'high'] })).toEqual(shortLine(FULL)) // the closed line does not change
})

test('a rebuilt cache has its own line, right after the cache, with the cause when it is known', () => {
  const MINUTE = 60_000
  const row = (rebuilt: Stats['rebuilt'], more: Partial<Stats> = {}) =>
    receipt({ ...FULL, rebuilt, ...more }).sections[0]?.rows.find(r => r[0] === 'Cache rebuilt')
  expect(names({ ...FULL, rebuilt: { tokens: 80_000 } }, 'This reply'))
    .toEqual(['Time', 'Model calls', 'Tokens in', 'Reused from cache', 'Cache rebuilt', 'Tokens out', 'Helpers'])
  expect(row({ tokens: 80_000 })).toEqual(['Cache rebuilt', 'Read again, which costs more. The cache could not be reused', '80.0k'])
  expect(row({ tokens: 80_000, why: 'model' })?.[1]).toEqual('Read again, which costs more. The model changed, and each model has its own cache')
  const idle = (minutes: number) => row({ tokens: 80_000, why: 'idle', idleMs: minutes * MINUTE })?.[1]
  expect(idle(72)).toEqual('Read again, which costs more. The chat was idle for 1 h 12 min, so the cache had expired')
  const time = (minutes: number) => idle(minutes)?.match(/idle for (.*), so/)?.[1]
  expect([12, 59.6, 60, 119.6, 23 * 60 + 59, 24 * 60, 47 * 60, 48 * 60].map(time))
    .toEqual(['12 min', '1 h', '1 h', '2 h', '23 h 59 min', '1 day', '2 days', '2 days'])
  expect(row({ tokens: 80_000 }, { noUsage: true })?.[2]).toEqual('80.0k') // an interrupted reply: its finished calls were measured
  expect(shortLine({ ...FULL, rebuilt: { tokens: 80_000 } })).toEqual(shortLine(FULL)) // the closed line does not change
})

test('the closed line', () => {
  expect(shortLine(FULL)).toEqual('20.3 s · 88.0k in · 154 out · 5h 34% (+2%)')
  expect(shortLine({ ...FULL, fiveHour: { used: 34, took: 0 } })).toEqual('20.3 s · 88.0k in · 154 out · 5h 34% (+<1%)')
  expect(shortLine({ ...FULL, fiveHour: { used: 34 } })).toEqual('20.3 s · 88.0k in · 154 out · 5h 34%') // nothing to compare with
  expect(shortLine({ ...FULL, fiveHour: undefined })).toEqual('20.3 s · 88.0k in · 154 out') // API key: no limit to show
})

test('a count just under a million reads as millions, never "1000.0k"', () => {
  expect([999_949, 999_950, 1_200_000].map(k)).toEqual(['999.9k', '1.00M', '1.20M'])
})
