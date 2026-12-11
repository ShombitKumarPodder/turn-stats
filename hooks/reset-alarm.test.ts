import { expect, test } from 'claude-code/testing'
import { RESET_MESSAGE as MESSAGE } from './register'

const inHours = (h: number) => new Date(Date.now() + h * 3600e3).toISOString()

const measure = (resetsAt: string) => ({
  context: { window: 200000 },
  rateLimits: [{ kind: 'five_hour', percentUsed: 30, resetsAt }, { kind: 'seven_day', percentUsed: 80, resetsAt: '2099-01-02T00:00:00Z' }],
  changed: ['rateLimits'],
})

test('books one alarm at the 5-hour reset time, once per window', async ($, on) => {
  const sent: any[] = []
  const first = inHours(2)
  on('ui.notify', (_, e) => (sent.push(e), { value: { isSent: true, channel: 'client' } }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('session.surfaces', () => ({ value: ['desktop'] }))

  await $.session.measure(measure(first) as any)
  await $.session.measure(measure(first) as any) // same window: no second alarm
  await $.session.measure(measure(inHours(4)) as any) // next window: new alarm

  expect(sent.length).toEqual(2)
  expect(sent[0].text).toEqual(MESSAGE)
  expect(sent[0].at).toEqual(Date.parse(first))
  expect(sent[1].key).toEqual('five-hour-reset')
})

test('a reset time already past books nothing', async ($, on) => {
  const sent: any[] = []
  on('ui.notify', (_, e) => (sent.push(e), { value: { isSent: true, channel: 'client' } }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('session.surfaces', () => ({ value: ['desktop'] }))
  await $.session.measure(measure('2000-01-01T00:00:00Z') as any)
  expect(sent.length).toEqual(0)
})

test('a terminal-only session books nothing (it would fire at once, not at reset)', async ($, on) => {
  const sent: any[] = []
  on('ui.notify', (_, e) => (sent.push(e), { value: { isSent: true, channel: 'client' } }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('session.surfaces', () => ({ value: ['terminal'] }))
  await $.session.measure(measure(inHours(2)) as any)
  expect(sent.length).toEqual(0)
})

test('switched off in settings, it books nothing', { options: { resetAlarm: false } }, async ($, on) => {
  const sent: any[] = []
  on('ui.notify', (_, e) => (sent.push(e), { value: { isSent: true, channel: 'client' } }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('session.surfaces', () => ({ value: ['desktop'] }))
  await $.session.measure(measure(inHours(2)) as any)
  expect(sent.length).toEqual(0)
})
