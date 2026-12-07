import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router'

import type { Clip } from '../clips/clip'
import { formatTenths } from '../clips/format'
import type { ClipCache } from '../clips/clipCache'
import { browserClipCache } from '../clips/clipCache'
import { shapeOfYouTube, type ShapeYouTube, type VideoShape } from '../clips/youtube'
import type { DriveApi } from '../drive/driveApi'
import { browserDriveApi } from '../drive/driveApi'
import type { SavedLoop } from '../loops/loop'
import { loopsFor } from '../loops/loopsChange'
import type { LoopsHandle } from '../loops/useLoops'
import { chainedSpan, inStartOrder } from './chain'
import { ClipName } from './ClipName'
import { useClipSource } from './clipSource'
import { browserSendLoop } from './browserSendLoop'
import { KeyMap } from './KeyMap'
import { BarLane } from './BarLane'
import {
  barsFrom,
  bpmOf,
  type Count,
  countsReached,
  type Group,
  groupsOf,
  pressed,
  spreadOf,
  WIGGLE,
} from './loopFinder'
import { LoopFinderPanel } from './LoopFinderPanel'
import { LoopNote } from './LoopNote'
import { linkFromA, loopFileName, type SendLoop } from './loopShare'
import { KEY_TIMINGS, READOUT_FOR, repeatWhileHeld } from './keys'
import { clamp, type Handle, MIN_LOOP, NUDGE, SCRUB_STEP } from './loopRange'
import { LoopSlider } from './LoopSlider'
import type { PlaybackSurface } from './playbackSurface'
import {
  decoded,
  type Loop,
  opening,
  type Playback,
  undecodable,
  wholeClip,
} from './playback'
import { beingEdited, nameToKeep, noteToKeep, unwritten } from './savedLoops'
import { SavedLoopsPanel } from './SavedLoopsPanel'
import type { SendState } from './SendLoopButton'
import { BackGlyph, ForwardGlyph, SeekButton } from './SeekButton'
import { enterSets, isTyping } from './shortcuts'
import { ShortcutHint } from './ShortcutHint'
import { SPEED_STEP, stepped } from './speed'
import { SpeedStepper } from './SpeedStepper'
import {
  LoopGlyph,
  PauseGlyph,
  PlayGlyph,
  StartGlyph,
  TransportButton,
} from './TransportButton'
import {
  type Gate,
  idle,
  type Move,
  requested,
  SEEK_BACKSTOP,
  settled,
} from './seekGate'
import { COUNTDOWN, TRY_NEW_UI, useSessionSwitch } from './useSessionSwitch'
import { useWideScreen } from './useWideScreen'
import { VideoProgress } from './VideoProgress'
import { YouTubeFrame } from './YouTubeFrame'
import { browserMountYouTube, type MountYouTube } from './youtubeMount'
import { ARRIVED, BUFFERING, ENDED, PLAYING } from './youtubeSurface'

/* Asked of the element every time, rather than of a flag the screen keeps.
   Playback stops for reasons the app never hears about — the clip ends, the phone
   takes a call — and a second copy of the answer would be wrong by then, costing
   the dancer a tap that appears to do nothing. */
const togglePlay = (surface: PlaybackSurface | null) => {
  if (!surface) return

  if (!surface.paused) {
    surface.pause()
    return
  }

  void surface.play()
}

/* Every glyph on this screen is the same stroked 24-unit box and differs only in
   its paths and its size, so the box is written once. Decorative throughout —
   each one sits inside a control that already carries the accessible name. */
