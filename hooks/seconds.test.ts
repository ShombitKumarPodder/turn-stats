import { expect, test } from 'claude-code/testing'
import { seconds } from './report'

test('durations round before minutes are split off', () => {
  expect(seconds(20_300)).toEqual('20.3 s')
  expect(seconds(59_960)).toEqual('1 min 0 s')
  expect(seconds(61_000)).toEqual('1 min 1 s')
  expect(seconds(119_600)).toEqual('2 min 0 s')
  expect(seconds(125_400)).toEqual('2 min 5 s')
})
