import assert from 'node:assert/strict'

import { Before, Given, Then, When } from '@cucumber/cucumber'
import type { DataTable } from '@cucumber/cucumber'

import { barsFrom, countsReached, groupsOf, WIGGLE } from '../../src/player/loopFinder.ts'
import type { Bar } from '../../src/player/loopFinder.ts'

/* The code behind each line of `loop_finder.feature`. Cucumber matches a line to
   the pattern here and runs the function. `{int}` picks the number out of it.

   The scenarios say "8 count" and the app's code says "bar". This file is where
   one is translated into the other. */

let duration = 0
let firstOne = 0
let length = 0
let wiggle = WIGGLE
let joins: number[] = []
let eightCounts: readonly Bar[] = []

const loops = () => groupsOf({ bars: eightCounts, joins, length, wiggle, duration })

Before(() => {
  wiggle = WIGGLE
  joins = []
  eightCounts = []
})

Given('a clip {int} seconds long', (seconds: number) => {
  duration = seconds
})

Given('the dancer walks on for the first {int} seconds', (seconds: number) => {
  firstOne = seconds
})

Given('an 8 count lasts {int} seconds', (seconds: number) => {
  length = seconds
})

When('the dancer confirms the 8 count', () => {
  eightCounts = barsFrom({ one: firstOne, length }, duration)
})

When('the dancer joins 8 counts {int} and {int}', (first: number, second: number) => {
  assert.equal(second, first + 1, 'only neighbouring 8 counts can be joined')
  joins = [...joins, first - 1]
})

When('the dancer sets the wiggle to {int}%', (percent: number) => {
  wiggle = percent
})

Then('the clip is cut into these 8 counts:', (table: DataTable) => {
  const expected = table.hashes().map((row) => ({
    start: Number(row['starts at']),
    end: Number(row['ends at']),
  }))

  assert.deepEqual(eightCounts, expected)
})

Then('no 8 count starts during the walk-on', () => {
  assert.ok(eightCounts.every((eightCount) => eightCount.start >= firstOne))
})

Then('the last {int} second(s) of the clip is/are left out', (seconds: number) => {
  assert.equal(duration - (eightCounts.at(-1)?.end ?? 0), seconds)
})

Then('there are {int} loops', (count: number) => {
  assert.equal(loops().length, count)
})

Then('one loop covers 8 counts {int} to {int}', (first: number, last: number) => {
  assert.ok(loops().some((loop) => loop.first === first - 1 && loop.last === last - 1))
})

Then(
  'the loop for 8 count {int} plays from {float} to {float} seconds',
  (number: number, from: number, to: number) => {
    const loop = loops()[number - 1]

    assert.deepEqual({ a: loop?.a, b: loop?.b }, { a: from, b: to })
  },
)

Then('it leads in on {string} and runs on to {string}', (before: string, after: string) => {
  assert.deepEqual(countsReached(wiggle), { before, after })
})
