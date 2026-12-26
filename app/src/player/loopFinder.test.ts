import { describe, expect, it } from 'vitest'

import {
  eightCountsFrom,
  bpmOf,
  countsReached,
  loopsFrom,
  pressed,
  spreadOf,
} from './loopFinder'

/* #121. The Loop Finder cuts a clip into 8 counts from one 8 count found by hand:
   where its first 1 is, and how long it lasts. */
describe('the 8 counts of a clip', () => {
  it('lays whole 8 counts end to end from the first 1', () => {
    expect(eightCountsFrom({ one: 1, length: 3.5 }, 12)).toEqual([
      { start: 1, end: 4.5 },
      { start: 4.5, end: 8 },
      { start: 8, end: 11.5 },
    ])
  })

  /* Whatever comes before the first 1, an intro or a walk-on, is not an 8 count. */
  it('lays none before the first 1, even where one would fit', () => {
    expect(eightCountsFrom({ one: 5, length: 2 }, 9)[0]).toEqual({ start: 5, end: 7 })
  })

  it('leaves out an 8 count the clip ends part of the way through', () => {
    expect(eightCountsFrom({ one: 0, length: 4 }, 10)).toHaveLength(2)
  })

  it('keeps a last 8 count that ends right on the end of the clip', () => {
    expect(eightCountsFrom({ one: 0.5, length: 3.5 }, 7.5)).toHaveLength(2)
  })
})

describe('the 8 counts as loops', () => {
  const eightCounts = eightCountsFrom({ one: 1, length: 4 }, 20)
  const loops = (joins: readonly number[], wiggle = 50) =>
    loopsFrom({ eightCounts, joins, length: 4, wiggle, duration: 20 })

  it('makes each 8 count a loop of its own, named by it', () => {
    expect(loops([]).map((loop) => loop.name)).toEqual([
      '8 count 1',
      '8 count 2',
      '8 count 3',
      '8 count 4',
    ])
  })

  /* Half the wiggle a lead-in before the 8 count's 1, half a run-on past the next:
     at 50%, a quarter of an 8 count each way, which is two counts. */
  it('reaches past each 8 count by the wiggle, half each way', () => {
    expect(loops([])[1]).toMatchObject({ start: 5, end: 9, a: 4, b: 10 })
  })

  it('reaches nowhere at no wiggle', () => {
    expect(loops([], 0)[1]).toMatchObject({ a: 5, b: 9 })
  })

  it('stops the reach at the ends of the clip', () => {
    expect(loops([], 200)[0]?.a).toBe(0)
    expect(loops([], 200)[3]?.b).toBe(20)
  })

  /* `joins` holds k for the line between 8 count k and 8 count k + 1, counting from 0. */
  it('makes 8 counts joined across a line one loop, reaching past both ends', () => {
    expect(loops([1])).toHaveLength(3)
    expect(loops([1])[1]).toMatchObject({
      first: 1,
      last: 2,
      start: 5,
      end: 13,
      a: 4,
      b: 14,
      name: '8 counts 2–3',
      label: '2–3',
    })
  })

  it('joins a run of 8 counts across several lines', () => {
    expect(loops([0, 1, 2]).map((loop) => loop.name)).toEqual(['8 counts 1–4'])
  })
})

describe('what the wiggle reaches', () => {
  it('names the counts a whole reach takes in, either side', () => {
    expect(countsReached(50)).toEqual({ before: '7 8', after: '1 2' })
    expect(countsReached(25)).toEqual({ before: '8', after: '1' })
  })

  it('says how many counts a part-count reach is', () => {
    expect(countsReached(30)).toEqual({ before: '1.2 counts', after: '1.2 counts' })
  })

  it('says none at no wiggle', () => {
    expect(countsReached(0)).toEqual({ before: '–', after: '–' })
  })
})

describe('the tempo of an 8 count', () => {
  it('reads eight beats in its length', () => {
    expect(bpmOf(3.5)).toBe(137)
  })
})

/* Enter while the finder counts: the first press is the 1 the 8 counts start
   from, and each after it ends an 8 count, until `over` of them are in. */
describe('a press while counting', () => {
  it('starts the count on the first press', () => {
    expect(pressed({ marks: [], over: 3, at: 2 })).toEqual([2])
  })

  it('adds each press after it', () => {
    expect(pressed({ marks: [2, 5.5], over: 3, at: 9 })).toEqual([2, 5.5, 9])
  })

  it('starts again on a press once the count is in', () => {
    expect(pressed({ marks: [2, 5.5], over: 1, at: 9 })).toEqual([9])
  })
})

describe('how far the presses strayed', () => {
  it('is the furthest any 8 count was from their average', () => {
    expect(spreadOf([1, 4.48, 8.05, 11.5], 3.5)).toBeCloseTo(0.07)
  })

  it('is nothing to say over a single 8 count', () => {
    expect(spreadOf([1, 4.5], 3.5)).toBeNull()
  })
})
