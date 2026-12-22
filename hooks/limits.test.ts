import { expect, test } from 'claude-code/testing'
import { repliesLeft, share } from './limits'

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
// Built from UTC so the tests do not depend on the machine's time zone.
const at = (ms = 0) => new Date(Date.UTC(2026, 11, 22, 22, 0) + ms).toISOString()
const reading = (percentUsed: number, resetsAt?: string) => ({ percentUsed, resetsAt })

test('share: in the same window the reply took the difference', () => {
  expect(share(reading(32, at()), reading(34, at()))).toEqual({ took: 2 })
})

test('share: when the window reset during the reply, the share is the whole new percentage', () => {
  expect(share(reading(3, at()), reading(5, at(5 * HOUR)))).toEqual({ took: 5, isNew: true })
  expect(share(reading(96, at()), reading(2, at(5 * HOUR)))).toEqual({ took: 2, isNew: true })
})

test('share: a reset time that shifts by up to exactly one hour is the same window', () => {
  for (const shift of [SECOND, -SECOND, 5 * MINUTE, HOUR])
    expect(share(reading(32, at()), reading(34, at(shift)))).toEqual({ took: 2 })
})

test('share: a reset time more than one hour later is a new window', () => {
  expect(share(reading(32, at()), reading(34, at(HOUR + 1)))).toEqual({ took: 34, isNew: true })
})

test('share: no visible movement is 0 (the display turns it into "<1%")', () => {
  expect(share(reading(34, at()), reading(34, at()))).toEqual({ took: 0 })
})

test('share: the first reply has nothing to compare with', () => {
  expect(share(undefined, reading(34, at()))).toEqual({})
})

test('share: never negative when the percentage goes down in the same window', () => {
  expect(share(reading(34, at()), reading(33, at()))).toEqual({})
  expect(share({ percentUsed: 96, resetsAt: at() }, { percentUsed: 2 })).toEqual({}) // a reset we could not detect
})

test('share: a missing or unparseable reset time counts as the same window', () => {
  const later = at(5 * HOUR)
  const pairs = [[undefined, later], [at(), undefined], [undefined, undefined], ['soon', later], [at(), 'soon'], ['', later]]
  for (const [before, now] of pairs) {
    expect(share(reading(32, before), reading(34, now))).toEqual({ took: 2 })
    expect(share(reading(34, before), reading(5, now))).toEqual({})
  }
})

test('share: rounds to one decimal', () => {
  expect(share(reading(31.4, at()), reading(32.7, at()))).toEqual({ took: 1.3 })
})

test('share: isNew is absent, never false, when the window did not reset', () => {
  expect('isNew' in share(reading(32, at()), reading(34, at()))).toEqual(false)
})

const ones = [1, 1, 1, 1, 1] // 1 point a reply, so the unrounded answer is 100 - used

test('repliesLeft: hidden at 4 replies', () => {
  expect(repliesLeft([], 20)).toBeUndefined()
  expect(repliesLeft([5, 5, 5, 5], 20)).toBeUndefined()
})

test('repliesLeft: hidden while 5 or more replies used under 3 points together', () => {
  expect(repliesLeft([0, 1, 0, 1, 0], 20)).toBeUndefined()
  expect(repliesLeft([0, 0, 1, 0, 0, 1, 0], 20)).toBeUndefined()
})

test('repliesLeft: shown from 5 replies that used 3 points together', () => {
  expect(repliesLeft([1, 0, 1, 0, 1], 40)).toEqual(100) // 60 points left at 0.6 a reply
})

test('repliesLeft: points left divided by the average reply, zeros counted as replies', () => {
  expect(repliesLeft([1, 2, 3, 2, 2], 50)).toEqual(25) // 50 / 2
  expect(repliesLeft([0, 0, 0, 0, 5], 50)).toEqual(50) // 50 / 1
})

test('repliesLeft: only the last 10 replies count', () => {
  expect(repliesLeft([50, 50, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], 60)).toEqual(40) // 40 / 1, not 40 / (110 / 12)
  expect(repliesLeft([5, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 60)).toBeUndefined() // the old 10 points no longer count
})

test('repliesLeft: rounds to the nearest 5 above 10, to a whole number at 10 or below', () => {
  expect(repliesLeft(ones, 69.6)).toEqual(30) // 30.4
  expect(repliesLeft(ones, 67)).toEqual(35) // 33
  expect(repliesLeft(ones, 88)).toEqual(10) // 12
  expect(repliesLeft(ones, 87)).toEqual(15) // 13
  expect(repliesLeft(ones, 92.6)).toEqual(7) // 7.4
})

test('repliesLeft: never negative, NaN or Infinity', () => {
  expect(repliesLeft(ones, 100)).toEqual(0)
  expect(repliesLeft(ones, 100.4)).toEqual(0)
  expect(repliesLeft([0, 0, 0, 0, 0], 100)).toBeUndefined() // would be 0 / 0
  expect(repliesLeft([0, 0, 0, 0, 0], 50)).toBeUndefined() // would be 50 / 0
  expect(repliesLeft(ones, NaN)).toBeUndefined()
  expect(repliesLeft([1, NaN, 1, 1, 1], 20)).toBeUndefined()
})