const Glyph = ({
  children,
  size = 'h-5 w-5',
}: {
  readonly children: ReactNode
  readonly size?: string
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={size}
  >
    {children}
  </svg>
)

/* #121. The Loop Finder while it is on: the 8 count found (null until it is
   confirmed), the loop being tried (by its first bar), the lines joined, and
   what the player was set to before, to go back to. */
type Finder = {
  readonly before: {
    readonly loop: Loop
    readonly looping: boolean
    readonly nextPoint: Handle
    readonly editingId: string | null
    readonly chain: readonly string[]
  }
  readonly count: Count | null
  readonly trying: number | null
  readonly joins: readonly number[]
}

/* #105. Where the count before the loop comes round starts: 3, 2, 1. */
const COUNT_FROM = 3

/* #86, #105. One of the player's experimental switches, in its header: the
   brand's accent while on, the controls' grey while off. */
function SwitchPill({
  on,
  onToggle,
  children,
  tone = 'accent',
  disabled = false,
}: {
  readonly on: boolean
  readonly onToggle: (on: boolean) => void
  readonly children: ReactNode
  /* #121: a mode in its own colour, rather than a setting in the brand's */
  readonly tone?: 'accent' | 'finder'
  readonly disabled?: boolean
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={() => onToggle(!on)}
      className={`rounded-full px-3 py-1 text-xs font-semibold disabled:opacity-40 ${
        !on
          ? 'bg-control text-ink/70 hover:bg-control-hi'
          : tone === 'finder'
            ? 'bg-finder text-white'
            : 'bg-accent text-on-accent'
      }`}
    >
      {children}
    </button>
  )
}

const ExpandIcon = () => (
  <Glyph>
    <path d="M4 9V4h5" />
    <path d="M20 9V4h-5" />
    <path d="M4 15v5h5" />
    <path d="M20 15v5h-5" />
  </Glyph>
)

const CloseIcon = () => (
  <Glyph>
    <path d="M6 6l12 12" />
    <path d="M18 6L6 18" />
  </Glyph>
)

/* How much of the clip has arrived. Same shape as the upload bar on a tile
   (`ClipTile`), because it is the same fact travelling the other way — and the
   bar is drawn only where there is a fraction to draw: an absent length would
   otherwise show as a bar pinned at zero, which reads as a stalled download
   rather than an unknown one. */
function Downloaded({ fraction }: { readonly fraction: number | undefined }) {
  if (fraction === undefined) return null

  const percent = Math.round(fraction * 100)

  return (
    <div
      role="progressbar"
      aria-label="Fetching this clip from Drive"
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      className="mx-auto mt-3 h-1 w-40 overflow-hidden rounded bg-white/25"
    >
      <div
        className="h-full bg-accent transition-[width] duration-300"
        style={{ width: `${percent}%` }}
      />
    </div>
  )
}

/* Back to the grid, not back in history: the criterion says the Clips screen
   returns, and a history step returns wherever you came from. Its own component
   because the header below is no longer the only place it appears — a clip still
   being opened needs the way out before it has anything else to show.

   Up a route rather than to `/`, so the player never needs to know which
   app it is in — the showcase's or the dancer's own (#77). */
function BackToClips() {
  return (
    <Link
      to=".."
      aria-label="Back to clips"
      className="-ml-2 flex items-center gap-1 rounded-lg px-2 py-1 text-sm font-medium text-ink/60 hover:text-ink"
    >
      <Glyph size="h-4 w-4">
        <path d="M15 5l-7 7 7 7" />
      </Glyph>
      Clips
    </Link>
  )
}

/* Just the header, so the way back out is where it always is. Reached while the
   library is still arriving, which is the ordinary case for opening `/clip/:id`
   directly — a reload, a bookmark, or the link the dancer sent to their own
   phone. */
function Opening() {
  return (
    <div className="min-h-screen bg-shell text-ink">
      <header className="flex items-center gap-2 px-4 py-3">
        <BackToClips />
        <span role="status" className="truncate text-sm text-ink/40">
          Opening…
        </span>
      </header>
    </div>
  )
}

export function PlayerScreen({
  onOpened,
  clips,
  loops,
  driveApi = browserDriveApi,
  clipCache = browserClipCache,
  onBytes,
  stillLoading = false,
  demo = false,
  onRename,
  mountYouTube = browserMountYouTube,
  shapeYouTube = shapeOfYouTube,
  sendLoop = browserSendLoop,
}: {
  readonly clips: readonly Clip[]
  /* Fired once the path has resolved to a clip the library holds (#16), which
     is what **Last opened** orders by. Not on every render and not before the
     bounce: a path naming no clip is not an open. */
  readonly onOpened: (clipId: string) => void
  /* The loops, from above both screens. The player no longer keeps a list of
     its own: US-01-15 puts them in Drive, and the Clips screen counts the same
     ones, so a second copy read separately would be a second copy free to
     disagree. */
  readonly loops: LoopsHandle
  readonly driveApi?: DriveApi
  readonly clipCache?: ClipCache
  /* Handed the clip's bytes once they are in hand, however they arrived. #77
     uses it to make the still an older clip never had — the bytes are already
     here to play it, so the library heals a clip at a time rather than being
     migrated wholesale. */
  readonly onBytes?: (clipId: string, bytes: Blob) => void
  /* Whether the library has answered yet. Without this the player cannot tell
     "this clip does not exist" from "we have not looked yet", and would bounce
     every direct open straight back to a grid that is also still loading —
     making a stored clip unreachable by its own URL. */
  readonly stillLoading?: boolean
  /* #77: the player in the showcase, where a video's name is not the
     visitor's to change. */
  readonly demo?: boolean
  /* #54. Resolves to whether Drive took the name. Dropped in the demo, whose
     clip is not the visitor's to rename. */
  readonly onRename?: ((clip: Clip, name: string) => Promise<boolean>) | undefined
  /* #20. Where YouTube's player comes from — the IFrame API in the browser, a
     stand-in under test. */
  readonly mountYouTube?: MountYouTube | undefined
  /* #90. Which way a YouTube video faces — oEmbed in the browser, a stand-in
     under test. */
  readonly shapeYouTube?: ShapeYouTube | undefined
  /* #123. How a loop is cut and handed on — WebCodecs, the share sheet and
     the clipboard in the browser, a stand-in under test. */
  readonly sendLoop?: SendLoop | undefined
}) {
  const { clipId } = useParams()
  const clip = clips.find((candidate) => candidate.id === clipId)

  if (!clip && stillLoading) return <Opening />

  /* The path is user-editable, so it can name a clip that is not here. Replace
     rather than push, or Back lands on the dead URL and bounces straight out
     again. Up a route, for `BackToClips`' reason. */
  if (!clip) return <Navigate to=".." replace />

  /* Mounted only once there is a clip, and keyed on it. Everything below is
     seeded from the clip, and a direct open — a reload, a bookmark, the link
     sent to the phone — has none on its first render: seeding from that would
     settle "cannot be played" for a clip that had merely not arrived, and no
     later render would take it back. */
  return (
    <OpenedClip
      key={clip.id}
      clip={clip}
      loops={loops}
      driveApi={driveApi}
      clipCache={clipCache}
      onBytes={onBytes}
      onOpened={onOpened}
      onRename={demo ? undefined : onRename}
      showcase={demo}
      mountYouTube={mountYouTube}
      shapeYouTube={shapeYouTube}
      sendLoop={sendLoop}
    />
  )
}

function OpenedClip({
  clip,
  loops,
  driveApi,
  clipCache,
  onBytes,
  onOpened,
  onRename,
  mountYouTube,
  shapeYouTube,
  sendLoop,
  showcase,
}: {
  readonly clip: Clip
  readonly loops: LoopsHandle
  readonly driveApi: DriveApi
  readonly clipCache: ClipCache
  readonly onBytes?: ((clipId: string, bytes: Blob) => void) | undefined
  readonly onOpened: (clipId: string) => void
  readonly onRename: ((clip: Clip, name: string) => Promise<boolean>) | undefined
  readonly mountYouTube: MountYouTube
  readonly shapeYouTube: ShapeYouTube
  readonly sendLoop: SendLoop
  /* #102. Opened from the showcase, by a visitor rather than a dancer. */
  readonly showcase: boolean
}) {
  /* #16. Here rather than in the parent because this component is keyed on the
     clip and mounted only once the path has resolved to one the library holds —
     so it fires exactly once per open, and a path naming no clip never counts
     as one. It does not wait for the bytes: the dancer opened the clip whether
     or not Drive could produce it. */
  useEffect(() => {
    onOpened(clip.id)
  }, [clip.id, onOpened])

  /* Named here rather than inline at the call below, because `useClipSource`
     depends on it: a new function each render would re-run its effect and
     re-fetch the clip every time anything on this screen changed. */
  const report = useCallback(
    (bytes: Blob) => {
      onBytes?.(clip.id, bytes)
    },
    [clip.id, onBytes],
  )
  /* One of three places now: the file it was added from, the copy this device
     already cached, or a fresh download out of Drive. A clip opened on the
     device that uploaded it never downloads, and after US-01-16 neither does
     one opened twice anywhere. */
  const source = useClipSource(clip, driveApi, clipCache, report)
  const [zen, setZen] = useState(false)
  /* BR-01 again: a clip opens at its own speed, and the dancer slows it from
     there. Held here rather than in the stepper because the video element is
     what a rate is finally applied to — a copy kept beside the row of buttons
     would be free to disagree with the clip actually playing. */
  const [speed, setSpeed] = useState(1)
  /* A clip with no source never reaches either failure route — nothing loads, so
     no error fires and no metadata arrives — and it would sit as a blank surface
     saying nothing, which is the silence this story exists to remove. There is
     no length to wait for, so it opens undecodable rather than opening. */
  const [playback, setPlayback] = useState<Playback>(
    clip.src ?? clip.driveId ? opening : undecodable,
  )
  /* Set from the element's own `play` and `pause` events, never from the tap that
     started it. Playback stops for reasons the app never triggered — the clip
     ends, the phone takes a call — and a flag written by the click would go on
     offering PAUSE on a clip that had already stopped. It is the same answer
     US-01-06 refused to copy, sourced the one way that cannot drift from it. */
  const [playing, setPlaying] = useState(false)
  /* US-01-06 toggled playback from the clip's own `onClick`, so it never needed a
     handle on the element. A control sitting outside it does, and so does the
     enforcement below, which has to read and write `currentTime`. */
  const surface = useRef<PlaybackSurface | null>(null)
  /* A callback rather than the ref itself, because the ref holds a surface
     rather than an element (#20) — and stable, because a new function each
     render would detach and reattach the element every time. */
  const attachVideo = useCallback((element: HTMLVideoElement | null) => {
    surface.current = element
  }, [])
  /* #20. The video this clip plays from YouTube, or undefined for a clip with
     bytes of its own. */
  const youtube = clip.source === 'youtube' ? clip.videoId : undefined
  /* Whether YouTube has started playing once. Until it has, a tap on the video
     goes to YouTube's own button — iOS may insist the first play starts inside
     the iframe. After it, a layer over the iframe takes the taps, so play and
     pause are the player's and the keyboard focus stays on the page. */
  const [started, setStarted] = useState(false)
  /* What YouTube says it is playing at, which below 0.25 is not what was asked
     for. Null until it has said anything. */
  const [youtubeRate, setYoutubeRate] = useState<number | null>(null)
  /* #90. Which way the video faces, which decides the frame's shape: a Short
     in a 16:9 frame plays as a strip with black either side. Landscape until
     oEmbed says otherwise, and the frame reshapes around YouTube when it does,
     never remounting it (BR-08). */
  const [shape, setShape] = useState<VideoShape>('landscape')

  useEffect(() => {
    if (youtube === undefined) return

    let current = true

    void shapeYouTube(youtube).then((found) => {
      if (current) setShape(found)
    })

    return () => {
      current = false
    }
  }, [youtube, shapeYouTube])
  /* Where the marker is drawn. The element's own `currentTime` is the truth, but
     it changes without telling React anything, so the screen needs a copy it can
     re-render from — sampled below at the rate BR-07 sets. */
  const [time, setTime] = useState(0)
  /* BR-19. Whether the dancer has hold of a loop boundary, reported by the
     slider — the only thing that can tell a held handle from a released one.
     Enforcement stands down while it is true, because the two would otherwise
     fight over the same playhead and enforcement would win on the next frame. */
  const [adjusting, setAdjusting] = useState(false)
  /* BR-03. Which boundary the next enter press lands on, cycling A, B, A… The
     dancer is told this rather than left to remember it — the hint line reads it
     too, which is why it is state here rather than something the handler keeps to
     itself. */
  const [nextPoint, setNextPoint] = useState<Handle>('a')
  /* #94, on trial. Whether the new layout has the A/B slider out under the
     clip. Put away to begin with, so the clip has its room, and brought out by
     the Slider checkbox. Space did it too for a while; #96 took that back, as
     the slider vanishing at B hid that a loop was waiting to be saved. The
     one-column player ignores it. */
  const [sliderOut, setSliderOut] = useState(false)
  /* Whether this is a laptop or a desktop (#81, #86): where the experimental
     switches are offered, and where they take effect. */
  const wide = useWideScreen()
  /* #105, desktop-first. A 3, 2, 1 count before the loop comes round, so the
     dancer has a few seconds to get back into position: the clip goes back to
     A and holds there, paused, while `count` runs down, then plays on. Null
     while nothing is counting. On to begin with; off for the session once
     turned off. */
  const [countdownOn, setCountdownOn] = useSessionSwitch(COUNTDOWN)
  const countingIn = wide && countdownOn
  const [count, setCount] = useState<number | null>(null)
  /* #116. What the last arrow key did, shown over the clip for a moment: the
     speed it set, or the time it scrubbed to. A fresh object each key, so the
     moment starts over from the latest. */
  const [readout, setReadout] = useState<{
    readonly of: 'speed' | 'time'
  } | null>(null)
  /* #116. The arrow key held down, and the way to stop its repeat. One at a
     time: a second arrow takes over from the first. */
  const held = useRef<{ readonly key: string; readonly letGo: () => void } | null>(
    null,
  )
  /* #116. Whether the clip was playing when the arrows paused it, and so plays
     on once they stop; and the wait before it does. */
  const pausedByScrub = useRef(false)
  const resume = useRef<ReturnType<typeof setTimeout> | null>(null)

  const stopResume = () => {
    if (resume.current !== null) clearTimeout(resume.current)
    resume.current = null
  }

  /* Played or paused some other way, the clip is the dancer's again, and the
     scrub has nothing to play on from. */
  const forgetScrub = () => {
    stopResume()
    pausedByScrub.current = false
  }
  /* The loops kept against *this* clip, read out of the one file that holds
     every clip's. Not state here any more: US-01-15 made Drive the owner, and
     what the panel lists is what Drive has taken — which is the whole of "write
     first, then show".

     The name the next loop would take is still the screen's, because the `s`
     shortcut is bound at the window and saves under whatever the field is
     showing, which it could not read from inside the panel. The mockup reaches
     back through a ref; one owner costs less than a second copy. */
  const saved = loopsFor(loops.loops, clip.id)
  const [loopName, setLoopName] = useState('')
  /* #127. The note typed since a loop was last opened or written, or null for
     nothing typed — which `noteToKeep` reads as the note the open loop already
     has. Held the way the name is, and for its reason, but read the other way
     round: the field shows that note as a value to add to. On a phone, which
     draws no field, it stays null, so a loop corrected there keeps its note. */
  const [loopNote, setLoopNote] = useState<string | null>(null)
  /* Which saved loop the player is *on*, and therefore the one a save writes
     over (#30). Set only by opening one from the list, and let go by every
     write that lands (#71). #30 also set it by saving one, so a correction
     would not need a click — and the next section framed and saved went over
     the loop just kept. Editing a loop is the deliberate act now, not saving
     one.

     An id rather than the loop itself, looked up against the list below. The
     list is Drive's, not this screen's, so a held copy would be a second answer
     free to disagree with it — and a loop removed, here or on the other device,
     has to stop being the one a save writes to rather than linger as a stale
     target. Same argument #28 makes for holding the chain as ids.

     The two are deliberately separate: the chain is *which loops to play*, this
     is *which loop a save writes to*. Ticking one into a run is not opening it,
     and a chain of four would have no single answer to give this. */
  const [editingId, setEditingId] = useState<string | null>(null)
  /* Which saved loops are ticked into one run (#28). Ids rather than loops, so a
     list changing underneath — a save, a removal, the other device's copy
     arriving — cannot leave a stale copy of a loop ticked.

     Held here rather than in the panel because ticking one *plays* it: the loop,
     the tempo and the playhead all move, and those live on this screen. It is
     not written anywhere, and that is the point — a chain is a way to play the
     loops already saved, not another loop to save. */
  const [chain, setChain] = useState<readonly string[]>([])
  /* #123. The one saved loop being sent, and where it has got to. One at a
     time: a cut is seconds of encoding, and two at once would only share the
     encoder. The cut is kept while a phone's share sheet waits for a tap. */
  const [sending, setSending] = useState<{
    readonly id: string
    readonly state: Exclude<SendState, 'idle'>
    readonly file?: File
  } | null>(null)

  /* Gone or not gone, said for a moment and then let go */
  useEffect(() => {
    if (sending === null || (sending.state !== 'sent' && sending.state !== 'failed')) return

    const settled = setTimeout(() => setSending(null), 2000)

    return () => clearTimeout(settled)
  }, [sending])

  /* #121. The Loop Finder, a mode of its own; null while it is off. How many
     8 counts it averages over, and the presses so far. */
  const [finder, setFinder] = useState<Finder | null>(null)
  const [over, setOver] = useState(1)
  const [marks, setMarks] = useState<readonly number[]>([])
  /* How far each of its loops reaches past its bars, as a percentage of one */
  const [wiggle, setWiggle] = useState(WIGGLE)

  /* One seek in flight at a time, and the rest of the drag dropped rather than
     queued — #23. A ref rather than state because every read and write happens
     inside the same pointermove, and re-rendering per move would put a frame
     between the finger and the seek it asked for. */
  const gate = useRef<Gate>(idle)

  /* The way back out of a seek that never reports. Armed with the seek and
     cleared by whatever settles it, so at most one is ever outstanding. */
  const backstop = useRef<ReturnType<typeof setTimeout> | null>(null)

  const disarm = () => {
    if (backstop.current !== null) clearTimeout(backstop.current)
    backstop.current = null
  }

  const issue = (move: Move) => {
    gate.current = move.gate

    /* Nothing going out. The backstop stands down only when there is no longer a
       seek for it to cover — a request that was *held back* leaves the one before
       it still in flight, and clearing the timer then would take away the only
       way back out of a seek that never reports. */
    if (move.seek === null) {
      if (!move.gate.inFlight) disarm()
      return
    }

    disarm()

    /* Armed before the write, not after: the element can report back inside the
       assignment itself, and a backstop armed afterwards would outlive the seek
       it was covering. */
    backstop.current = setTimeout(
      () => issue(settled(gate.current)),
      SEEK_BACKSTOP,
    )

    /* Exact, never `fastSeek`. That was tried at the mockup gate and removed: it
       snaps to the nearest keyframe, seconds away on this footage, so it *is* the
       freeze-and-jump it looks like a cure for and it takes the frame-by-frame
       resolution with it. */
    if (surface.current) surface.current.currentTime = move.seek
  }

  /* Writes both, because a scrub while paused moves the playhead and no frame is
     scheduled to notice: the marker would sit where the clip used to be until
     something else started it.

     `setTime` takes the position asked for rather than the one issued, so the
     drawn playhead follows the finger even while the seek that will catch up to
     it is still in flight. */
  const seekTo = (seconds: number) => {
    issue(requested(gate.current, seconds))
    setTime(seconds)
  }

  /* The element saying the seek arrived, which is the only thing that can. Loop
     enforcement writes `currentTime` straight onto the element without asking the
     gate — a correctness rule, not a drag — and the `seeked` it fires lands here
     too, where settling an idle gate is a no-op. */
  const seekLanded = () => issue(settled(gate.current))

  /* B sits at the clip's end until US-01-08 moves it (BR-01), so reaching B and
     running out are the same instant — and the clip can win that race, ending
     before the frame that would have sent it back. Once it has ended it is
     paused, so the loop has stopped scheduling frames and nothing is left to
     notice. Handled on the one signal that always arrives, from a <video> or
     from YouTube (#20). */
  const ended = () => {
    if (playback.kind !== 'ready' || !playback.looping) return

    seekTo(playback.loop.a)

    /* #105: held at A for the count, which plays it on. */
    if (countingIn) setCount(COUNT_FROM)
    else void surface.current?.play()
  }

  useEffect(() => {
    if (readout === null) return

    const gone = setTimeout(() => setReadout(null), READOUT_FOR)

    return () => clearTimeout(gone)
  }, [readout])

  /* Nothing held goes on repeating, and nothing plays on, once the player has
     gone. */
  useEffect(
    () => () => {
      held.current?.letGo()
      if (resume.current !== null) clearTimeout(resume.current)
    },
    [],
  )

  /* #105. A second a number, and at the end of it the clip plays on. Started
     by the loop coming round; stopped by anything that plays the clip first. */
  useEffect(() => {
    if (count === null) return

    const next = setTimeout(() => {
      if (count > 1) {
        setCount(count - 1)
        return
      }

      setCount(null)
      void surface.current?.play()
    }, 1000)

    return () => clearTimeout(next)
  }, [count])

  /* Whether the clip was already silent when the bar was taken hold of, so
     letting go can put the sound back the way it was rather than switching it
     on. A dancer practising silently in a studio has the clip muted already, and
     a scrub that handed them audio would be a worse bug than the one below. */
  const mutedBefore = useRef(false)

  /* The clip goes quiet for as long as a hand is on it. #23 made a slow drag
     resolve frame by frame — the thing the bar exists for — and every one of
     those frames lands its own fragment of sound, so scanning slowly through a
     turn is a burst of clicks and half-syllables. The finer the scrub the worse
     it gets, which is the backwards relationship #21's rescale was built to
     break.

     Both surfaces, not just the bar. Dragging A or B seeks continuously too, and
     what comes out is the clip sped up or slowed to whatever rate the hand
     happens to be moving at — the same noise arriving by a different route.

     It rides on `adjusting` because that is already the app's answer to "is the
     dancer holding the playhead", set by the scrub bar and both loop handles
     (BR-19). A second flag tracking the same fact could only ever disagree with
     it. */
  const hushWhileHeld = (held: boolean) => {
    const video = surface.current

    if (video) {
      if (held) mutedBefore.current = video.muted

      video.muted = held || mutedBefore.current
    }

    setAdjusting(held)
  }

  /* Written straight onto the element, because `playbackRate` is a property
     rather than an attribute React could render. Nothing here plays, pauses or
     touches `looping`, and the enforcement below does not take the rate as a
     dependency — so a rate changed mid-section neither stops the clip nor tears
     down the loop holding it, which is the half of the criterion about what
     must *not* happen. */
  useEffect(() => {
    if (surface.current) surface.current.playbackRate = speed
  }, [speed])

  /* BR-07 as extended at US-01-08's approval gate. A second callback rather than
     a share of the enforcement one below, which is gated on looping as well as
     playing — a marker riding on that would freeze the moment the dancer
     released the loop, at exactly the point they are watching where the clip has
     got to. Gated on playing alone, so a paused clip still schedules nothing.

     The rate is not a dependency here either: a slowed clip reports a slower
     `currentTime` and the marker follows it, so there is nothing to recompute.

     `adjusting` stands it down for #23, the way it already stands enforcement
     down under BR-19 — and for the same reason, one step further along. A seek
     takes ~50 ms to land and a pointermove arrives every few, so through a drag
     the element's `currentTime` is wherever the decoder has got to rather than
     where the finger is. Sampling it then snaps the marker back behind the thumb
     a frame after the drag put it there — the finger at 75% and the fill at 25%
     underneath it, which is the rubber-band that read as the bar fighting the
     hand. While the drag holds, `seekTo`'s own optimistic `setTime` is the only
     thing that moves the marker, so it tracks the finger and the clip catches
     up. */
  useEffect(() => {
    if (playback.kind !== 'ready' || !playing || adjusting) return

    let frame = 0
    const tick = () => {
      if (surface.current) setTime(surface.current.currentTime)

      frame = requestAnimationFrame(tick)
    }

    frame = requestAnimationFrame(tick)

    return () => cancelAnimationFrame(frame)
  }, [playback.kind, playing, adjusting])

  /* BR-07: per animation frame, not on the video's own progress events. Those
     fire at about 4 Hz, and the spike measured 86 ms of overshoot on a two-second
     loop that way — long enough to see the clip run past B before it comes back,
     which is the stutter this whole rule exists to avoid.

     `frame` is reassigned because each tick books the next one and the cleanup
     has to cancel whichever is outstanding; there is no way to hold that without
     a mutable handle.

     `adjusting` is BR-19: a boundary under the dancer's hand is being framed,
     not played, and the seek that shows them where it is would be undone here on
     the next frame. Standing down for the length of the hold rather than
     reworking the comparison, because the clip genuinely is at B — it was put
     there on purpose, and there is no reading of `currentTime` that can tell
     that apart from having arrived. */
  useEffect(() => {
    if (playback.kind !== 'ready' || !playback.looping || !playing) return
    if (adjusting) return

    const { a, b } = playback.loop

    let frame = 0
    const tick = () => {
      const video = surface.current

      if (video && video.currentTime >= b) {
        video.currentTime = a

        /* #105: held at A for the count, which plays it on. Pausing stops the
           clip's frames, and with them this loop, until it does. */
        if (countingIn) {
          video.pause()
          setCount(COUNT_FROM)
        }
      }

      frame = requestAnimationFrame(tick)
    }

    frame = requestAnimationFrame(tick)

    return () => cancelAnimationFrame(frame)
  }, [playback, playing, adjusting, countingIn])

  /* Only a ready clip has a loop to move, and the guard is the type's rather than
     a check: `playback.loop` does not exist on the other two states. */
  const putLoop = (loop: Loop) => {
    setPlayback((held) => (held.kind === 'ready' ? { ...held, loop } : held))
  }

  /* The slider's route in, and UC-01 alternate flow 11a with it: moving B is the
     other way of finishing a loop that enter left half-set, so it re-arms enter
     for A. Space and the handles are two ways into one state, not two states.

     Only B, because A being set is what made the loop half-set in the first place
     — moving it again leaves enter waiting for the B still missing.

     Space does not come through here. It sets its own boundary and arms its own
     next one in the same press, and routing it past this would have the two fight
     over `nextPoint` inside one batch. */
  const changeLoop = (loop: Loop) => {
    /* #121: a hand on the slider while the finder counts leaves the presses
       behind */
    if (finder !== null && finder.count === null) setMarks([])

    if (playback.kind === 'ready' && loop.b !== playback.loop.b) setNextPoint('a')

    putLoop(loop)
  }

  /* BR-04: half a loop is not a loop. Between enter setting A and enter setting
     B, B is still parked at the clip's end (BR-02), so a save would keep a
     section nobody chose.

     Derived from `nextPoint` rather than stored, and derived *here* rather than
     in the panel, because every route in has to read the same answer: the button
     greys, the `s` key does nothing, and `Enter` in the name field does nothing,
     all off this one expression. The mockup makes the same point in a comment —
     it guards inside `saveLoop` rather than at the key handler "so the button
     obeys the same rule". */
  const halfSet = nextPoint === 'b'

  /* The entry a save writes over, or null for a new one. Looked up against the
     list every render rather than held, so it cannot outlive the loop it names:
     remove the entry being corrected and the panel goes back to adding, which
     is what its label then says. */
  const editing = beingEdited(saved, editingId)

  /* Whether that entry and the player have parted company. Worked out here
     because this is where every part of the comparison already is — the loop,
     the rate, and the name the field would keep. */
  const unsaved =
    editing !== null &&
    playback.kind === 'ready' &&
    unwritten({
      entry: editing,
      loop: playback.loop,
      speed,
      name: nameToKeep({ typed: loopName, editing, saved }),
      note: noteToKeep({ typed: loopNote, editing }),
    })

  /* UC-01 steps 18–19, and BR-09: what is kept is the name, A, B *and* the speed,
     because the tempo a section was learned at is part of the loop rather than a
     setting that happened to be on at the time.

     The boundaries come off `playback`, which is where the loop actually is —
     never off a copy, for the reason `nudge` and `togglePlay` both give.

     BR-10: an empty field means the name that was offered — the open loop's own,
     or the next number going (`nameToKeep`) — and a field holding only spaces is
     empty in every sense the dancer intends.

     A UUID rather than a count, so that the laptop's third loop and the phone's
     third loop do not claim the same identity in `loops.json`. Minted only where
     there is no entry: a correction is the same loop, and the id is what makes
     it the same loop in a file two devices are both writing.

     Refused while a write is already going, alongside BR-04's half-set guard
     and for a reason of the same kind: there is nothing to save right now.
     Without it, a Save pressed twice inside the two hundred milliseconds keeps
     the same section again under the next offered name.

     Everything the two writes have in common lives here, and what differs —
     which id the loop carries, and which way it goes into Drive — is a
     parameter rather than a second copy of the guard. That is what BR-04 means
     by the guard being single, now across four routes in rather than three. */
  const writeLoop = (
    entry: SavedLoop | null,
    to: (loop: SavedLoop) => Promise<boolean>,
  ) => {
    if (playback.kind !== 'ready' || halfSet || loops.writing) return

    /* #127. Read against the loop that is open rather than `entry`, unlike the
       name: the field is showing that loop's note as a value, so Save as new
       keeps what is on screen. An empty note is written as none. */
    const note = noteToKeep({ typed: loopNote, editing })

    const kept: SavedLoop = {
      id: entry?.id ?? crypto.randomUUID(),
      name: nameToKeep({ typed: loopName, editing: entry, saved }),
      a: playback.loop.a,
      b: playback.loop.b,
      speed,
      ...(note === '' ? {} : { note }),
    }

    /* Once Drive has taken the loop, the player goes back to the way a clip
       opens (#71): the whole clip framed, enter armed for A, nothing open,
       nothing ticked and nothing typed — so the next Save is a new loop. The
       loop just written is deliberately *not* left open. #30 left it open so a
       correction would not need a click, and the cost was a dancer framing the
       next section and pressing Save, as they always had, writing it over the
       one they had just kept. Correcting a loop starts from clicking it.

       Only once the write has landed. A dancer who typed "the hard bit" and
       lost the write should not lose what they called it, or the section they
       framed, as well — the retry is then one press rather than a re-frame. */
    void to(kept).then((written) => {
      if (!written) return

      setPlayback((held) =>
        held.kind === 'ready'
          ? { ...held, loop: wholeClip(held.duration) }
          : held,
      )
      setNextPoint('a')
      setEditingId(null)
      setChain([])
      setLoopName('')
      setLoopNote(null)
    })
  }

  /* BR-20: two writes wearing one control (#30). With a loop open it corrects
     that loop in place; with none it adds one, exactly as before. */
  const saveLoop = () => {
    if (editing) {
      writeLoop(editing, (kept) => loops.update(clip.id, kept))
      return
    }

    saveAsNew()
  }

  /* The way out, and deliberately the smaller control. Opening a loop and then
     wanting a second one out of the same stretch of clip is a real move — it is
     just the rarer one, and it is the one that can be undone by a removal.

     It passes no entry, so the name falls back to the next number going rather
     than to the open loop's: two entries called `chasse` would be
     indistinguishable in a list that has no reorder and, until now, no rename. */
  const saveAsNew = () => {
    writeLoop(null, (kept) => loops.save(clip.id, kept))
  }

  /* #123. A saved loop to a friend: a clip from Drive cut to its own MP4, A
     to B, or a YouTube entry, which the app never holds, as a link that opens
     it at A. A phone hands either to the share sheet; a wide screen downloads
     the one and copies the other. */
  const handOn = async (id: string, file: File, phone: boolean) => {
    const handed = await sendLoop.hand(file, phone)

    setSending(handed === 'held' ? { id, state: 'held', file } : { id, state: 'sent' })
  }

  const sendSaved = (entry: SavedLoop) => {
    const phone = !wide
    const failed = () => setSending({ id: entry.id, state: 'failed' })

    /* The tap the share sheet was waiting for: the cut is already made */
    if (sending?.id === entry.id && sending.state === 'held' && sending.file) {
      void handOn(entry.id, sending.file, phone).catch(failed)
      return
    }

    if (sending?.state === 'busy') return

    setSending({ id: entry.id, state: 'busy' })

    if (youtube !== undefined) {
      void sendLoop
        .link(linkFromA(youtube, entry.a), `${clip.name} – ${entry.name}`, phone)
        .then(() => setSending({ id: entry.id, state: 'sent' }))
        .catch(failed)
      return
    }

    const src = source.src

    if (src === undefined) {
      failed()
      return
    }

    void sendLoop
      .cut(src, { a: entry.a, b: entry.b })
      .then((cut) =>
        handOn(
          entry.id,
          new File([cut], loopFileName(clip.name, entry.name), { type: 'video/mp4' }),
          phone,
        ),
      )
      .catch(failed)
  }

  /* #121. The Loop Finder starts from nothing: the whole clip framed and enter
     armed for the first 1, rather than the loops already there. Turning it off
     puts the player back the way it was. */
  const openFinder = () => {
    if (playback.kind !== 'ready') return

    setFinder({
      before: {
        loop: playback.loop,
        looping: playback.looping,
        nextPoint,
        editingId,
        chain,
      },
      count: null,
      trying: null,
      joins: [],
    })
    setMarks([])
    setPlayback((held) =>
      held.kind === 'ready'
        ? { ...held, loop: wholeClip(held.duration), looping: true }
        : held,
    )
    setNextPoint('a')
    setEditingId(null)
    setChain([])
  }

  const closeFinder = () => {
    if (finder === null) return

    const { before } = finder

    setPlayback((held) =>
      held.kind === 'ready'
        ? { ...held, loop: before.loop, looping: before.looping }
        : held,
    )
    setNextPoint(before.nextPoint)
    setEditingId(before.editingId)
    setChain(before.chain)
    setMarks([])
    setFinder(null)
  }

  /* The whole clip framed and enter armed for the first 1, as the finder
     opens and whenever its count starts again. */
  const countAfresh = () => {
    setMarks([])
    setPlayback((held) =>
      held.kind === 'ready' ? { ...held, loop: wholeClip(held.duration) } : held,
    )
    setNextPoint('a')
  }

  /* Enter while the finder counts, taken ahead of the A and B it sets any
     other time. The first press is the 1 the bars start from, and B waits at
     the end of the clip until the last of `over` 8 counts is in; then the
     loop is all of them, to check by ear. */
  const finderEnter = (at: number) => {
    if (finder === null || finder.count !== null || playback.kind !== 'ready') {
      return false
    }

    const next = pressed({ marks, over, at })
    const [one = at] = next

    setMarks(next)

    if (next.length === 1) {
      putLoop({ a: at, b: playback.duration })
      setNextPoint('b')
    } else if (next.length === over + 1) {
      putLoop({ a: one, b: Math.max(at, one + MIN_LOOP) })
      setNextPoint('a')
    }

    return true
  }

  const changeOver = (next: number) => {
    setOver(next)
    countAfresh()
  }

  /* The 8 counts framed, as against the whole clip the finder opens on, and
     one 8 count as their share of it */
  const counted =
    finder !== null &&
    finder.count === null &&
    playback.kind === 'ready' &&
    nextPoint === 'a' &&
    playback.loop.b - playback.loop.a > MIN_LOOP &&
    (playback.loop.a > 0 || playback.loop.b < playback.duration)
      ? playback.loop
      : null
  const countLength = counted === null ? 0 : (counted.b - counted.a) / over

  const confirmCount = () => {
    if (finder === null || counted === null) return

    setFinder({
      ...finder,
      count: { one: counted.a, length: countLength },
      trying: null,
      joins: [],
    })
  }

  /* What the panel reads while counting: the 8 count once it is framed, with
     how far the presses strayed when there were several; until then, how
     many are in. */
  const countReading = () => {
    if (counted !== null) {
      const spread = marks.length === over + 1 ? spreadOf(marks, countLength) : null

      return `${countLength.toFixed(2)}s · ${bpmOf(countLength)} BPM${
        spread === null ? '' : ` · ±${spread.toFixed(2)}s`
      }`
    }

    return over > 1 && marks.length > 0 ? `${marks.length - 1} of ${over}` : ''
  }

  /* Reached by the key handler through a ref, for `saveLoop`'s reason */
  const finderEnterRef = useRef(finderEnter)

  /* #128. Escape leaves zen mode when the clip is isolated, as it always has.
     Otherwise it undoes a mistimed enter: the loop starts again from A, with
     the whole clip framed and enter armed for A, and the open loop and the
     ticked ones let go, so the next save is a new loop rather than the whole
     clip written over one. The playhead stays where it is, so the clip can be
     marked again as it plays. While the Loop Finder counts, its count starts
     again; once it has its bars, there is no loop of A and B to undo. */
  const escape = () => {
    if (zen) {
      setZen(false)
      return
    }

    if (finder !== null) {
      if (finder.count === null) countAfresh()
      return
    }

    setPlayback((held) =>
      held.kind === 'ready' ? { ...held, loop: wholeClip(held.duration) } : held,
    )
    setNextPoint('a')
    setEditingId(null)
    setChain([])
  }

  const escapeRef = useRef(escape)

  /* The 8 count found, cut into bars from its first 1, and the bars as the
     loops they would be saved as. */
  const bars =
    finder?.count && playback.kind === 'ready'
      ? barsFrom(finder.count, playback.duration)
      : []
  const groupsWith = (joins: readonly number[], reach: number) =>
    finder?.count && playback.kind === 'ready'
      ? groupsOf({
          bars,
          joins,
          length: finder.count.length,
          wiggle: reach,
          duration: playback.duration,
        })
      : []
  const groups = groupsWith(finder?.joins ?? [], wiggle)

  /* A loop tried: looped from its lead-in to its run-on, from the top */
  const tryGroup = (group: Group) => {
    if (finder === null) return

    setPlayback((held) =>
      held.kind === 'ready'
        ? { ...held, loop: { a: group.a, b: group.b }, looping: true }
        : held,
    )
    setNextPoint('a')
    setFinder({ ...finder, trying: group.first })
    seekTo(group.a)
    void surface.current?.play()
  }

  /* The loop being tried, after the joins or the reach change under it: the
     one that now holds its first bar, which a join may have moved. */
  const keepTrying = (joins: readonly number[], reach: number) => {
    if (finder === null || finder.trying === null) return null

    const { trying } = finder
    const now = groupsWith(joins, reach).find(
      (group) => group.first <= trying && trying <= group.last,
    )

    if (now) putLoop({ a: now.a, b: now.b })

    return now?.first ?? null
  }

  const toggleJoin = (k: number) => {
    if (finder === null) return

    const joins = finder.joins.includes(k)
      ? finder.joins.filter((one) => one !== k)
      : [...finder.joins, k]

    setFinder({ ...finder, joins, trying: keepTrying(joins, wiggle) })
  }

  const changeWiggle = (next: number) => {
    setWiggle(next)
    if (finder !== null) keepTrying(finder.joins, next)
  }

  /* One loop per group into Drive, in one write, named by its bars and at 1x
     whatever the player's speed: only the times are kept. Once Drive has them
     the finder closes, onto the way a clip opens, as after any save (#71). */
  const saveGroups = () => {
    if (finder === null || groups.length === 0 || loops.writing) return

    const kept = groups.map((group) => ({
      id: crypto.randomUUID(),
      name: group.name,
      a: group.a,
      b: group.b,
      speed: 1,
    }))

    void loops.saveAll(clip.id, kept).then((written) => {
      if (!written) return

      setFinder(null)
      setMarks([])
      setPlayback((held) =>
        held.kind === 'ready' ? { ...held, loop: wholeClip(held.duration) } : held,
      )
      setNextPoint('a')
      setEditingId(null)
      setChain([])
      setLoopName('')
      setLoopNote(null)
    })
  }

  /* Back to counting, from the 8 counts found last time */
  const findAgain = () => {
    if (finder === null || finder.count === null) return

    const { one, length } = finder.count

    putLoop({ a: one, b: one + length * over })
    setNextPoint('a')
    setMarks([])
    setFinder({ ...finder, count: null, trying: null, joins: [] })
  }

  /* The key handler below subscribes on the loop and the armed boundary, and
     nothing else — so it reaches the save through a ref rather than closing over
     it. Taking `saveLoop` as a dependency would re-subscribe the window listener
     on every keystroke typed into the name field, and on every frame the playhead
     marker draws; taking the name and the rate instead does the first of those.

     This is the one place the mockup's ref earns its keep, and it earns it for a
     reason the mockup does not give: what is held here is a *callback*, not a
     copy of an answer, so there is still exactly one place that decides what
     saving means. */
  const saveLoopRef = useRef(saveLoop)
  const saveAsNewRef = useRef(saveAsNew)

  /* #98. One arrow-key step of a scrub, inside the loop while it is held.
     Reached through a ref for `saveLoop`'s reason.

     Each step builds on the last one rather than on where the clip says it is,
     for two reasons that come to the same thing. A held key repeats faster
     than a seek lands, so the newest target may still be held back in the
     gate. And YouTube's report of a paused video's place trails a seek and is
     counted caught up once it is within `ARRIVED` of it (`youtubeSurface`) —
     a third of a second, wider than a step — so a step from the report would
     land where the last one did. The last step stands until the clip is
     somewhere else by more than that: moved by anything but the arrows. */
  const scrubbedTo = useRef<number | null>(null)

  const scrub = (step: number) => {
    const clip = surface.current

    if (playback.kind !== 'ready' || !clip) return

    const reported = gate.current.pending ?? clip.currentTime
    const last = scrubbedTo.current
    const from =
      last !== null && Math.abs(reported - last) < ARRIVED ? last : reported
    const { a, b } = playback.looping ? playback.loop : { a: 0, b: playback.duration }
    const to = clamp(from + step, a, b)

    scrubbedTo.current = to
    seekTo(to)
    setReadout({ of: 'time' })
  }

  const scrubRef = useRef(scrub)

  /* #105, #116. Play or pause, from the transport, the video or space. While
     the count holds the clip at A it is waiting to play on, whatever YouTube
     says of the seek there it may still be buffering, so it plays on at once. */
  const playOrPause = () => {
    if (count !== null) {
      setCount(null)
      void surface.current?.play()
      return
    }

    togglePlay(surface.current)
  }

  /* #116. A scrub pauses a clip that is playing, or held for the count
     (#105), and the clip plays on once the scrub is done. */
  const pauseForScrub = () => {
    const clip = surface.current

    if (!clip || (clip.paused && count === null)) return

    pausedByScrub.current = true
    setCount(null)
    clip.pause()
  }

  const playOrPauseRef = useRef(playOrPause)
  const pauseForScrubRef = useRef(pauseForScrub)

  useEffect(() => {
    saveLoopRef.current = saveLoop
    saveAsNewRef.current = saveAsNew
    scrubRef.current = scrub
    playOrPauseRef.current = playOrPause
    finderEnterRef.current = finderEnter
    escapeRef.current = escape
    pauseForScrubRef.current = pauseForScrub
  })

  /* UC-01 steps 9–10: the section is marked while it goes past, so the shortcut
     listens at the window and nothing has to be focused first.

     Gated on a ready clip, as the mockup gates its handler on a finite duration —
     a clip that will not decode has no position to read and no length to park B
     against. The gate is inside the effect rather than around the key, so a key
     added later binds under it rather than beside it.

     Re-subscribed as the loop moves, which is what the two callbacks above already
     do. The alternative is the mockup's: subscribe once and reach the current loop
     through a ref, which buys nothing here and adds a second copy of the answer. */
  useEffect(() => {
    if (playback.kind !== 'ready') return

    /* #116. A held arrow repeats on the player's own clock (`keys.ts`), so
       the keyboard's repeats are taken and ignored, and the key coming up, or
       the window losing it, ends the hold. */
    const hold = (
      key: string,
      step: () => void,
      timing: { readonly wait: number; readonly every: number },
    ) => {
      held.current?.letGo()
      held.current = { key, letGo: repeatWhileHeld(step, timing) }
    }

    const letGo = () => {
      held.current?.letGo()
      held.current = null
    }

    const onKeyDown = (event: KeyboardEvent) => {
      /* #116. ↑ and ↓ step the speed, as the stepper's + and − do. */
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        if (event.defaultPrevented || isTyping(event.target)) return

        event.preventDefault()
        if (event.repeat) return

        const by = event.key === 'ArrowUp' ? SPEED_STEP : -SPEED_STEP

        hold(
          event.key,
          () => {
            setSpeed((from) => stepped({ from, by }))
            setReadout({ of: 'speed' })
          },
          {
            wait: KEY_TIMINGS.speedHoldDelay,
            every: KEY_TIMINGS.speedRepeatEvery,
          },
        )

        return
      }

      /* #98, #116. ← and → step the clip a little at a time, inside the loop
         while it is held, so a move can be studied without the mouse. Begun
         while the clip plays, the scrub pauses it, and the key coming up starts
         the wait before it plays on; begun from paused, it stays paused. A loop
         handle with focus has already taken the key for itself (it prevents
         the default), and a text field's caret keeps it. */
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        const clip = surface.current

        if (event.defaultPrevented || isTyping(event.target) || !clip) return

        event.preventDefault()
        if (event.repeat) return

        stopResume()
        pauseForScrubRef.current()

        const step = event.key === 'ArrowLeft' ? -SCRUB_STEP : SCRUB_STEP

        hold(event.key, () => scrubRef.current(step), {
          wait: KEY_TIMINGS.scrubHoldDelay,
          every:
            youtube === undefined
              ? KEY_TIMINGS.scrubRepeatEvery
              : KEY_TIMINGS.scrubRepeatEveryYouTube,
        })

        return
      }

      /* A held key repeats at the operating system's rate and every repeat is
         another keydown. Marking a section is one act however long the thumb stays
         down; without this, a held enter flickers A and B against each other tens
         of times a second and lands wherever the release falls.

         Alongside BR-05 above every key rather than beside each one, so a shortcut
         added later cannot forget either. */
      if (event.repeat || isTyping(event.target)) return

      /* `f` because YouTube's fullscreen key is the habit already in the hand,
         and Escape because it is the way out of everything else that fills a
         screen. Escape only leaves: a key that both entered and left would make
         the way out depend on where you already were. */
      if (event.code === 'KeyF') {
        setZen((held) => !held)
        return
      }

      if (event.code === 'Escape') {
        escapeRef.current()
        return
      }

      /* Moved here from US-01-10 at that story's approval gate: `s` had nothing
         to call until this panel existed, and a hint advertising a dead key is
         worse than a hint with two rows.

         It calls the same `saveLoop` the button does, rather than repeating the
         half-set check beside it, which is what BR-04 means by the guard being
         single — the key and the button cannot disagree about what half a loop
         is because there is only one place that decides. */
      /* Shift is the way to the other write, exactly as the smaller control
         beside the button is (#30) — so the key stays one key meaning whichever
         write the panel is offering, and the alternative is reachable without
         leaving the clip. Both go through the same guard. */
      if (event.code === 'KeyS') {
        if (event.shiftKey) saveAsNewRef.current()
        else saveLoopRef.current()

        return
      }

      /* #116. Space plays and pauses, as it does in every other video player.
         It also scrolls the page and presses whatever button was last touched,
         which would play the clip and stop it again in one press. */
      if (event.code === 'Space') {
        event.preventDefault()
        forgetScrub()
        playOrPauseRef.current()

        return
      }

      if (event.code !== 'Enter') return

      /* Enter presses whatever button was last touched — which, on this screen,
         the dancer has almost certainly just touched. Marking a section would
         otherwise restart the loop as well. */
      event.preventDefault()

      /* Read off the element for `nudge`'s reason: `time` is a copy, stale by
         however long it has been since the last frame, and a mark placed from it
         would land somewhere other than where the dancer saw. */
      /* #121: while the Loop Finder counts, it takes the press */
      if (finderEnterRef.current(surface.current?.currentTime ?? 0)) return

      const framed = enterSets({
        loop: playback.loop,
        handle: nextPoint,
        seconds: surface.current?.currentTime ?? 0,
        duration: playback.duration,
      })

      putLoop(framed.loop)
      setNextPoint(framed.next)
    }

    const onKeyUp = (event: KeyboardEvent) => {
      if (held.current?.key !== event.key) return

      letGo()

      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      if (!pausedByScrub.current) return

      resume.current = setTimeout(() => {
        forgetScrub()
        void surface.current?.play()
      }, KEY_TIMINGS.resumeAfter)
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', letGo)

    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', letGo)
    }
  }, [playback, nextPoint, youtube])

  /* Read off the element rather than off `time`, on the same reasoning
     `togglePlay` gives above: the element is where the playhead actually is, and
     a copy is stale by however long it has been since the last frame. Nudging
     from a stale reading would quietly land somewhere other than a second away.

     Clamped to the clip, so the two controls stop at its ends instead of seeking
     to a position that does not exist. */
  const nudge = (by: number) => () => {
    if (playback.kind !== 'ready' || !surface.current) return

    seekTo(clamp(surface.current.currentTime + by, 0, playback.duration))
  }

  /* Going to a loop the dancer already has, by either route into one: tapping an
     entry (UC-01 step 21) and ticking a run of them (#28). One function because
     the arrival is the same act — the two differ only in which loop they work
     out, and a second copy of this would be free to drift on the three things
     below that are easy to forget.

     BR-09's other half. The speed was saved *with* the loop rather than beside
     it, so arriving at one has to bring the tempo back or the section returns
     unlearnable at the rate it was learned at.

     The loop and `looping` move in a single updater, because the point is to be
     ready to run the section — restored boundaries with the loop still released
     would be half an answer, and two `setPlayback` calls could be torn apart by
     a render between them.

     Space is re-armed for A, because what arrives is a whole loop: left pointing
     at B, the next press would move the boundary of a section the dancer had just
     asked for. Nothing here plays — step 21 says restore and seek, and starting
     the clip would be a second thing nobody asked for. */
  const takeUp = ({
    loop,
    speed: rate,
  }: {
    readonly loop: Loop
    readonly speed: number
  }) => {
    setPlayback((held) =>
      held.kind === 'ready' ? { ...held, loop, looping: true } : held,
    )
    setSpeed(rate)
    setNextPoint('a')
    seekTo(loop.a)
  }

  const recallLoop = (entry: SavedLoop) => {
    /* Tapping a loop is a whole answer to what is being practised now, so the
       ticks behind it come off (#28). Left on, they would be a second answer
       disagreeing with the first — boxes claiming a run that is no longer what
       the player is set to. */
    setChain([])
    /* And the loop becomes the one a save writes over (#30) — which is the whole
       point of opening it: the common thing to do next is correct it.

       The field is cleared with it rather than pre-filled with the name, so the
       panel offers that name as a placeholder instead. A value would have to be
       deleted before a new name could be typed over it, which is the argument
       the field already made for BR-10. It also means whatever was half-typed
       before the entry was tapped cannot silently rename it. */
    setEditingId(entry.id)
    setLoopName('')
    /* #127. The note field shows the note this loop already has */
    setLoopNote(null)
    takeUp({ loop: { a: entry.a, b: entry.b }, speed: entry.speed })
  }

  /* #102. A visitor's first look at the app: in the showcase a video opens on
     its first loop — the top row, the earliest to start — as if it had been
     tapped, and playing, so what the app is for shows rather than having to be
     found. Once per open, because whatever the visitor does next (a pause, a
     save that changes the list) is theirs. A browser that will not let a video
     start by itself still gets the loop opened, and one tap plays it.

     Called from the moment the video becomes ready — its metadata arriving, or
     YouTube saying so — rather than from an effect watching for it: that is
     the event this answers, and the loop it opens is set in the same batch as
     the length it is laid out against. */
  const openedOnFirstLoop = useRef(false)

  const openOnFirstLoop = () => {
    if (!showcase || openedOnFirstLoop.current) return

    const [first] = inStartOrder(saved)

    if (first === undefined) return

    openedOnFirstLoop.current = true
    recallLoop(first)
    surface.current?.play().catch(() => {
      /* left on the loop, paused, for a tap to start */
    })
  }

  /* #28. Ticking a loop plays what is ticked: the run from the earliest start to
     the furthest end, at the tempo of the section it opens with. One box or four,
     it is the same act — which is why unticking down to a single loop lands on
     that loop rather than on anything special.

     Unticking the last one plays nothing. The dancer is standing in a section,
     and taking the marks off the list is not a request to go anywhere — `chain`
     empties and the loop stays exactly where it was. */
  const chainLoop = (id: string) => {
    const ticked = chain.includes(id)
      ? chain.filter((held) => held !== id)
      : [...chain, id]

    setChain(ticked)

    /* And nothing is open any more (#30 meeting #28). A run is not a loop: four
       loops ticked have no single answer to "which entry does a save write
       over", and leaving the last-opened one pointed at would let the next Save
       quietly replace it with a span covering all four. Released, so a save adds
       the run rather than overwriting one of its parts. */
    setEditingId(null)

    const run = chainedSpan({ saved, chain: ticked })

    if (run) takeUp(run)
  }

  /* UC-01 step 22. By id rather than by index or by name: the dancer can save two
     loops under the same name, and a filter on either would take both.

     It goes to Drive the same way a save does, and it comes off the list the
     same way too — only once the write has landed. A removal that vanished
     from the panel and stayed in Drive would come back on the next reload,
     which is a worse lie than the entry staying put. */
  const removeLoop = (id: string) => {
    /* The tick goes with the row, and nothing else moves (#28). `chainedSpan`
       would drop a stale id on its own, but the run is not recomputed here on
       purpose: a dancer who reached for × asked to lose a loop, not to have the
       section they are standing in shrink under them. */
    setChain(chain.filter((held) => held !== id))
    void loops.remove(clip.id, id)
  }

  /* Only a ready clip has a loop to release, and the updater form rather than a
     read of `playback` because this is the one place the flag is written — the
     enforcement above reads it, and the two must not disagree. */
  const toggleLooping = () => {
    setPlayback((held) =>
      held.kind === 'ready' ? { ...held, looping: !held.looping } : held,
    )
  }

  /* Two ways to end up with no clip on screen, and US-01-14 adds the second: the
     browser could not decode it, or Drive would not give the bytes up. They put
     the same sentence on screen, so they are one word from here on. */
  const condemned = playback.kind === 'undecodable' || source.unreachable

  /* Derived rather than stored, because the close control lives on the video: a
     clip that fails while isolated takes the only way out with it, leaving the
     message on a black field with no header and — until US-01-10 — no shortcut
     either. Asking the question here rather than resetting the flag from a
     handler covers both routes into undecodable at once, the error and the
     metadata that arrives with no length.

     Drive's own failure is folded in through `condemned`, but only for the shape
     of it: a download cannot fail after the clip is already isolated, because
     zen is entered from a control on a video that is by then on screen. No guard
     against fetching-while-isolated either, for the same reason — it would be
     unreachable, and its test dead on arrival. */
  const isolated = zen && !condemned

  /* #86, #100. With **Try new UI** on, as it opens, a laptop or a desktop
     puts the controls and the loops in a column left of the clip, which gets
     the rest of the screen with the slider under it. Off, or on a narrower
     screen, the player is one column, as it was before #81. */
  const [tryNewUi, setTryNewUi] = useSessionSwitch(TRY_NEW_UI)
  const column = wide && tryNewUi

  /* One panel, put in one of two places: under the transport in the card, or
     under the controls in the column. A JSX value rather than two renders, so
     the two places cannot be wired differently. */
  const savedLoops = (
    <SavedLoopsPanel
      column={column}
      loop={playback.kind === 'ready' ? playback.loop : null}
      speed={speed}
      halfSet={halfSet}
      saved={saved}
      chain={chain}
      name={loopName}
      note={loopNote ?? editing?.note ?? ''}
      editing={editing}
      unwritten={unsaved}
      writing={loops.writing}
      notice={loops.notice}
      onNameChange={setLoopName}
      onNoteChange={setLoopNote}
      onSave={saveLoop}
      onSaveAsNew={saveAsNew}
      onRecall={recallLoop}
      onRemove={removeLoop}
      onChain={chainLoop}
      sending={{
        kind: youtube === undefined ? 'file' : 'link',
        phone: !wide,
        state: (id) => (sending?.id === id ? sending.state : 'idle'),
      }}
      onSend={sendSaved}
    />
  )

  /* #86. The controls as pieces, because the new layout puts all but the
     slider in the column beside the clip. None of them is the clip, so moving
     them costs nothing (BR-08 is about the clip). */
  const seekAndSpeed = (
    <>
      {/* Both halves are here now, so `justify-between` does what the
          mockup shows: the seek pair hard left, the stepper hard right.
          US-01-09 held this at `justify-end` while the stepper was the
          only child, and said US-01-08 would take it back — this is it. */}
      <div
        role="toolbar"
        aria-label="Seek and speed"
        className={`flex flex-wrap items-center justify-between gap-2 ${
          column ? '' : 'mt-4 lg:mt-6'
        }`}
      >
        {playback.kind === 'ready' && (
          <div className="flex gap-1.5">
            <SeekButton
              label={`Back ${NUDGE} second`}
              onClick={nudge(-NUDGE)}
            >
              <BackGlyph />
            </SeekButton>
            <SeekButton
              label={`Forward ${NUDGE} second`}
              onClick={nudge(NUDGE)}
            >
              <ForwardGlyph />
            </SeekButton>
          </div>
        )}
        {/* Gated exactly as the transport is. A rate control on a clip
            that will not decode has nothing to apply itself to, and would
            be the dead control US-01-07 already refused to draw. */}
        {playback.kind === 'ready' && (
          <SpeedStepper speed={speed} onChange={setSpeed} />
        )}
      </div>
      {/* #20. YouTube will not go below 0.25, and a stepper showing 0.1
          while the video plays at 0.25 would be a control that lies. */}
      {youtubeRate !== null && Math.abs(youtubeRate - speed) > 0.001 && (
        <p
          role="status"
          aria-label="YouTube speed"
          className="mt-1.5 text-right text-xs text-accent"
        >
          YouTube plays this at {Math.round(youtubeRate * 100) / 100}x
        </p>
      )}
    </>
  )

  /* The slider appears once there is a length to lay it out against, for the
     same reason the transport does: before metadata there is no region to
     frame, and a track spanning an unknown clip would be inviting the dancer to
     drag against nothing.

     In the new layout it is put away while no loop is being picked (#94):
     hidden in place rather than unmounted, for the header's reason. */
  /* #121: the slider is out while the Loop Finder is, whatever the box says */
  const sliderShown = sliderOut || finder !== null

  const finderPanel = finder !== null && (
    <LoopFinderPanel
      column={column}
      stage={
        finder.count === null
          ? {
              kind: 'counting',
              over,
              reading: countReading(),
              canConfirm: counted !== null,
              onOver: changeOver,
              onConfirm: confirmCount,
            }
          : {
              kind: 'cutting',
              reading: `${finder.count.length.toFixed(2)}s · ${bpmOf(finder.count.length)} BPM`,
              wiggle,
              reached: countsReached(wiggle),
              onWiggle: changeWiggle,
              onFindAgain: findAgain,
              loops: groups.length,
              writing: loops.writing,
              notice: loops.notice,
              onSave: saveGroups,
            }
      }
    />
  )

  const loopRange = (
    <div role="group" aria-label="Loop range" hidden={column && !sliderShown}>
      {playback.kind === 'ready' && finder?.count ? (
        <BarLane
          duration={playback.duration}
          time={time}
          bars={bars}
          groups={groups}
          joins={finder.joins}
          trying={finder.trying}
          onTry={tryGroup}
          onJoin={toggleJoin}
          onSeek={seekTo}
        />
      ) : playback.kind === 'ready' && (
        <LoopSlider
          duration={playback.duration}
          loop={playback.loop}
          time={time}
          onSeek={seekTo}
          onLoopChange={changeLoop}
          onHold={hushWhileHeld}
          tone={finder ? 'finder' : 'accent'}
          marks={marks}
        />
      )}
    </div>
  )

  const hint = (
    <ShortcutHint
      next={playback.kind === 'ready' ? nextPoint : null}
      halfSet={halfSet}
      editing={editing !== null}
    />
  )

  /* #105. Held for the count, the clip is not playing, though YouTube may
     still say it is buffering the seek to A. */
  const playingOn = playing && count === null

  /* The transport appears once there is something to control. Before metadata
     there is no region to loop and no length to return to, and a clip that will
     not decode has nothing to play — three dead controls would say the
     opposite. */
  const transport = (
    <div
      role="toolbar"
      aria-label="Transport"
      className="flex items-start justify-center gap-6"
    >
      {playback.kind === 'ready' && (
        <>
          {/* Only the playhead moves. Nothing here touches `looping` or
              calls play/pause, because restarting the section is what
              the dancer does *while* it is running — stopping the music
              or dropping the loop would be a second thing they did not
              ask for. */}
          <TransportButton
            label="START"
            onClick={() => seekTo(playback.loop.a)}
          >
            <StartGlyph />
          </TransportButton>
          <TransportButton
            label={playback.looping ? 'LOOPING' : 'START LOOP'}
            pressed={playback.looping}
            onClick={toggleLooping}
          >
            <LoopGlyph />
          </TransportButton>
          <TransportButton
            label={playingOn ? 'PAUSE' : 'PLAY'}
            onClick={playOrPause}
          >
            {playingOn ? <PauseGlyph /> : <PlayGlyph />}
          </TransportButton>
        </>
      )}
    </div>
  )

  return (
    <div
      className={
        column ? 'flex h-dvh flex-col bg-shell text-ink' : 'min-h-screen bg-shell text-ink'
      }
    >
      {/* Hidden by the attribute rather than a class, and stripped of `flex`
          while it is: a display utility outranks the `[hidden]` rule, so a
          header that kept its classes would stay on screen. It also makes the
          hiding legible to anything reading the accessibility tree — which is
          what "every control is hidden" is a claim about. */}
      <header
        hidden={isolated}
        className={
          isolated
            ? undefined
            : `flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-3 ${
                column ? 'mx-auto w-full max-w-[100rem]' : ''
              }`
        }
      >
        <BackToClips />
        {/* No rename before the bytes are stored: there is no Drive file yet
            for the name to be kept on. */}
        <ClipName
          clip={clip}
          onRename={clip.driveId === undefined ? undefined : onRename}
        />
        {/* #86, #100: on to begin with, and offered only where it changes
            anything. */}
        {wide && (
          <div className="ml-auto flex shrink-0 items-center gap-3">
            {/* #94, #96, on trial: the slider out or away, by hand, until the
                keyboard's part in it is worked out. */}
            {column && (
              <label className="flex items-center gap-1.5 text-xs font-semibold text-ink/70">
                <input
                  type="checkbox"
                  checked={sliderOut}
                  onChange={(event) => setSliderOut(event.target.checked)}
                  className="h-4 w-4 accent-accent"
                />
                Slider
              </label>
            )}
            <SwitchPill on={countdownOn} onToggle={setCountdownOn}>
              Countdown
            </SwitchPill>
            {/* #121: a mode, in its own colour while it is on */}
            <SwitchPill
              on={finder !== null}
              onToggle={(on) => (on ? openFinder() : closeFinder())}
              tone="finder"
              disabled={playback.kind !== 'ready'}
            >
              Loop Finder
            </SwitchPill>
            <SwitchPill on={tryNewUi} onToggle={setTryNewUi}>
              Try new UI
            </SwitchPill>
          </div>
        )}
      </header>

      {/* The card shrinks to whatever the clip actually is: a portrait clip gets
          a narrow card, a landscape one a wide card. Nothing here assumes 9:16
          (BR-16), and the controls below inherit that width by sitting in it.

          In the new layout (#86) it fills its column instead, which gives the
          clip and the loop slider under it the whole width. */}
      <main
        className={
          isolated
            ? undefined
            : column
              ? 'mx-auto grid min-h-0 w-full max-w-[100rem] flex-1 grid-cols-[27rem_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] gap-4 px-4 pb-4'
              : 'px-4 pb-4'
        }
      >
        {/* First, so the page reads in the order it is laid out: the controls
            and the loops, then the clip. In the slot before the card's rather
            than in the card's own, so the card keeps its place whichever way it
            goes — and with it the clip, which would otherwise reload (BR-08).
            Hidden with the other controls, and stripped of `flex` for the
            header's reason. */}
        {column && (
          <div
            hidden={isolated}
            className={isolated ? undefined : 'flex min-h-0 flex-col gap-4'}
          >
            <div className="rounded-2xl bg-panel p-4">
              {seekAndSpeed}
              <div className="mt-4">{hint}</div>
              {transport}
            </div>
            {/* #121: Saved loops steps aside while the Loop Finder is open */}
            {finderPanel}
            {finder === null && savedLoops}
          </div>
        )}
        {/* The card becomes the black field the clip sits alone in. Same
            element restyled, not a second one rendered — BR-08 again, and the
            reason zen mode is one flag rather than a branch.

            In a column it is a size container, so the YouTube frame can take
            the column's width rather than the window's, and it scrolls on its
            own on a screen too short for the controls rather than the page.
            With the slider put away (#94) the clip's height cap drops to what
            the header and the padding take, so the clip has the slider's room. */}
        <div
          className={
            isolated
              ? 'fixed inset-0 z-50 flex items-center justify-center bg-black'
              : column
                ? `@container min-h-0 overflow-y-auto rounded-2xl bg-panel p-6 ${
                    sliderShown ? '' : '[--player-controls:var(--player-chrome)]'
                  }`
                : 'mx-auto w-fit max-w-full rounded-2xl bg-panel p-4 lg:p-6'
          }
        >
          {/* Only the clip goes; the header above and the regions below stay put,
              so the way back is where it already was. The mockup says nothing here
              at all — a deliberate departure, settled at this story's approval
              gate (UC-01 exception 6a). */}
          {source.fetching ? (
            /* A first open of a Drive-held clip is ~7 s of nothing at 9 MB, and
               this story re-downloads on every open until US-01-16 caches them.
               Saying so is the same argument exception 6a made about silence:
               a blank black rectangle is indistinguishable from a broken one. */
            <div
              role="status"
              className="mx-auto max-w-sm rounded-lg bg-black px-6 py-16 text-center text-sm text-ink/60"
            >
              <p>Fetching this clip from Drive…</p>
              <Downloaded fraction={source.progress} />
            </div>
          ) : condemned ? (
            <p
              role="alert"
              className="mx-auto max-w-sm rounded-lg bg-black px-6 py-16 text-center text-sm text-ink/60"
            >
              This clip couldn&rsquo;t be played.
            </p>
          ) : (
            /* w-fit so the wrapper hugs the clip — otherwise it spans the card
               and the control lands out in the padding beside the video. */
            <div
              className={`relative w-fit ${isolated ? 'flex max-h-dvh items-center' : 'mx-auto'}`}
            >
              {youtube === undefined ? (
                <>
                {/* Never upscaled or stretched: the clip renders at its own size
                    and only shrinks to fit. Which limit binds depends on the clip
                    — height for a portrait one, width for a landscape one — and a
                    video's default object-fit of contain keeps it in proportion. */}
                <video
                  ref={attachVideo}
                  src={source.src}
                  className={
                    isolated
                      ? 'max-h-dvh max-w-full object-contain'
                      : column
                        ? 'mx-auto block max-h-[calc(100dvh-var(--player-controls))] max-w-full rounded-lg bg-black'
                        : 'mx-auto block max-h-[50vh] max-w-full rounded-lg bg-black lg:max-h-[80vh]'
                  }
                  playsInline
                  /* The default fetches metadata and stops, so scrubbing past
                     whatever happened to arrive turns every seek into a network
                     fetch *and* a decode — most of what read as the clip freezing
                     under the thumb. The mockup gate found Chrome holding 4.9s of a
                     26.7s clip, on localhost.

                     Clips are ~6MB and the app is cache-first regardless, so there
                     is no version of this where fetching the rest later wins. */
                  preload="auto"
                  onLoadedMetadata={(event) => {
                    const opened = decoded(event.currentTarget.duration)

                    setPlayback(opened)
                    if (opened.kind === 'ready') openOnFirstLoop()
                  }}
                  onError={() => setPlayback(undecodable)}
                  onSeeked={seekLanded}
                  onClick={(event) => togglePlay(event.currentTarget)}
                  onPlay={() => {
                    setPlaying(true)
                    /* #105: playing ends any count, whoever started it */
                    setCount(null)
                    forgetScrub()
                  }}
                  onPause={() => setPlaying(false)}
                  onEnded={ended}
                />
                </>
              ) : (
                <>
                  <YouTubeFrame
                    videoId={youtube}
                    mount={mountYouTube}
                    isolated={isolated}
                    column={column}
                    portrait={shape === 'portrait'}
                    knownLength={clip.seconds}
                    onReady={(ready, length) => {
                      surface.current = ready
                      ready.playbackRate = speed

                      const opened = decoded(length)

                      setPlayback(opened)
                      if (opened.kind === 'ready') openOnFirstLoop()
                    }}
                    onState={(state) => {
                      setPlaying(state === PLAYING || state === BUFFERING)
                      if (state === PLAYING) {
                        setStarted(true)
                        setCount(null)
                        forgetScrub()
                      }
                      if (state === ENDED) ended()
                    }}
                    onRate={setYoutubeRate}
                    onError={() => setPlayback(undecodable)}
                    onSeeked={seekLanded}
                  />
                  {/* Under the bar and the isolate button, which come after it,
                      so those stay reachable over the video. */}
                  {started && (
                    <div
                      data-tap-layer
                      aria-hidden="true"
                      onClick={playOrPause}
                      className="absolute inset-0"
                    />
                  )}
                </>
              )}

              {/* Gated on a ready clip like the slider and the transport: before
                  metadata there is no length to lay a bar out against, and a bar
                  spanning an unknown clip would invite a drag against nothing.
                  Inside this wrapper rather than in the strip below, which is
                  what carries it through zen. */}
              {playback.kind === 'ready' && (
                <VideoProgress
                  time={time}
                  duration={playback.duration}
                  loop={playback.loop}
                  looping={playback.looping}
                  onScrub={seekTo}
                  onHold={hushWhileHeld}
                  rounded={isolated ? undefined : 'rounded-b-lg'}
                />
              )}

              {/* #127. The open loop's note, in the new layout only for now —
                  desktop first, like the other experiments — and not in zen,
                  where the clip is meant to be alone. */}
              {column && !isolated && editing?.note !== undefined && (
                <LoopNote name={editing.name} note={editing.note} />
              )}

              {/* #116. What the last arrow key did, a moment over the clip,
                  and so in zen mode too. */}
              {readout !== null && (
                <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center">
                  <span
                    role="status"
                    aria-label="Readout"
                    className="rounded-full bg-black/60 px-3 py-1 text-sm font-semibold tabular-nums text-white"
                  >
                    {readout.of === 'speed' ? `${speed}x` : formatTenths(time)}
                  </span>
                </div>
              )}

              {/* #105. Over the clip, where the dancer is looking, and so in
                  zen mode too. A `timer` because that is what it is: a number
                  that runs down on its own. */}
              {count !== null && (
                <div
                  role="timer"
                  aria-label="Countdown"
                  className="pointer-events-none absolute inset-0 flex items-center justify-center"
                >
                  <span className="flex h-28 w-28 items-center justify-center rounded-full bg-black/55 text-6xl font-semibold tabular-nums text-white">
                    {count}
                  </span>
                </div>
              )}

              {/* On the video itself, so a dancer who does not know the
                  shortcut is not trapped once the controls are gone. It is one
                  control changing identity rather than two swapping places —
                  the way out is where the way in was. */}
              <button
                type="button"
                aria-label={
                  isolated ? 'Leave the isolated view' : 'Isolate the video'
                }
                onClick={() => setZen(!isolated)}
                className="absolute right-2 top-2 rounded-lg bg-shell/60 p-2 text-ink/60 backdrop-blur transition hover:text-ink active:scale-95"
              >
                {isolated ? <CloseIcon /> : <ExpandIcon />}
              </button>
            </div>
          )}

          {/* Empty until the stories that fill them land. Each is named so it
              can be found at all — an unnamed empty div is invisible to a test
              that asks what the screen offers, which is the only question worth
              asking of a skeleton. One wrapper takes all five out at once,
              hidden rather than unmounted for the header's reason — only the
              slider, when the new layout (#86) has the rest in its column,
              which hides itself. */}
          <div hidden={isolated} className={column && !isolated ? 'mt-2' : undefined}>
            {!column && seekAndSpeed}
            {loopRange}
            {!column && hint}
            {!column && transport}
            {!column && finderPanel}
            {!column && finder === null && savedLoops}
          </div>
        </div>
      </main>

      {/* #115. Every key, in the corner, closed until clicked. Desktop first,
          like the other experiments, and gone with the controls in zen. */}
      {wide && !isolated && <KeyMap />}
    </div>
  )
}
