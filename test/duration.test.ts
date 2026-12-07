import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fmtMinutes, parseDuration } from '../src/shared/duration.ts'

test('durations parse the ways people type them', () => {
  assert.equal(parseDuration('90'), 90)
  assert.equal(parseDuration('45m'), 45)
  assert.equal(parseDuration('1h'), 60)
  assert.equal(parseDuration('1.5h'), 90)
  assert.equal(parseDuration('1h 30m'), 90)
  assert.equal(parseDuration('1h30'), 90)
  assert.equal(parseDuration(' 2H '), 120)
})

test('text that is not a duration is rejected rather than guessed', () => {
  for (const bad of ['', '   ', 'soon', 'h', '1d', '-5', '1h 30m extra']) assert.equal(parseDuration(bad), null, bad)
})

test('minutes format compactly', () => {
  assert.equal(fmtMinutes(5), '5m')
  assert.equal(fmtMinutes(60), '1h')
  assert.equal(fmtMinutes(75), '1h 15m')
})
