import type { Loop } from './playback'

/* BR-18. The floor is not a useful loop length, it is the distance that stops
   the two handles crossing or landing on each other. */
export const MIN_LOOP = 0.2

/* One second, for the arrow keys and for the seek buttons alike. Fixed rather
   than scaled to the loop: the question of whether it should scale was closed at
   US-01-08's approval gate, on the grounds that it is a scrubbing-precision step
   and a second is about the coarseness of a beat. */
export const NUDGE = 1

/* #98. A tenth of a second, for ← and → on a paused clip with no handle in
   hand: finer than `NUDGE`, because what it is for is looking at a move a few
   frames at a time. A first guess, to be tuned in use. */
export const SCRUB_STEP = 0.1

export type Handle = 'a' | 'b'

/* Only the two fields the arithmetic reads, rather than a whole `DOMRect`. It
   keeps the mapping testable without a layout engine, which jsdom does not have
   — see `loopRange.test.ts`. */
export type Track = {
  readonly left: number
  readonly width: number
}

export const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max)

/* How far along an element a pointer is, as a fraction. Both bars on this screen
   ask this — the loop track against the clip, the position bar against whatever
   it currently spans (`scrubSpan.ts`) — and they differ only in what they
   multiply it by, so the reading itself is stated once.

   A track that has not been laid out has no width, and dividing by it gives
   Infinity — which would then be written to `currentTime`. Answering 0 makes
   both callers land on the start of their own range without either needing a
   case for it. */
export const ratioAt = ({
  clientX,
  track,
}: {
  readonly clientX: number
  readonly track: Track
}) => (track.width <= 0 ? 0 : clamp((clientX - track.left) / track.width, 0, 1))

export const timeAt = ({
  clientX,
  track,
  duration,
}: {
  readonly clientX: number
  readonly track: Track
  readonly duration: number
}) => ratioAt({ clientX, track }) * duration

/* #147. BR-18 and the clip's bounds, for a loop made from two raw numbers: a
   press, a sum, a boundary parked at the end, a handle dragged. Every such loop
   comes through here, so the rule cannot be kept on one route and dropped on
   another, as the Loop Finder's own copy of it kept the floor and lost the clip
   (#121).

   When the two are closer than the floor, one of them gives way. B, unless told
   otherwise: on most routes A is the press the dancer made. The clip's bounds
   are applied last, and that ordering is the whole content of the
   shorter-than-the-floor case: on a clip of 0.1 s the floor would push B out
   past the end, and a clip you can see beats a rule about how long a loop
   should be. */
export const loopBetween = ({
  a,
  b,
  duration,
  yielding = 'b',
}: {
  readonly a: number
  readonly b: number
  readonly duration: number
  readonly yielding?: Handle
}): Loop => {
  if (yielding === 'a') {
    const end = clamp(b, 0, duration)

    return { a: clamp(Math.min(a, end - MIN_LOOP), 0, duration), b: end }
  }

  const start = clamp(a, 0, duration)

  return { a: start, b: clamp(Math.max(b, start + MIN_LOOP), 0, duration) }
}

/* The one place a boundary moves. The drag, the arrow keys and Home/End all come
   through here. The handle in hand is the one that gives way, so it stops short
   of the other rather than pushing it along. */
export const movedTo = ({
  loop,
  handle,
  seconds,
  duration,
}: {
  readonly loop: Loop
  readonly handle: Handle
  readonly seconds: number
  readonly duration: number
}): Loop =>
  handle === 'a'
    ? loopBetween({ a: seconds, b: loop.b, duration, yielding: 'a' })
    : loopBetween({ a: loop.a, b: seconds, duration })
