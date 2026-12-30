import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ReactNode } from 'react'

import type { Clip } from '../clips/clip'
import type { VideoShape } from '../clips/youtube'
import type { DriveApi } from '../drive/driveApi'
import { aDriveApi } from '../drive/driveApi.factory'
import { DriveSessionProvider } from '../drive/DriveSessionProvider'
import type { TokenSource } from '../drive/gisTokenSource'
import type { TokenStore } from '../drive/tokenStore'
import { getClip } from '../clips/clip.factory'
import { holdsNothing } from '../clips/clipCache.factory'
import type { SavedLoop } from '../loops/loop'
import { getLoop } from '../loops/loop.factory'
import { A_REFUSAL, useFakeLoops } from '../loops/loopsHandle.factory'
import { NO_LOOPS } from '../loops/loopsFile'
import { inDocumentOrder } from '../test/documentOrder'
import { laidOut } from '../test/layout'
import { holdSeeks, playable, runsOut, seeksSeen } from '../test/media'
import { aWindow } from '../test/screenWidth'
import { SEEK_BACKSTOP } from './seekGate'
import { PlayerScreen } from './PlayerScreen'
import type { SendLoop } from './loopShare'
import type { MountYouTube } from './youtubeMount'
import { aYouTube, aYouTubePlayer } from './youtubePlayer.factory'
import { BUFFERING, ENDED, PLAYING } from './youtubeSurface'

/* The player reaches Drive now, for a clip this device has never held
   (US-01-14). Nothing in this file is about that — every clip here is local —
   so these stand the session and the api up and are never called. */
const anUnconfiguredDrive: TokenSource = async () => ({
  ok: false,
  because: 'drive-not-configured',
})

const anEmptyTokenStore: TokenStore = {
  read: () => null,
  write: () => {},
  clear: () => {},
}

const noDrive: DriveApi = aDriveApi({
  download: () => {
    throw new Error('nothing here is fetched from Drive')
  },
  toUrl: () => {
    throw new Error('nothing here mints a url')
  },
})

const inASession = (children: ReactNode) => (
  <DriveSessionProvider
    tokenSource={anUnconfiguredDrive}
    tokenStore={anEmptyTokenStore}
  >
    {children}
  </DriveSessionProvider>
)

/* The one case in this file that does reach Drive: a clip whose bytes are still
   coming down the wire, reporting as they go. It needs a session already
   *holding* a live token, not merely one that could get one — `requireToken`
   renews only a token that has expired, so a signed-out session refuses
   outright and the player says the clip could not be played instead. */
const aHeldToken = (): TokenStore => ({
  read: () => ({ value: 'ya29.kept', expiresAt: Date.now() + 3599 * 1000 }),
  write: () => {},
  clear: () => {},
})

/* The loops live above both screens now (US-01-15), so the player is handed a
   store rather than keeping one. `useFakeLoops` is that store with the Drive
   taken out — stateful on purpose, because what these cases are about is the
   round trip: save a loop and it is in the list, remove it and the number it
   freed is offered again. */
type LoopOptions = Parameters<typeof useFakeLoops>[0]

const Player = ({
  clip,
  clips = [clip],
  driveApi = noDrive,
  stillLoading = false,
  onRename,
  demo = false,
  mountYouTube,
  shapeYouTube = aLandscapeVideo,
  sendLoop = aSender(),
  ...loops
}: {
  readonly clip: Clip
  readonly clips?: readonly Clip[]
  readonly driveApi?: DriveApi
  readonly stillLoading?: boolean
  readonly onRename?: (clip: Clip, name: string) => Promise<boolean>
  readonly demo?: boolean
  readonly mountYouTube?: MountYouTube
  readonly shapeYouTube?: ((videoId: string) => Promise<VideoShape>) | undefined
  readonly sendLoop?: SendLoop
} & LoopOptions) => {
  const store = useFakeLoops(loops)

  return (
    <PlayerScreen
      onOpened={noOpenIsRecorded}
      clips={clips}
      driveApi={driveApi}
      clipCache={holdsNothing}
      stillLoading={stillLoading}
      loops={store}
      onRename={onRename}
      demo={demo}
      mountYouTube={mountYouTube}
      shapeYouTube={shapeYouTube}
      sendLoop={sendLoop}
    />
  )
}

/* #123. The browser's half of sending a loop, stood in for: a cut that
   resolves to a few bytes, and a hand-off and a link that only say they were
   asked. */
const aSender = (overrides: Partial<SendLoop> = {}) => ({
  cut: vi.fn(async () => new Blob(['a cut'], { type: 'video/mp4' })),
  hand: vi.fn(async (): Promise<'sent' | 'held'> => 'sent'),
  link: vi.fn(async () => {}),
  ...overrides,
})

/* #90. Which way a YouTube video faces is oEmbed's to say; nothing here asks
   the network, and a video is landscape unless a case says otherwise. */
const aLandscapeVideo = async (): Promise<VideoShape> => 'landscape'

/* #16 stamps the clip on open; nothing in this file is about that. */
const noOpenIsRecorded = () => {}

const renderPlayerFetching = (
  { loaded, total }: { readonly loaded: number; readonly total: number },
) => {
  const clip = getClip({ src: undefined, driveId: 'drive-1' })

  /* Built once rather than inline in the JSX, for the reason `main.tsx` gives
     about the token store: `useClipSource` keys its effect on the api's
     identity, so a fresh object each render would tear down and restart the
     download on every state change — including the one the progress report
     causes. */
  const fetching: DriveApi = {
    ...noDrive,
    download: (_token, _driveId, onProgress) => {
      onProgress?.(loaded, total)

      /* Never resolves: the assertion is about what is on screen *during* the
         seven seconds, which is the whole point. */
      return new Promise<never>(() => {})
    },
  }

  return render(
    <DriveSessionProvider
      tokenSource={anUnconfiguredDrive}
      tokenStore={aHeldToken()}
    >
      <MemoryRouter initialEntries={[`/clip/${clip.id}`]}>
        <Routes>
          <Route
            path="/clip/:clipId"
            element={<Player clip={clip} driveApi={fetching} />}
          />
        </Routes>
      </MemoryRouter>
    </DriveSessionProvider>,
  )
}

const renderPlayer = (
  clip: Clip,
  loops: LoopOptions & { readonly sendLoop?: SendLoop } = {},
) =>
  render(
    inASession(
      <MemoryRouter initialEntries={[`/clip/${clip.id}`]}>
        <Routes>
          <Route
            path="/clip/:clipId"
            element={<Player clip={clip} {...loops} />}
          />
        </Routes>
      </MemoryRouter>,
    ),
  )

/* The clip surface carries no accessible name — it is the subject of the screen,
   not a labelled control — so it is found as what it is: the video element. The
   same call ClipsScreen.test.tsx makes for the poster. Throws rather than
   returning null, so a screen that rendered no clip fails once here instead of
   making every caller narrow the type before it can assert anything. */
const clipSurface = (container: HTMLElement) => {
  const surface = container.querySelector('video')

  if (!surface) throw new Error('The player rendered no clip surface')

  return surface
}

/* A clip the library does not hold *yet*. Opening `/clip/:id` directly — a
   reload, a bookmark, a link sent to the phone — arrives before Drive has
   answered, and bouncing then would make a stored clip unopenable by its own
   URL for as long as the library takes to load. */
const renderPlayerLoading = () =>
  render(
    inASession(
      <MemoryRouter initialEntries={['/clip/not-here-yet']}>
        <Routes>
          <Route
            path="/clip/:clipId"
            element={
              <Player
                clip={getClip({ id: 'not-here-yet' })}
                clips={[]}
                stillLoading
              />
            }
          />
          <Route path="/" element={<h1>Clips</h1>} />
        </Routes>
      </MemoryRouter>,
    ),
  )

/* The same open, carried through to the moment the library answers. This is what
   every direct open looks like — a reload, a bookmark, the link sent to the
   phone — so the clip is never in hand on the first render. */
const renderPlayerAwaiting = (clip: Clip) => {
  const openedOn = (clips: readonly Clip[], stillLoading: boolean) =>
    inASession(
      <MemoryRouter initialEntries={[`/clip/${clip.id}`]}>
        <Routes>
          <Route
            path="/clip/:clipId"
            element={
              <Player clip={clip} clips={clips} stillLoading={stillLoading} />
            }
          />
          <Route path="/" element={<h1>Clips</h1>} />
        </Routes>
      </MemoryRouter>,
    )

  const rendered = render(openedOn([], true))

  rendered.rerender(openedOn([clip], false))

  return rendered
}

/* Most of the transport's behaviour only exists once the clip is ready — before
   metadata there is no region to loop and no length to return to — so these tests
   start where the dancer does, at a clip that decoded. */
const aReadyClip = ({
  seconds = 12,
  ...loops
}: { readonly seconds?: number } & LoopOptions = {}) => {
  const { container } = renderPlayer(
    getClip({ src: '/wave-practice.mp4' }),
    loops,
  )
  const clip = playable(clipSurface(container), { seconds })

  fireEvent.loadedMetadata(clip)

  return clip
}

/* The words on the controls, in the order they sit in. Read off the rendered text
   rather than an aria-label, because the criterion is about what the dancer
   reads. */
const transportLabels = () =>
  within(screen.getByRole('toolbar', { name: 'Transport' }))
    .getAllByRole('button')
    .map((control) => control.textContent?.trim())

/* Enough for a frame to be handed out. The enforcement runs on
   `requestAnimationFrame`, which vitest's fake timers stand in for along with
   everything else on the clock (BR-07). */
const A_FEW_FRAMES = 100

afterEach(() => {
  vi.useRealTimers()
})

/* The five regions US-01-05 reserved, named once. Both questions zen mode asks
   are asked of the same five, and a list per question is a list that can drift. */
const regions = [
  { role: 'toolbar', name: 'Seek and speed' },
  { role: 'group', name: 'Loop range' },
  { role: 'note', name: 'Keyboard shortcuts' },
  { role: 'toolbar', name: 'Transport' },
  { role: 'region', name: 'Saved loops' },
] as const

/* Asked for the way a dancer meets them: as things the screen is offering. A
   region that is present but hidden is not being offered, and role queries
   answer that question rather than the DOM question — which is the one zen mode
   is actually about. */
const controlsOnOffer = () =>
  regions
    .map(({ role, name }) => screen.queryByRole(role, { name }))
    .filter((region) => region !== null)

/* The same five, asked for as DOM rather than as offers. BR-08 lives in the gap
   between the two answers: still there, and not on offer. */
const controlsInPlace = (container: HTMLElement) =>
  container.querySelectorAll(
    regions.map(({ name }) => `[aria-label="${name}"]`).join(', '),
  )

/* The spike measured 7.08 s for a 9.33 MB clip, and until this story nothing on
   screen said how much of it was left. The notice itself has been here since
   US-01-14 and had no test at all — it gets one now, as the thing the fraction
   hangs off. */
describe('a clip still coming down from Drive', () => {
  it('says it is fetching rather than sitting blank', async () => {
    renderPlayerFetching({ loaded: 0, total: 10 })

    expect(await screen.findByRole('status')).toHaveTextContent(
      /fetching this clip from drive/i,
    )
  })

  it('shows how far along the download is', async () => {
    renderPlayerFetching({ loaded: 4, total: 10 })

    expect(await screen.findByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      '40',
    )
  })

  /* No length from Drive means no fraction to draw — and a bar stuck at zero
     would read as a download that had stalled, which is worse than no bar. */
  it('offers no bar when Drive would not say how big the clip is', async () => {
    renderPlayerFetching({ loaded: 4, total: 0 })

    await screen.findByRole('status')

    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
  })
})

describe('a player whose clip arrives after it opened', () => {
  /* Whether the clip can be played is decided from the clip, so it cannot be
     decided before there is one. Deciding it on the first render — when a direct
     open has nothing yet — condemns every clip that arrives afterwards. */
  it('plays the clip, rather than condemning one it had not seen yet', () => {
    const { container } = renderPlayerAwaiting(
      getClip({ src: '/wave-practice.mp4' }),
    )

    expect(clipSurface(container)).toHaveAttribute('src', '/wave-practice.mp4')
  })

  it('does not claim a clip it can play could not be played', () => {
    renderPlayerAwaiting(getClip({ src: '/wave-practice.mp4' }))

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('a player opened before the library has arrived', () => {
  it('waits, rather than bouncing to a grid that is also still loading', () => {
    renderPlayerLoading()

    expect(
      screen.queryByRole('heading', { name: 'Clips' }),
    ).not.toBeInTheDocument()
  })

  it('says it is still opening the clip', () => {
    renderPlayerLoading()

    expect(screen.getByRole('status')).toBeInTheDocument()
  })

  it('offers the way back out while it waits', () => {
    renderPlayerLoading()

    expect(
      screen.getByRole('link', { name: 'Back to clips' }),
    ).toBeInTheDocument()
  })
})

describe('the player', () => {
  it('names the clip it was opened on', () => {
    renderPlayer(getClip({ name: 'Wave practice' }))

    expect(screen.getByText('Wave practice')).toBeInTheDocument()
  })

  /* The control carries an aria-label of its own, so finding it by accessible
     name says nothing about what is on screen. The criterion is about the word
     a dancer reads, which only the rendered text can answer. */
  it('spells the way back out in a word, not only to a screen reader', () => {
    renderPlayer(getClip())

    expect(
      screen.getByRole('link', { name: 'Back to clips' }),
    ).toHaveTextContent('Clips')
  })

  it('puts the clip on screen as a video playing from its own source', () => {
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))

    expect(clipSurface(container)).toHaveAttribute('src', '/wave-practice.mp4')
  })

  /* The default fetches metadata and stops, so scrubbing past whatever happened
     to arrive turns every seek into a network fetch *and* a decode — which is
     most of what read as the clip freezing under the thumb. Chrome had 4.9s of a
     26.7s clip in hand when the mockup gate measured it, on localhost.

     Clips are ~6MB and the app is cache-first anyway, so there is no version of
     this where fetching the rest later is the better trade. */
  it('fetches the whole clip rather than only its metadata', () => {
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))

    expect(clipSurface(container)).toHaveAttribute('preload', 'auto')
  })

  it('reserves the controls their places, in the order they will be used', () => {
    const { container } = renderPlayer(getClip({ src: '/shuffle-drill.mp4' }))

    const order = inDocumentOrder({
      clip: clipSurface(container),
      seekAndSpeed: screen.getByRole('toolbar', { name: 'Seek and speed' }),
      loop: screen.getByRole('group', { name: 'Loop range' }),
      hint: screen.getByRole('note', { name: 'Keyboard shortcuts' }),
      transport: screen.getByRole('toolbar', { name: 'Transport' }),
      saved: screen.getByRole('region', { name: 'Saved loops' }),
    })

    expect(order).toEqual([
      'clip',
      'seekAndSpeed',
      'loop',
      'hint',
      'transport',
      'saved',
    ])
  })

  it('keeps the clip on screen once its metadata arrives', () => {
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))
    const clip = playable(clipSurface(container), { seconds: 12 })

    fireEvent.loadedMetadata(clip)

    expect(clipSurface(container)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  /* The mockup fails silently here — duration stays 00:00, the handles sit on top
     of each other and Save offers 00:00 – 00:00 — which UC-01 recorded as
     exception 6a because it was reached by accident, not chosen. A deliberate
     departure, settled at this story's approval gate. */
  it('says so when the browser cannot play the clip', () => {
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))

    fireEvent.error(clipSurface(container))

    expect(screen.getByRole('alert')).toHaveTextContent(
      'This clip couldn’t be played',
    )
    expect(container.querySelector('video')).toBeNull()
  })

  /* A clip carrying no source reaches neither route: nothing loads, so no error
     fires and no metadata arrives, and left alone it is the silent failure
     US-01-06 exists to remove. It used to be reachable through `sampleClips`,
     which kept two such clips on purpose; the library is Drive's now
     (US-01-14), so a clip with neither a local file nor a Drive id is a clip
     whose upload never finished. */
  it('says so when the clip has no source to play at all', () => {
    renderPlayer(getClip({ src: undefined }))

    expect(screen.getByRole('alert')).toHaveTextContent(
      'This clip couldn’t be played',
    )
  })

  /* The failure UC-01 actually watched: Chrome declined to decode in a
     non-foreground tab, so metadata arrived carrying no length at all. It reads
     as success right up until something asks how long the clip is. */
  it('says so when the metadata arrives without a length to loop over', () => {
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))

    fireEvent.loadedMetadata(clipSurface(container))

    expect(screen.getByRole('alert')).toHaveTextContent(
      'This clip couldn’t be played',
    )
  })

  it('plays the clip when the dancer taps it', async () => {
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))
    const clip = playable(clipSurface(container), { seconds: 12 })

    await userEvent.click(clip)

    expect(clip.paused).toBe(false)
  })

  it('pauses the clip when the dancer taps it again', async () => {
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))
    const clip = playable(clipSurface(container), { seconds: 12 })

    await userEvent.click(clip)
    await userEvent.click(clip)

    expect(clip.paused).toBe(true)
  })

  /* Playback stops for reasons the app never hears about — the clip ends, the
     phone takes a call, another tab claims the audio. A player keeping its own
     idea of whether it is playing would answer the next tap with pause() on an
     already-paused clip, and the dancer would have to tap twice. */
  it('plays a clip that stopped on its own, rather than pausing it again', async () => {
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))
    const clip = playable(clipSurface(container), { seconds: 12 })

    await userEvent.click(clip)
    fireEvent.pause(clip)
    await userEvent.click(clip)

    expect(clip.paused).toBe(false)
  })

  /* Zen mode. The clip alone on black, because once the section is framed there
     is nothing left to look at but the movement (UC-01 step 16). */
  it('takes everything but the clip off the screen when the video is isolated', async () => {
    renderPlayer(getClip({ src: '/wave-practice.mp4' }))

    await userEvent.click(
      screen.getByRole('button', { name: 'Isolate the video' }),
    )

    expect(screen.queryByRole('link', { name: 'Back to clips' })).toBeNull()
    expect(controlsOnOffer()).toHaveLength(0)
  })

  /* BR-08: zen mode restyles the player, it never rebuilds it. Moving the clip
     in the page would remount it — the clip reloads and the position being
     watched is gone — so the controls are hidden where they stand rather than
     torn down, and the clip is the same element on both sides of the toggle. */
  it('hides the controls where they stand rather than tearing them down', async () => {
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))
    const clip = clipSurface(container)

    await userEvent.click(
      screen.getByRole('button', { name: 'Isolate the video' }),
    )

    expect(controlsInPlace(container)).toHaveLength(5)
    expect(clipSurface(container)).toBe(clip)
  })

  /* The consequence the dancer actually feels, and the reason BR-08 is a rule
     rather than a preference: the clip is still running, from where it was. */
  it('keeps the clip playing when the video is isolated', async () => {
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))
    await userEvent.click(playable(clipSurface(container), { seconds: 12 }))

    await userEvent.click(
      screen.getByRole('button', { name: 'Isolate the video' }),
    )

    expect(clipSurface(container).paused).toBe(false)
  })

  /* One control changing identity, not two: the same button a dancer used to
     get here is the way back out, which is what keeps them from being trapped
     with the header gone and no shortcut in hand. */
  it('gives the controls back when the video is released', async () => {
    renderPlayer(getClip({ src: '/wave-practice.mp4' }))
    await userEvent.click(
      screen.getByRole('button', { name: 'Isolate the video' }),
    )

    await userEvent.click(
      screen.getByRole('button', { name: 'Leave the isolated view' }),
    )

    expect(
      screen.getByRole('link', { name: 'Back to clips' }),
    ).toBeInTheDocument()
    expect(controlsOnOffer()).toHaveLength(5)
  })

  /* The close control lives on the video, so a clip that fails while isolated
     takes the way out with it: the message renders on the black field with no
     header and — until US-01-10 — no shortcut either. Zen mode has nothing left
     to isolate at that point, so it lets go. */
  it('lets the dancer out when the clip fails while the video is isolated', async () => {
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))
    await userEvent.click(
      screen.getByRole('button', { name: 'Isolate the video' }),
    )

    fireEvent.error(clipSurface(container))

    expect(
      screen.getByRole('link', { name: 'Back to clips' }),
    ).toBeInTheDocument()
  })

  it('leaves the way back where it was when the clip will not play', () => {
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))

    fireEvent.error(clipSurface(container))

    expect(
      screen.getByRole('link', { name: 'Back to clips' }),
    ).toBeInTheDocument()
  })
})

/* #86, #100. From 1024px wide the player opens on the new layout: the
   controls and the loops in a column left of the clip, which gets the rest of
   the screen with the slider under it. Try new UI turns it off for the rest of
   the session, back to one column as it was before #81. jsdom lays nothing
   out, so where the columns sit is the smoke test's to see; what is asked here
   is the order they are read in, and what switching does to the clip. */
describe('the new layout', () => {
  const tryNewUi = () => screen.getByRole('button', { name: 'Try new UI' })

  const loopRangeIn = (container: HTMLElement) => {
    const range = container.querySelector('[aria-label="Loop range"]')

    if (!range) throw new Error('The player drew no loop range')

    return range
  }

  const runningOrder = (container: HTMLElement) =>
    inDocumentOrder({
      clip: clipSurface(container),
      seekAndSpeed: screen.getByRole('toolbar', { name: 'Seek and speed' }),
      /* Found as DOM even while it is put away (#94), since this is about where
         it sits and a hidden element has no accessible name to find it by. */
      loop: loopRangeIn(container),
      hint: screen.getByRole('note', { name: 'Keyboard shortcuts' }),
      transport: screen.getByRole('toolbar', { name: 'Transport' }),
      saved: screen.getByRole('region', { name: 'Saved loops' }),
    })

  const ONE_COLUMN = ['clip', 'seekAndSpeed', 'loop', 'hint', 'transport', 'saved']
  const NEW_LAYOUT = ['seekAndSpeed', 'hint', 'transport', 'saved', 'clip', 'loop']

  it('is what a screen 1024px wide or wider opens on', () => {
    aWindow({ wide: true })
    const { container } = renderPlayer(getClip({ src: '/shuffle-drill.mp4' }))

    expect(tryNewUi()).toHaveAttribute('aria-pressed', 'true')
    expect(runningOrder(container)).toEqual(NEW_LAYOUT)
  })

  it('is not offered on a narrower screen, where it would change nothing', () => {
    const { container } = renderPlayer(getClip({ src: '/shuffle-drill.mp4' }))

    expect(
      screen.queryByRole('button', { name: 'Try new UI' }),
    ).not.toBeInTheDocument()
    expect(runningOrder(container)).toEqual(ONE_COLUMN)
  })

  it('goes back to one column when Try new UI is turned off, and back again', async () => {
    aWindow({ wide: true })
    const { container } = renderPlayer(getClip({ src: '/shuffle-drill.mp4' }))

    await userEvent.click(tryNewUi())

    expect(tryNewUi()).toHaveAttribute('aria-pressed', 'false')
    expect(runningOrder(container)).toEqual(ONE_COLUMN)

    await userEvent.click(tryNewUi())

    expect(tryNewUi()).toHaveAttribute('aria-pressed', 'true')
    expect(runningOrder(container)).toEqual(NEW_LAYOUT)
  })

  /* Turned off for a practice session, not once per clip. */
  it('stays off from one clip to the next for the rest of the session', async () => {
    aWindow({ wide: true })
    const first = renderPlayer(getClip({ src: '/shuffle-drill.mp4' }))
    await userEvent.click(tryNewUi())
    first.unmount()

    renderPlayer(getClip({ src: '/wave-practice.mp4' }))

    expect(tryNewUi()).toHaveAttribute('aria-pressed', 'false')
  })

  it('still takes everything but the clip off the screen when the video is isolated', async () => {
    aWindow({ wide: true })
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))
    const clip = clipSurface(container)

    await userEvent.click(
      screen.getByRole('button', { name: 'Isolate the video' }),
    )

    expect(controlsOnOffer()).toHaveLength(0)
    expect(controlsInPlace(container)).toHaveLength(5)
    expect(clipSurface(container)).toBe(clip)
  })

  /* BR-08 again: switching moves the controls and the loops, and must not move
     the clip, or it reloads and the place being watched is gone. */
  it('keeps the same clip playing when it is turned off', async () => {
    aWindow({ wide: true })
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))
    const clip = playable(clipSurface(container), { seconds: 12 })
    await userEvent.click(clip)

    await userEvent.click(tryNewUi())

    expect(clipSurface(container)).toBe(clip)
    expect(clip.paused).toBe(false)
  })

  it('keeps the same clip playing when the window is resized across the breakpoint', async () => {
    const browserWindow = aWindow({ wide: true })
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))
    const clip = playable(clipSurface(container), { seconds: 12 })
    await userEvent.click(clip)

    act(() => {
      browserWindow.resize({ wide: false })
    })

    expect(runningOrder(container)).toEqual(ONE_COLUMN)
    expect(clipSurface(container)).toBe(clip)
    expect(clip.paused).toBe(false)
  })
})

/* #94, #96. In the new layout the A/B slider is put away to begin with, so the
   clip has its room, and a Slider checkbox beside the toggle brings it out and
   puts it away by hand. Space did both for a while (#94); it no longer does,
   and Enter, which frames the loop now (#116), does not either. */
describe('the slider in the new layout', () => {
  const sliderOnOffer = () => screen.queryByRole('group', { name: 'Loop range' })
  const sliderBox = () => screen.queryByRole('checkbox', { name: 'Slider' })

  const pressEnter = () => {
    fireEvent.keyDown(window, { code: 'Enter' })
  }

  /* A decoded clip on a wide screen, which opens on the new layout (#100). */
  const inTheNewLayout = async () => {
    aWindow({ wide: true })
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))
    const clip = playable(clipSurface(container), { seconds: 12 })
    fireEvent.loadedMetadata(clip)

    return { container, clip }
  }

  it('is put away to begin with', async () => {
    await inTheNewLayout()

    expect(sliderOnOffer()).not.toBeInTheDocument()
    expect(sliderBox()).not.toBeChecked()
  })

  /* #96. Framing the loop leaves the slider where it is. */
  it('stays where it is when enter sets A and B', async () => {
    await inTheNewLayout()

    pressEnter()
    pressEnter()

    expect(sliderOnOffer()).not.toBeInTheDocument()
    expect(sliderBox()).not.toBeChecked()

    await userEvent.click(sliderBox()!)
    pressEnter()
    pressEnter()

    expect(sliderOnOffer()).toBeInTheDocument()
    expect(sliderBox()).toBeChecked()
  })

  it('comes out and goes by hand from the Slider checkbox', async () => {
    await inTheNewLayout()

    await userEvent.click(sliderBox()!)

    expect(sliderOnOffer()).toBeInTheDocument()

    await userEvent.click(sliderBox()!)

    expect(sliderOnOffer()).not.toBeInTheDocument()
  })

  it('is always out, with no checkbox, when the new layout is off', async () => {
    aWindow({ wide: true })
    renderPlayer(getClip({ src: '/wave-practice.mp4' }))

    await userEvent.click(screen.getByRole('button', { name: 'Try new UI' }))

    expect(sliderOnOffer()).toBeInTheDocument()
    expect(sliderBox()).not.toBeInTheDocument()
  })

  it('keeps the same clip playing as it comes and goes', async () => {
    const { container, clip } = await inTheNewLayout()
    await userEvent.click(clip)

    pressEnter()
    pressEnter()

    expect(clipSurface(container)).toBe(clip)
    expect(clip.paused).toBe(false)
  })
})

describe('the transport', () => {
  it('offers three controls, in the order they are reached for', () => {
    aReadyClip()

    expect(transportLabels()).toEqual(['START', 'LOOPING', 'PLAY'])
  })

  /* BR-01: the player opens ready to loop, so pressing play immediately does the
     thing the app is for. US-01-06 seeds the region and `playback.test.ts` pins
     that; what this asserts is that the screen shows it. */
  it('opens already looping', () => {
    aReadyClip()

    expect(screen.getByRole('button', { name: 'LOOPING' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('releases the loop when LOOPING is pressed, and takes it back again', async () => {
    aReadyClip()

    await userEvent.click(screen.getByRole('button', { name: 'LOOPING' }))

    expect(transportLabels()).toEqual(['START', 'START LOOP', 'PLAY'])
    expect(screen.getByRole('button', { name: 'START LOOP' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )

    await userEvent.click(screen.getByRole('button', { name: 'START LOOP' }))

    expect(transportLabels()).toEqual(['START', 'LOOPING', 'PLAY'])
  })

  it('offers PAUSE while the clip is playing', async () => {
    const clip = aReadyClip()

    await userEvent.click(clip)

    expect(transportLabels()).toEqual(['START', 'LOOPING', 'PAUSE'])
  })

  /* The word has to come from the element rather than from the tap that started
     it. A clip that reaches its end, or that a phone call stops, sends the app no
     message — and a label set by the click would still be offering PAUSE on a
     clip that had already stopped. US-01-06 refused to keep that second copy of
     the answer for the same reason (`PlayerScreen.tsx:7-10`). */
  it('goes back to PLAY when the clip stops on its own', async () => {
    const clip = aReadyClip()

    await userEvent.click(clip)
    fireEvent.pause(clip)

    expect(transportLabels()).toEqual(['START', 'LOOPING', 'PLAY'])
  })

  /* Tapping the clip already worked (US-01-06). This is the same thing from a
     control the dancer can hit without looking, which is the point of the
     transport. */
  it('plays and pauses the clip from the transport itself', async () => {
    const clip = aReadyClip()

    await userEvent.click(screen.getByRole('button', { name: 'PLAY' }))

    expect(clip.paused).toBe(false)

    await userEvent.click(screen.getByRole('button', { name: 'PAUSE' }))

    expect(clip.paused).toBe(true)
  })

  /* A is 0 for every clip until US-01-08 lets it be dragged, so this cannot yet
     tell "jumps to A" from "jumps to nought" — only that it jumps, and that it
     leaves everything else where it was. The second half is the criterion's real
     content anyway: START is for restarting the section without losing the loop
     or stopping the music. */
  it('jumps back to A when START is pressed, and changes nothing else', async () => {
    const clip = aReadyClip()

    await userEvent.click(screen.getByRole('button', { name: 'PLAY' }))
    clip.currentTime = 7

    await userEvent.click(screen.getByRole('button', { name: 'START' }))

    expect(clip.currentTime).toBe(0)
    expect(clip.paused).toBe(false)
    expect(screen.getByRole('button', { name: 'LOOPING' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })
})

describe('the speed stepper', () => {
  it('opens at normal speed, in the region reserved for it', () => {
    aReadyClip()

    expect(
      within(
        screen.getByRole('toolbar', { name: 'Seek and speed' }),
      ).getByLabelText('Playback speed'),
    ).toHaveTextContent(/^1$/)
  })

  /* The mockup offers the stepper whatever state the clip is in, so a clip that
     will not decode still gets a rate control with nothing to apply it to.
     US-01-07 settled the opposite shape for the transport, and a dead speed
     control is the same mistake — a deliberate departure, settled at this
     story's approval gate. */
  it('is not offered on a clip that will not play', () => {
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))

    fireEvent.error(clipSurface(container))

    expect(screen.queryByLabelText('Playback speed')).not.toBeInTheDocument()
  })

  /* The other half of it, and not the same case: a clip still waiting on its
     metadata has not failed, it simply has nothing to play yet. Gating on
     "has not failed" rather than "is ready" would pass the test above and fail
     this one. */
  it('is not offered before the clip is ready', () => {
    renderPlayer(getClip({ src: '/wave-practice.mp4' }))

    expect(screen.queryByLabelText('Playback speed')).not.toBeInTheDocument()
  })

  it('slows the clip itself down, not just the number on the screen', async () => {
    const clip = aReadyClip()

    await userEvent.click(screen.getByRole('button', { name: 'Slower' }))

    expect(clip.playbackRate).toBe(0.95)
  })

  /* The half of the criterion that is about what does *not* happen. A rate is
     changed while the section is running — that is the whole point of it — so a
     change that stopped the clip, or dropped the loop and let it run on past B,
     would have taken away the thing the dancer was in the middle of doing. */
  it('changes the rate without interrupting the loop', () => {
    vi.useFakeTimers()
    const clip = aReadyClip({ seconds: 12 })

    fireEvent.play(clip)
    fireEvent.click(screen.getByRole('button', { name: 'Much slower' }))
    clip.currentTime = 12
    vi.advanceTimersByTime(A_FEW_FRAMES)

    expect(clip.playbackRate).toBe(0.9)
    expect(clip.paused).toBe(false)
    expect(clip.currentTime).toBe(0)
  })
})

/* #116. ↑ and ↓ step the speed, as the stepper's + and − do, without
   reaching for the mouse. The new speed shows over the clip for a moment. */
describe('changing the speed with the up and down arrows', () => {
  const rate = () => screen.getByLabelText('Playback speed')
  const readout = () => screen.queryByRole('status', { name: 'Readout' })

  const tap = (key: 'ArrowUp' | 'ArrowDown') => {
    fireEvent.keyDown(window, { key, code: key })
    fireEvent.keyUp(window, { key, code: key })
  }

  const wait = (ms: number) => {
    act(() => {
      vi.advanceTimersByTime(ms)
    })
  }

  it('raises the speed a step with up, and lowers it with down', () => {
    aReadyClip()

    tap('ArrowUp')
    expect(rate()).toHaveTextContent(/^1.05$/)

    tap('ArrowDown')
    tap('ArrowDown')
    expect(rate()).toHaveTextContent(/^0.95$/)
  })

  it('plays the clip at it', () => {
    const clip = aReadyClip()

    tap('ArrowDown')

    expect(clip.playbackRate).toBe(0.95)
  })

  /* One step at once, then after a wait a step at a steady pace, on the
     player's own clock rather than the keyboard's repeat. */
  it('keeps stepping while the key is held, after a wait', () => {
    vi.useFakeTimers()
    aReadyClip()

    fireEvent.keyDown(window, { key: 'ArrowUp', code: 'ArrowUp' })
    wait(400 + 120 - 1)
    expect(rate()).toHaveTextContent(/^1.05$/)

    wait(1)
    expect(rate()).toHaveTextContent(/^1.1$/)

    wait(120)
    expect(rate()).toHaveTextContent(/^1.15$/)

    fireEvent.keyUp(window, { key: 'ArrowUp', code: 'ArrowUp' })
    wait(1000)
    expect(rate()).toHaveTextContent(/^1.15$/)
  })

  it('takes no step for the keyboard\'s own repeats', () => {
    aReadyClip()

    fireEvent.keyDown(window, { key: 'ArrowUp', code: 'ArrowUp' })
    fireEvent.keyDown(window, { key: 'ArrowUp', code: 'ArrowUp', repeat: true })
    fireEvent.keyDown(window, { key: 'ArrowUp', code: 'ArrowUp', repeat: true })

    expect(rate()).toHaveTextContent(/^1.05$/)
  })

  it('stops at 2x', () => {
    vi.useFakeTimers()
    aReadyClip()

    fireEvent.keyDown(window, { key: 'ArrowUp', code: 'ArrowUp' })
    wait(400 + 120 * 40)

    expect(rate()).toHaveTextContent(/^2$/)
  })

  it('shows the new speed over the clip for a moment', () => {
    vi.useFakeTimers()
    aReadyClip()

    tap('ArrowUp')
    expect(readout()).toHaveTextContent('1.05x')

    wait(900)
    expect(readout()).not.toBeInTheDocument()
  })

  it('takes the key rather than letting it scroll the page', () => {
    aReadyClip()

    expect(
      fireEvent.keyDown(window, { key: 'ArrowUp', code: 'ArrowUp' }),
    ).toBe(false)
  })

  it('stops when the window loses focus, which keeps the key-up', () => {
    vi.useFakeTimers()
    aReadyClip()

    fireEvent.keyDown(window, { key: 'ArrowUp', code: 'ArrowUp' })
    fireEvent.blur(window)
    wait(1000)

    expect(rate()).toHaveTextContent(/^1.05$/)
  })

  it('leaves the arrows to the caret in the name field', () => {
    aReadyClip()

    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Loop name' }), {
      key: 'ArrowUp',
      code: 'ArrowUp',
    })

    expect(rate()).toHaveTextContent(/^1$/)
  })
})

/* BR-07: enforced per animation frame rather than on the video's own progress
   events, which fire at about 4 Hz — the spike measured 86 ms of overshoot on a
   two-second loop that way, which is visible. */
/* #105, desktop-first. A 3, 2, 1 count before the loop comes round, so the
   dancer has a few seconds to get back into position. `fireEvent` and the fake
   clock throughout, for the reason the block below gives. */
/* #115. Every key the player answers to, in a box in the corner. Desktop
   first, like the other experiments, and gone with everything else in zen. */
/* #121. The Loop Finder: find one 8 count by hand, and the clip is cut into
   8 counts from it, to try one at a time, join and save. Desktop first, like the
   other experiments, and a mode of its own while it is on. */
const finderPill = () => screen.queryByRole('button', { name: 'Loop Finder' })
const finderPanel = () => screen.queryByRole('group', { name: 'Loop Finder' })

const aClipInTheFinder = ({
  seconds = 26,
  ...loops
}: { readonly seconds?: number } & LoopOptions = {}) => {
  aWindow({ wide: true })
  const clip = aReadyClip({ seconds, ...loops })
  fireEvent.click(finderPill()!)

  return clip
}

describe('the Loop Finder', () => {
  it('is offered, off, on a screen 1024px wide or wider', () => {
    aWindow({ wide: true })
    aReadyClip()

    expect(finderPill()).toHaveAttribute('aria-pressed', 'false')
    expect(finderPanel()).not.toBeInTheDocument()
  })

  it('is not offered on a narrower screen', () => {
    aReadyClip()

    expect(finderPill()).not.toBeInTheDocument()
  })

  /* It does not start from the loops already there: the whole clip is framed,
     and enter is armed for the first 1. */
  it('starts fresh, with the whole clip framed and enter armed', () => {
    aWindow({ wide: true })
    const clip = aReadyClip({ seconds: 12 })
    clip.currentTime = 2
    press('Enter')
    clip.currentTime = 5
    press('Enter')
    press('Enter')

    fireEvent.click(finderPill()!)

    expect(finderPill()).toHaveAttribute('aria-pressed', 'true')
    expect(finderPanel()).toBeInTheDocument()
    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '0')
    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '12')
  })

  it('has the slider out, in its own colour', () => {
    aClipInTheFinder()

    expect(screen.getByRole('group', { name: 'Loop range' })).toBeVisible()
    expect(document.querySelector('.loop-span')).toHaveClass('bg-finder')
  })

  it('puts Saved loops out of the way while it is open', () => {
    aClipInTheFinder()

    expect(screen.queryByRole('region', { name: 'Saved loops' })).not.toBeInTheDocument()
  })

  it('puts the player back as it was when it is turned off', () => {
    aWindow({ wide: true })
    const clip = aReadyClip({ seconds: 12 })
    clip.currentTime = 2
    press('Enter')
    clip.currentTime = 5
    press('Enter')

    fireEvent.click(finderPill()!)
    clip.currentTime = 7
    press('Enter')
    fireEvent.click(finderPill()!)

    /* The new layout has the slider put away again, so it is read as it is */
    const put = (name: string) => screen.getByRole('slider', { name, hidden: true })

    expect(finderPanel()).not.toBeInTheDocument()
    expect(put('Loop start')).toHaveAttribute('aria-valuenow', '2')
    expect(put('Loop end')).toHaveAttribute('aria-valuenow', '5')
    expect(screen.getByRole('region', { name: 'Saved loops' })).toBeInTheDocument()
    expect(
      screen.getByRole('note', { name: 'Keyboard shortcuts' }),
    ).toHaveTextContent(/enter\s+sets\s+A/i)
  })
})

/* The first enter is the 1 the 8 counts start from; with the finder over N, each
   of the next N ends an 8 count, and one 8 count is their average. */
describe('finding the 8 count in the Loop Finder', () => {
  const confirm = () => within(finderPanel()!).getByRole('button', { name: 'Confirm' })
  const marksOnTheSlider = () => document.querySelectorAll('.loop-mark').length

  const pressAt = (clip: HTMLVideoElement, seconds: number) => {
    clip.currentTime = seconds
    press('Enter')
  }

  it('frames the 8 count from the first enter to the next, and reads its tempo', () => {
    const clip = aClipInTheFinder()

    pressAt(clip, 2)
    pressAt(clip, 5.5)

    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '2')
    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '5.5')
    expect(finderPanel()).toHaveTextContent('3.50s · 137 BPM')
  })

  it('averages over several 8 counts, and says how far the presses strayed', () => {
    const clip = aClipInTheFinder()
    fireEvent.click(screen.getByRole('button', { name: 'More 8 counts' }))
    fireEvent.click(screen.getByRole('button', { name: 'More 8 counts' }))

    pressAt(clip, 1)
    pressAt(clip, 4.48)
    expect(finderPanel()).toHaveTextContent('1 of 3')

    pressAt(clip, 8.05)
    pressAt(clip, 11.5)

    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '11.5')
    expect(finderPanel()).toHaveTextContent('3.50s · 137 BPM · ±0.07s')
  })

  it('marks each press on the slider', () => {
    const clip = aClipInTheFinder()
    fireEvent.click(screen.getByRole('button', { name: 'More 8 counts' }))

    pressAt(clip, 1)
    pressAt(clip, 4.5)

    expect(marksOnTheSlider()).toBe(2)
  })

  it('refuses Confirm until the 8 counts are framed', () => {
    const clip = aClipInTheFinder()

    expect(confirm()).toBeDisabled()

    pressAt(clip, 2)
    expect(confirm()).toBeDisabled()

    pressAt(clip, 5.5)
    expect(confirm()).toBeEnabled()
  })

  /* #147. The minimum loop would push B past the end of the clip, and the clip
     wins, as it does on the slider. */
  it('keeps B inside the clip when the 8 count closes within the minimum loop of the end', () => {
    const clip = aClipInTheFinder({ seconds: 26 })

    pressAt(clip, 25.9)
    pressAt(clip, 25.95)

    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '26')
  })

  it('starts the count again when the number of 8 counts changes', () => {
    const clip = aClipInTheFinder()
    pressAt(clip, 2)

    fireEvent.click(screen.getByRole('button', { name: 'More 8 counts' }))

    expect(marksOnTheSlider()).toBe(0)
    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '0')
  })

  it('counts over no fewer than one 8 count', () => {
    aClipInTheFinder()

    fireEvent.click(screen.getByRole('button', { name: 'Fewer 8 counts' }))

    expect(screen.getByRole('status', { name: '8 counts to average' })).toHaveTextContent('1')
  })
})

/* Once the 8 count is confirmed, the slider is the 8 counts: every whole 8 count from
   the first 1, to try one at a time, join across the lines between them, and
   reach past with the wiggle. Here the first 1 is at 1s and an 8 count lasts
   3.5s, so a 26s clip holds seven 8 counts, the last ending at 25.5s. */
const aCountFound = (loops: LoopOptions = {}) => {
  const clip = aClipInTheFinder({ seconds: 26, ...loops })
  clip.currentTime = 1
  press('Enter')
  clip.currentTime = 4.5
  press('Enter')
  fireEvent.click(within(finderPanel()!).getByRole('button', { name: 'Confirm' }))

  return clip
}

const anEightCount = (name: string) => screen.queryByRole('button', { name })

describe('the 8 counts in the Loop Finder', () => {
  const eightCountsOnTheSlider = () => screen.getAllByRole('button', { name: /^8 counts? \d/ })

  const runOn = (clip: HTMLVideoElement, seconds: number) => {
    clip.currentTime = seconds
    act(() => {
      vi.advanceTimersByTime(A_FEW_FRAMES)
    })
  }

  it('lays every whole 8 count from the first 1 on the slider, in place of A and B', () => {
    aCountFound()

    expect(eightCountsOnTheSlider()).toHaveLength(7)
    expect(anEightCount('8 count 1')).toBeInTheDocument()
    expect(screen.queryByRole('slider', { name: 'Loop start' })).not.toBeInTheDocument()
  })

  /* At 50%, a quarter of an 8 count each way: 8 count 2, 4.5s to 8s, loops from 3.625s
     to 8.875s. */
  it('loops an 8 count clicked, from its lead-in to its run-on, and plays it', () => {
    vi.useFakeTimers()
    const clip = aCountFound()

    fireEvent.click(anEightCount('8 count 2')!)

    expect(anEightCount('8 count 2')).toHaveAttribute('aria-pressed', 'true')
    expect(clip.currentTime).toBe(3.625)
    expect(clip.paused).toBe(false)

    runOn(clip, 8.875)
    expect(clip.currentTime).toBe(3.625)
  })

  it('moves the loop being tried with the wiggle', () => {
    vi.useFakeTimers()
    const clip = aCountFound()
    fireEvent.click(anEightCount('8 count 2')!)
    fireEvent.play(clip)

    fireEvent.change(screen.getByRole('spinbutton', { name: 'Wiggle' }), {
      target: { value: '0' },
    })
    runOn(clip, 8)

    expect(clip.currentTime).toBe(4.5)
  })

  it('reads the counts the wiggle reaches either side', () => {
    aCountFound()

    expect(finderPanel()).toHaveTextContent('in 7 8 · out 1 2')

    for (let step = 0; step < 5; step++) {
      fireEvent.click(screen.getByRole('button', { name: 'Less wiggle' }))
    }

    expect(finderPanel()).toHaveTextContent('in 8 · out 1')
  })

  it('joins two 8 counts across the line between them, and splits them again', () => {
    aCountFound()

    fireEvent.click(screen.getByRole('button', { name: 'Join 8 counts 2 and 3' }))

    expect(anEightCount('8 counts 2–3')).toBeInTheDocument()
    expect(anEightCount('8 count 2')).not.toBeInTheDocument()
    expect(eightCountsOnTheSlider()).toHaveLength(6)

    fireEvent.click(screen.getByRole('button', { name: 'Split 8 counts 2 and 3' }))

    expect(anEightCount('8 count 2')).toBeInTheDocument()
    expect(eightCountsOnTheSlider()).toHaveLength(7)
  })

  it('loops the joined 8 counts as one, reaching past both ends', () => {
    vi.useFakeTimers()
    const clip = aCountFound()
    fireEvent.click(anEightCount('8 count 2')!)

    fireEvent.click(screen.getByRole('button', { name: 'Join 8 counts 2 and 3' }))
    runOn(clip, 8.9)

    expect(anEightCount('8 counts 2–3')).toHaveAttribute('aria-pressed', 'true')
    expect(clip.currentTime).toBe(8.9)

    runOn(clip, 12.375)
    expect(clip.currentTime).toBe(3.625)
  })

  it('goes back to finding the 8 count, from the one found', () => {
    aCountFound()

    fireEvent.click(screen.getByRole('button', { name: 'Find again' }))

    expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled()
    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '1')
    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '4.5')
  })

  /* #147. The 8 counts are framed again as the first 1 plus the 8 count times
     how many there were, and one 8 count is the framed stretch shared out
     between them: 25.2s over 3 multiplies back to a hair more than 25.2s. */
  it('goes back to finding the 8 count without B passing the end of the clip', () => {
    const clip = aClipInTheFinder({ seconds: 26 })
    fireEvent.click(screen.getByRole('button', { name: 'More 8 counts' }))
    fireEvent.click(screen.getByRole('button', { name: 'More 8 counts' }))

    for (const seconds of [0.8, 9.2, 17.6, 26]) {
      clip.currentTime = seconds
      press('Enter')
    }
    fireEvent.click(within(finderPanel()!).getByRole('button', { name: 'Confirm' }))
    fireEvent.click(screen.getByRole('button', { name: 'Find again' }))

    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '26')
  })
})

/* Every loop on the slider, named by its 8 counts, at 1x whatever the player's speed:
   only the times are kept. */
describe('saving the Loop Finder\'s loops', () => {
  const save = () => screen.getByRole('button', { name: /^Save \d+ loops$/ })

  it('offers to save as many loops as there are on the slider', () => {
    aCountFound()

    fireEvent.click(screen.getByRole('button', { name: 'Join 8 counts 2 and 3' }))

    expect(save()).toHaveAccessibleName('Save 6 loops')
  })

  it('writes every loop on the slider, named by its 8 counts, at 1x, and closes', async () => {
    aCountFound()
    fireEvent.click(screen.getByRole('button', { name: 'Join 8 counts 2 and 3' }))
    fireEvent.click(screen.getByRole('button', { name: 'Slower' }))
    fireEvent.click(screen.getByRole('button', { name: 'Slower' }))

    fireEvent.click(save())

    await waitFor(() => {
      expect(finderPanel()).not.toBeInTheDocument()
    })
    expect(finderPill()).toHaveAttribute('aria-pressed', 'false')

    const entries = savedEntries()

    expect(entries.map((entry) => entry?.replace(/\d:\d\d.*/, ''))).toEqual([
      '8 count 1',
      '8 counts 2–3',
      '8 count 4',
      '8 count 5',
      '8 count 6',
      '8 count 7',
    ])
    expect(entries.every((entry) => entry?.endsWith('· 1x'))).toBe(true)
  })

  it('stays open, and says so, when Drive does not take them', async () => {
    aCountFound({ refuses: true })

    fireEvent.click(save())

    await waitFor(() => {
      expect(finderPanel()).toHaveTextContent(A_REFUSAL)
    })
    expect(anEightCount('8 count 1')).toBeInTheDocument()
  })
})

/* #123. Each saved loop sends itself, to a friend on WhatsApp: a clip from
   Drive cut to its own MP4, A to B, downloaded on a wide screen and shared
   from a phone. */
describe('sending a saved loop', () => {
  const aSection = getLoop({ id: 'the-section', name: 'The section', a: 3, b: 7 })

  /* A clip with one loop saved, and the stand-in handed in, so a case can
     read back what it was asked. */
  const renderSending = (sendLoop = aSender(), { wide = false } = {}) => {
    aWindow({ wide })
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }), {
      seed: { ...NO_LOOPS, clips: { 'shuffle-drill': [aSection] } },
      sendLoop,
    })

    fireEvent.loadedMetadata(playable(clipSurface(container), { seconds: 12 }))

    return sendLoop
  }

  it('offers to download each saved loop on a wide screen', () => {
    renderSending(aSender(), { wide: true })

    expect(screen.getByRole('button', { name: 'Download The section' })).toBeInTheDocument()
  })

  it('offers to share it from a phone', () => {
    renderSending()

    expect(screen.getByRole('button', { name: 'Share The section' })).toBeInTheDocument()
  })

  it('cuts the clip to the loop and downloads it, named for the clip and the loop', async () => {
    const sendLoop = renderSending(aSender(), { wide: true })

    fireEvent.click(screen.getByRole('button', { name: 'Download The section' }))

    await waitFor(() => {
      expect(sendLoop.hand).toHaveBeenCalled()
    })
    expect(sendLoop.cut).toHaveBeenCalledWith('/wave-practice.mp4', { a: 3, b: 7 })

    const [file, phone] = vi.mocked(sendLoop.hand).mock.calls[0] ?? []

    expect(file?.name).toBe('Shuffle drill – The section.mp4')
    expect(file?.type).toBe('video/mp4')
    expect(phone).toBe(false)
  })

  it('hands it to the share sheet from a phone', async () => {
    const sendLoop = renderSending()

    fireEvent.click(screen.getByRole('button', { name: 'Share The section' }))

    await waitFor(() => {
      expect(sendLoop.hand).toHaveBeenCalledWith(expect.any(File), true)
    })
  })

  it('shows it is busy while cutting, and then that it went', async () => {
    let finish: (blob: Blob) => void = () => {}
    const sendLoop = renderSending(
      aSender({ cut: vi.fn(() => new Promise<Blob>((done) => (finish = done))) }),
      { wide: true },
    )

    fireEvent.click(screen.getByRole('button', { name: 'Download The section' }))

    expect(screen.getByRole('button', { name: 'Cutting The section' })).toBeDisabled()

    finish(new Blob(['a cut']))

    expect(await screen.findByRole('button', { name: 'The section sent' })).toBeInTheDocument()
    expect(sendLoop.hand).toHaveBeenCalledTimes(1)
  })

  /* A browser opens the share sheet only straight after a tap, and a long cut
     can outlast it. The next tap shares what is already cut. */
  it('offers Share for a second tap when the browser asks for one, without cutting again', async () => {
    const hand = vi
      .fn<SendLoop['hand']>()
      .mockResolvedValueOnce('held')
      .mockResolvedValueOnce('sent')
    const sendLoop = renderSending(aSender({ hand }))

    fireEvent.click(screen.getByRole('button', { name: 'Share The section' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Share The section now' }))

    expect(await screen.findByRole('button', { name: 'The section sent' })).toBeInTheDocument()
    expect(sendLoop.cut).toHaveBeenCalledTimes(1)
    expect(hand).toHaveBeenCalledTimes(2)
    expect(hand.mock.calls[1]?.[0]).toBe(hand.mock.calls[0]?.[0])
  })

  it('says when a loop could not be sent', async () => {
    renderSending(aSender({ cut: vi.fn(async () => Promise.reject(new Error('no codec'))) }), {
      wide: true,
    })

    fireEvent.click(screen.getByRole('button', { name: 'Download The section' }))

    expect(
      await screen.findByRole('button', { name: 'The section could not be sent' }),
    ).toBeInTheDocument()
  })
})

describe('the key map in the player', () => {
  const keyMap = () => screen.queryByRole('group', { name: 'Keys' })

  it('is offered, closed, on a screen 1024px wide or wider', () => {
    aWindow({ wide: true })
    aReadyClip()

    expect(keyMap()).toBeInTheDocument()
    expect(keyMap()).not.toHaveAttribute('open')
  })

  it('is not offered on a narrower screen', () => {
    aReadyClip()

    expect(keyMap()).not.toBeInTheDocument()
  })

  it('goes in zen mode, and comes back with the controls', () => {
    aWindow({ wide: true })
    aReadyClip()

    press('KeyF')
    expect(keyMap()).not.toBeInTheDocument()

    press('KeyF')
    expect(keyMap()).toBeInTheDocument()
  })
})

describe('the countdown before the loop comes round', () => {
  const countdownPill = () => screen.queryByRole('button', { name: 'Countdown' })
  const count = () => screen.queryByRole('timer', { name: 'Countdown' })
  const play = () =>
    within(screen.getByRole('toolbar', { name: 'Transport' })).getByRole('button', {
      name: 'PLAY',
    })

  const playingOnAWideScreen = () => {
    vi.useFakeTimers()
    aWindow({ wide: true })
    const clip = aReadyClip({ seconds: 12 })
    fireEvent.play(clip)

    return clip
  }

  const reachB = (clip: HTMLVideoElement) => {
    clip.currentTime = 12
    act(() => {
      vi.advanceTimersByTime(A_FEW_FRAMES)
    })
  }

  const aSecond = () => {
    act(() => {
      vi.advanceTimersByTime(1000)
    })
  }

  it('is offered on a screen 1024px wide or wider, on', () => {
    aWindow({ wide: true })
    aReadyClip()

    expect(countdownPill()).toHaveAttribute('aria-pressed', 'true')
  })

  it('is not offered on a narrower screen, where the loop goes straight round', () => {
    vi.useFakeTimers()
    const clip = aReadyClip({ seconds: 12 })
    fireEvent.play(clip)

    reachB(clip)

    expect(countdownPill()).not.toBeInTheDocument()
    expect(count()).not.toBeInTheDocument()
    expect(clip.paused).toBe(false)
  })

  it('sits right of the Slider checkbox and left of Try new UI', () => {
    aWindow({ wide: true })
    aReadyClip()

    expect(
      inDocumentOrder({
        slider: screen.getByRole('checkbox', { name: 'Slider' }),
        countdown: screen.getByRole('button', { name: 'Countdown' }),
        tryNewUi: screen.getByRole('button', { name: 'Try new UI' }),
      }),
    ).toEqual(['slider', 'countdown', 'tryNewUi'])
  })

  it('holds the clip at A, paused, counting 3, 2, 1, and then plays on', () => {
    const clip = playingOnAWideScreen()

    reachB(clip)

    expect(clip.currentTime).toBe(0)
    expect(clip.paused).toBe(true)
    expect(count()).toHaveTextContent('3')

    aSecond()
    expect(count()).toHaveTextContent('2')

    aSecond()
    expect(count()).toHaveTextContent('1')

    aSecond()
    expect(count()).not.toBeInTheDocument()
    expect(clip.paused).toBe(false)
  })

  it('counts down when the clip runs out on B, too', () => {
    const clip = playingOnAWideScreen()
    clip.currentTime = 12

    act(() => {
      runsOut(clip)
    })

    expect(clip.currentTime).toBe(0)
    expect(count()).toHaveTextContent('3')
  })

  it('plays on at once when play is pressed during the count', () => {
    const clip = playingOnAWideScreen()
    reachB(clip)

    fireEvent.click(play())

    expect(count()).not.toBeInTheDocument()
    expect(clip.paused).toBe(false)
  })

  it('plays on at once when space is pressed during the count', () => {
    const clip = playingOnAWideScreen()
    reachB(clip)

    press('Space')

    expect(count()).not.toBeInTheDocument()
    expect(clip.paused).toBe(false)
  })

  /* #116. A scrub during the count takes over from it, as a scrub begun while
     playing does: the clip plays on 3s after the last step, from there. */
  it('ends the count when an arrow scrubs, and plays on 3s after the last step', () => {
    const clip = playingOnAWideScreen()
    reachB(clip)

    fireEvent.keyDown(window, { key: 'ArrowRight', code: 'ArrowRight' })
    fireEvent.keyUp(window, { key: 'ArrowRight', code: 'ArrowRight' })

    expect(count()).not.toBeInTheDocument()
    expect(clip.currentTime).toBeCloseTo(0.1)

    act(() => {
      vi.advanceTimersByTime(3000 - 1)
    })
    expect(clip.paused).toBe(true)

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(clip.paused).toBe(false)
  })

  it('shows the count over the clip in zen mode', () => {
    const clip = playingOnAWideScreen()
    fireEvent.click(screen.getByRole('button', { name: 'Isolate the video' }))

    reachB(clip)

    expect(count()).toHaveTextContent('3')
  })

  it('goes straight round once it is turned off, for the rest of the session', () => {
    const clip = playingOnAWideScreen()

    fireEvent.click(countdownPill()!)
    reachB(clip)

    expect(countdownPill()).toHaveAttribute('aria-pressed', 'false')
    expect(clip.currentTime).toBe(0)
    expect(clip.paused).toBe(false)
    expect(count()).not.toBeInTheDocument()

    cleanup()
    aReadyClip()

    expect(countdownPill()).toHaveAttribute('aria-pressed', 'false')
  })
})

describe('holding the clip inside the loop', () => {
  it('returns to A when playback reaches B', () => {
    vi.useFakeTimers()
    const clip = aReadyClip({ seconds: 12 })

    fireEvent.play(clip)
    clip.currentTime = 12
    vi.advanceTimersByTime(A_FEW_FRAMES)

    expect(clip.currentTime).toBe(0)
  })

  /* `fireEvent` rather than `userEvent` throughout this block: userEvent waits on
     its own timers, which the fake clock is now holding.

     This one used to also assert `getTimerCount()` was 0, as a proxy for "the
     enforcement callback was not scheduled". That held only while enforcement
     was the sole animation frame in the player; US-01-08 added the playhead's,
     which runs on any playing clip whether or not it is looping, so the count
     stopped meaning what the test was reading it as. The behavioural assertion
     below is the one that pins the rule. BR-07's battery claim keeps its guard
     in the paused test, where nothing at all is scheduled and 0 still means 0. */
  it('lets the clip run on past B once looping is off', () => {
    vi.useFakeTimers()
    const clip = aReadyClip({ seconds: 12 })

    fireEvent.click(screen.getByRole('button', { name: 'LOOPING' }))
    fireEvent.play(clip)
    clip.currentTime = 12
    vi.advanceTimersByTime(A_FEW_FRAMES)

    expect(clip.currentTime).toBe(12)
  })

  /* The other half of BR-07's settled form, and the answer to its open question
     about battery: a paused clip has no overshoot to correct, so there is nothing
     for a callback to do and it is not scheduled at all. The mockup subscribes
     once and never stops, running for as long as the player is open whatever the
     clip is doing. */
  it('enforces nothing, and schedules nothing, while the clip is paused', () => {
    vi.useFakeTimers()
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 12
    vi.advanceTimersByTime(A_FEW_FRAMES)

    expect(clip.currentTime).toBe(12)
    expect(vi.getTimerCount()).toBe(0)
  })

  /* US-01-12's fifth criterion, which had no loop to run when zen mode was
     built and has one now that US-01-07 has landed. It is the consequence BR-08
     exists for: the enforcement holds a ref to the element and the effect is
     keyed on playback, so a toggle that remounted the clip would hand the loop
     a stale handle and the section would run away. Isolating changes classes
     and nothing else, so the loop does not notice. */
  it('keeps holding the clip inside the loop while the video is isolated', () => {
    vi.useFakeTimers()
    const clip = aReadyClip({ seconds: 12 })

    fireEvent.play(clip)
    fireEvent.click(screen.getByRole('button', { name: 'Isolate the video' }))
    clip.currentTime = 12
    vi.advanceTimersByTime(A_FEW_FRAMES)

    expect(clip.currentTime).toBe(0)
    expect(
      screen.getByRole('button', { name: 'Leave the isolated view' }),
    ).toBeInTheDocument()
  })

  /* B sits at the clip's end until US-01-08 moves it (BR-01), so "reaching B" and
     "the clip running out" are the same instant — and the element can win that
     race, ending before the frame that would have sent it back. Once it has
     ended it is paused, so no frame is ever scheduled to notice, and the clip
     just stops. Found by driving the real app; jsdom fires no `ended` of its own,
     so nothing here could have caught it. */
  it('returns to A when the clip runs out on B, rather than stopping there', () => {
    const clip = aReadyClip({ seconds: 12 })

    fireEvent.play(clip)
    clip.currentTime = 12
    runsOut(clip)

    expect(clip.currentTime).toBe(0)
    expect(clip.paused).toBe(false)
  })
})

/* The span and the playhead carry no accessible identity, and that is the right
   a11y model rather than an omission: the two handles are the sliders, and these
   are decoration mirroring what they already announce. They are named in the
   markup so a test can still ask where they sit — the same move
   `container.querySelector('video')` makes above for the clip itself. */
const loopSpan = (container: HTMLElement) => container.querySelector('.loop-span')

describe('the loop slider', () => {
  it('offers nothing to frame until the clip has a length to frame against', () => {
    renderPlayer(getClip({ src: '/wave-practice.mp4' }))

    expect(
      within(screen.getByRole('group', { name: 'Loop range' })).queryByRole(
        'slider',
      ),
    ).not.toBeInTheDocument()
  })

  /* BR-01: the player opens ready to loop, with A and B spanning the whole clip.
     The highlight is the visible half of that — a dancer who presses play sees
     the entire track lit, which is what "nothing has to be armed first" looks
     like. */
  it('highlights the whole clip when the player opens', () => {
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))

    fireEvent.loadedMetadata(playable(clipSurface(container), { seconds: 12 }))

    expect(loopSpan(container)).toHaveStyle({ left: '0%', width: '100%' })
  })
})

/* BR-07, extended at this story's approval gate: the marker is sampled per
   animation frame like the loop itself. The mockup reads it from `timeupdate`
   instead, which fires at about 4 Hz — the rate BR-07 already rejected as too
   coarse to enforce a loop with, and just as visible in a marker that ticks
   rather than glides. */
describe('the playhead marker', () => {
  const playhead = (container: HTMLElement) =>
    container.querySelector('.loop-playhead')

  it('follows the clip as it plays', () => {
    vi.useFakeTimers()
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))
    const clip = playable(clipSurface(container), { seconds: 12 })

    fireEvent.loadedMetadata(clip)
    fireEvent.play(clip)
    clip.currentTime = 6
    /* The enforcement tests above advance the clock bare, because that callback
       writes to the video element. This one writes React state, so the render it
       causes has to be flushed before the marker can be read. */
    act(() => vi.advanceTimersByTime(A_FEW_FRAMES))

    expect(playhead(container)).toHaveStyle({ left: '50%' })
  })

  /* The reason this is a second callback rather than a share of the loop's. That
     one is gated on looping as well as playing (BR-07), so a marker riding on it
     would freeze the moment the dancer let the clip run on — at exactly the
     point they are watching where it has got to. */
  it('keeps following the clip once the loop is released', () => {
    vi.useFakeTimers()
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))
    const clip = playable(clipSurface(container), { seconds: 12 })

    fireEvent.loadedMetadata(clip)
    fireEvent.click(screen.getByRole('button', { name: 'LOOPING' }))
    fireEvent.play(clip)
    clip.currentTime = 9
    act(() => vi.advanceTimersByTime(A_FEW_FRAMES))

    expect(playhead(container)).toHaveStyle({ left: '75%' })
  })
})

describe('the loop handles', () => {
  const handles = () =>
    screen.getAllByRole('slider').map((handle) => handle.getAttribute('aria-label'))

  it('offers one handle for each end of the loop', () => {
    aReadyClip({ seconds: 12 })

    expect(handles()).toEqual(['Loop start', 'Loop end'])
  })

  /* Each handle ranges over the whole clip, not over the loop: B can be dragged
     anywhere from A to the end, and saying otherwise would tell a screen-reader
     user the clip is shorter than it is. */
  it('announces each handle against the whole clip', () => {
    aReadyClip({ seconds: 12 })

    const start = screen.getByRole('slider', { name: 'Loop start' })

    expect(start).toHaveAttribute('aria-valuemin', '0')
    expect(start).toHaveAttribute('aria-valuemax', '12')
    expect(start).toHaveAttribute('aria-valuenow', '0')
  })

  /* `aria-valuenow` on its own is read out as a bare number, and after a drag it
     is a number like 4.283. The dancer is choosing a moment in a clip, so the
     handle says the time. */
  it('speaks its position as a time rather than a count of seconds', () => {
    aReadyClip({ seconds: 12 })

    expect(screen.getByRole('slider', { name: 'Loop end' })).toHaveAttribute(
      'aria-valuetext',
      '0:12',
    )
  })

  /* Written the way the grid writes them (`formatDuration`), not the way the
     mockup does — the player should not spell a length differently from the tile
     it was opened from. */
  it('writes the time of each boundary beside its handle', () => {
    aReadyClip({ seconds: 75 })

    expect(screen.getByText('0:00')).toBeInTheDocument()
    expect(screen.getByText('1:15')).toBeInTheDocument()
  })
})

/* A drag reads where the pointer landed against the width of the track, and
   jsdom lays nothing out — so the track has to be given a size before any of
   this can be asked. 200px over a 12s clip makes every position a round number:
   100px is 6s. */
const aLaidOutTrack = ({ width = 200 } = {}) => {
  const track = document.querySelector('.loop-track')

  if (!track) throw new Error('The player rendered no track')

  return laidOut(track, { width })
}

const dragTo = (handle: HTMLElement, clientX: number) => {
  fireEvent.pointerDown(handle, { pointerId: 1 })
  fireEvent.pointerMove(handle, { pointerId: 1, clientX })
}

describe('dragging a loop boundary', () => {
  it('moves the boundary to where the drag reaches', () => {
    aReadyClip({ seconds: 12 })
    aLaidOutTrack()

    dragTo(screen.getByRole('slider', { name: 'Loop end' }), 100)

    expect(screen.getByRole('slider', { name: 'Loop end' })).toHaveAttribute(
      'aria-valuenow',
      '6',
    )
  })

  /* The criterion's reason for existing: the boundary is chosen by what is on
     screen, not by arithmetic. A drag that moved the handle without moving the
     clip would make the dancer guess. */
  it('seeks the clip as the boundary moves', () => {
    const clip = aReadyClip({ seconds: 12 })
    aLaidOutTrack()

    dragTo(screen.getByRole('slider', { name: 'Loop end' }), 50)

    expect(clip.currentTime).toBe(3)
  })

  it('lights the track between A and B as B is brought in', () => {
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))

    fireEvent.loadedMetadata(playable(clipSurface(container), { seconds: 12 }))
    aLaidOutTrack()
    dragTo(screen.getByRole('slider', { name: 'Loop end' }), 100)

    expect(loopSpan(container)).toHaveStyle({ left: '0%', width: '50%' })
  })

  /* BR-18, from the far end of the track: `movedTo` is what holds the floor, and
     this is the drag proving it goes through it rather than clamping its own
     way. */
  it('stops A short of B rather than letting it cross', () => {
    aReadyClip({ seconds: 12 })
    aLaidOutTrack()

    dragTo(screen.getByRole('slider', { name: 'Loop start' }), 400)

    expect(screen.getByRole('slider', { name: 'Loop start' })).toHaveAttribute(
      'aria-valuenow',
      '11.8',
    )
  })

  it('moves nothing when the pointer travels without a drag having begun', () => {
    aReadyClip({ seconds: 12 })
    aLaidOutTrack()

    fireEvent.pointerMove(screen.getByRole('slider', { name: 'Loop end' }), {
      pointerId: 1,
      clientX: 50,
    })

    expect(screen.getByRole('slider', { name: 'Loop end' })).toHaveAttribute(
      'aria-valuenow',
      '12',
    )
  })

  it('lets the boundary go when the drag ends', () => {
    aReadyClip({ seconds: 12 })
    aLaidOutTrack()

    const end = screen.getByRole('slider', { name: 'Loop end' })

    dragTo(end, 100)
    fireEvent.pointerUp(end, { pointerId: 1 })
    fireEvent.pointerMove(end, { pointerId: 1, clientX: 20 })

    expect(end).toHaveAttribute('aria-valuenow', '6')
  })
})

/* BR-19. The player opens looping (BR-01), so a loop that is *running* is the
   ordinary condition a boundary gets moved in — not an edge case. Enforcement
   and the drag's own seek are then the same clip pulled two ways: the drag puts
   the playhead on B so the dancer can see the boundary they are placing, and
   enforcement reads that as the loop having reached its end and sends it to A on
   the very next frame. The dancer sees the start of the clip, and the criterion
   about choosing a boundary by what is on screen quietly stops holding. */
describe('framing the loop while it runs', () => {
  it('shows the boundary being dragged rather than restarting the loop', () => {
    vi.useFakeTimers()
    const clip = aReadyClip({ seconds: 12 })
    aLaidOutTrack()

    fireEvent.play(clip)
    dragTo(screen.getByRole('slider', { name: 'Loop end' }), 100)
    act(() => vi.advanceTimersByTime(A_FEW_FRAMES))

    expect(clip.currentTime).toBe(6)
  })

  /* The keyed route reaches the same clip through the same `movedTo`, so it
     stands down for the same reason. */
  it('shows the boundary a key just moved rather than restarting the loop', () => {
    vi.useFakeTimers()
    const clip = aReadyClip({ seconds: 12 })

    fireEvent.play(clip)
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Loop end' }), {
      key: 'Home',
    })
    act(() => vi.advanceTimersByTime(A_FEW_FRAMES))

    expect(clip.currentTime).toBe(0.2)
  })

  /* Standing down is for the length of the adjustment and no longer. Letting go
     is the dancer saying they are done framing, and the loop they have just
     framed is what they wanted to hear. */
  it('enforces the loop again as soon as the drag ends', () => {
    vi.useFakeTimers()
    const clip = aReadyClip({ seconds: 12 })
    aLaidOutTrack()

    fireEvent.play(clip)
    const end = screen.getByRole('slider', { name: 'Loop end' })

    dragTo(end, 100)
    fireEvent.pointerUp(end, { pointerId: 1 })
    act(() => vi.advanceTimersByTime(A_FEW_FRAMES))

    expect(clip.currentTime).toBe(0)
  })

  it('enforces the loop again as soon as the key is released', () => {
    vi.useFakeTimers()
    const clip = aReadyClip({ seconds: 12 })
    const end = screen.getByRole('slider', { name: 'Loop end' })

    fireEvent.play(clip)
    fireEvent.keyDown(end, { key: 'Home' })
    fireEvent.keyUp(end, { key: 'Home' })
    act(() => vi.advanceTimersByTime(A_FEW_FRAMES))

    expect(clip.currentTime).toBe(0)
  })

  /* A handle tabbed away from mid-adjustment never sees its own keyup, and a
     loop that stayed released would be a loop the dancer had to re-arm without
     being told it had stopped. */
  it('enforces the loop again when the handle loses focus', () => {
    vi.useFakeTimers()
    const clip = aReadyClip({ seconds: 12 })
    const end = screen.getByRole('slider', { name: 'Loop end' })

    fireEvent.play(clip)
    fireEvent.keyDown(end, { key: 'Home' })
    fireEvent.blur(end)
    act(() => vi.advanceTimersByTime(A_FEW_FRAMES))

    expect(clip.currentTime).toBe(0)
  })

  /* The other half of the rule: nothing about framing touches a clip that is not
     looping, so the drag's seek is the only thing writing to the playhead and it
     stays where the boundary landed whether the handle is held or let go. */
  it('leaves a released loop alone whether the handle is held or not', () => {
    vi.useFakeTimers()
    const clip = aReadyClip({ seconds: 12 })
    aLaidOutTrack()

    fireEvent.click(screen.getByRole('button', { name: 'LOOPING' }))
    fireEvent.play(clip)
    const end = screen.getByRole('slider', { name: 'Loop end' })

    dragTo(end, 100)
    fireEvent.pointerUp(end, { pointerId: 1 })
    act(() => vi.advanceTimersByTime(A_FEW_FRAMES))

    expect(clip.currentTime).toBe(6)
  })
})

describe('tapping the track', () => {
  it('seeks the clip to the point tapped', () => {
    const clip = aReadyClip({ seconds: 12 })

    fireEvent.pointerDown(aLaidOutTrack(), { pointerId: 1, clientX: 50 })

    expect(clip.currentTime).toBe(3)
  })

  /* Scrubbing and framing are separate acts. A tap that dragged the nearest
     boundary with it would destroy the loop every time the dancer looked
     somewhere else in the clip. */
  it('leaves both boundaries where they were', () => {
    aReadyClip({ seconds: 12 })

    fireEvent.pointerDown(aLaidOutTrack(), { pointerId: 1, clientX: 50 })

    expect(screen.getByRole('slider', { name: 'Loop start' })).toHaveAttribute(
      'aria-valuenow',
      '0',
    )
    expect(screen.getByRole('slider', { name: 'Loop end' })).toHaveAttribute(
      'aria-valuenow',
      '12',
    )
  })

  /* A paused clip schedules no frame, so nothing would otherwise notice the
     playhead had moved and the marker would sit where the clip used to be. */
  it('moves the marker even though the clip is paused', () => {
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))

    fireEvent.loadedMetadata(playable(clipSurface(container), { seconds: 12 }))
    fireEvent.pointerDown(aLaidOutTrack(), { pointerId: 1, clientX: 150 })

    expect(container.querySelector('.loop-playhead')).toHaveStyle({ left: '75%' })
  })
})

/* The gap this story picked up at its approval gate: the mockup gives each
   handle `role="slider"` and `tabIndex={0}`, promising keyboard operation, and
   implements none — and US-01-10 is about space setting A and B, never about
   adjusting a handle that already has focus. */
/* #98, #116. ← and → scrub a tenth of a second at a time, inside the loop, so
   a move can be studied without reaching for the mouse. A scrub begun while
   the clip plays pauses it, and it plays on by itself a few seconds after the
   last step; one begun from paused stays paused. */
describe('scrubbing with the left and right arrows', () => {
  type Arrow = 'ArrowLeft' | 'ArrowRight'

  const down = (key: Arrow, { repeat = false } = {}) =>
    fireEvent.keyDown(window, { key, code: key, repeat })

  const up = (key: Arrow) => {
    fireEvent.keyUp(window, { key, code: key })
  }

  const tap = (key: Arrow) => {
    down(key)
    up(key)
  }

  const wait = (ms: number) => {
    act(() => {
      vi.advanceTimersByTime(ms)
    })
  }

  const readout = () => screen.queryByRole('status', { name: 'Readout' })

  it('steps a paused clip a tenth of a second forward and back', () => {
    const clip = aReadyClip({ seconds: 12 })
    clip.currentTime = 5

    tap('ArrowRight')

    expect(clip.currentTime).toBeCloseTo(5.1)

    tap('ArrowLeft')
    tap('ArrowLeft')

    expect(clip.currentTime).toBeCloseTo(4.9)
  })

  /* One step at once, then after a wait a step at a steady pace, on the
     player's own clock rather than the keyboard's repeat. */
  it('keeps stepping while the key is held, after a wait', () => {
    vi.useFakeTimers()
    const clip = aReadyClip({ seconds: 12 })
    clip.currentTime = 5

    down('ArrowRight')
    wait(300 + 50 - 1)
    expect(clip.currentTime).toBeCloseTo(5.1)

    wait(1)
    expect(clip.currentTime).toBeCloseTo(5.2)

    wait(50)
    expect(clip.currentTime).toBeCloseTo(5.3)

    up('ArrowRight')
    wait(1000)
    expect(clip.currentTime).toBeCloseTo(5.3)
  })

  it("takes no step for the keyboard's own repeats", () => {
    const clip = aReadyClip({ seconds: 12 })
    clip.currentTime = 5

    down('ArrowRight')
    down('ArrowRight', { repeat: true })
    down('ArrowRight', { repeat: true })

    expect(clip.currentTime).toBeCloseTo(5.1)
  })

  /* A held key steps faster than a seek lands, so each step builds on the
     last one asked for rather than on where the clip still is. */
  it('adds the steps up while a seek is still landing', () => {
    vi.useFakeTimers()
    const clip = aReadyClip({ seconds: 12 })
    clip.currentTime = 5
    const letThemLand = holdSeeks(clip)

    down('ArrowRight')
    wait(300 + 50 * 2)
    up('ArrowRight')
    letThemLand()

    expect(clip.currentTime).toBeCloseTo(5.3)
  })

  it('stops at the ends of the loop rather than leaving it', () => {
    const clip = aReadyClip({ seconds: 12 })
    clip.currentTime = 2
    fireEvent.keyDown(window, { code: 'Enter' })
    clip.currentTime = 4
    fireEvent.keyDown(window, { code: 'Enter' })

    clip.currentTime = 3.95
    tap('ArrowRight')
    tap('ArrowRight')

    expect(clip.currentTime).toBe(4)

    clip.currentTime = 2.05
    tap('ArrowLeft')
    tap('ArrowLeft')

    expect(clip.currentTime).toBe(2)
  })

  it('pauses a playing clip and steps it', async () => {
    const clip = aReadyClip({ seconds: 12 })
    await userEvent.click(clip)
    clip.currentTime = 5

    tap('ArrowRight')

    expect(clip.paused).toBe(true)
    expect(clip.currentTime).toBeCloseTo(5.1)
  })

  it('plays on by itself 3s after the last step of a scrub begun while playing', () => {
    vi.useFakeTimers()
    const clip = aReadyClip({ seconds: 12 })
    fireEvent.play(clip)

    down('ArrowRight')
    wait(1000)
    up('ArrowRight')
    wait(3000 - 1)
    expect(clip.paused).toBe(true)

    wait(1)
    expect(clip.paused).toBe(false)
  })

  it('starts the 3s over with each step', () => {
    vi.useFakeTimers()
    const clip = aReadyClip({ seconds: 12 })
    fireEvent.play(clip)

    tap('ArrowRight')
    wait(2000)
    tap('ArrowRight')
    wait(2000)
    expect(clip.paused).toBe(true)

    wait(1000)
    expect(clip.paused).toBe(false)
  })

  it('stays paused after a scrub begun from paused', () => {
    vi.useFakeTimers()
    const clip = aReadyClip({ seconds: 12 })

    tap('ArrowRight')
    wait(10_000)

    expect(clip.paused).toBe(true)
  })

  /* Space during the wait is the dancer deciding for themselves, so the wait
     is dropped: it would otherwise play a clip they had just paused again. */
  it('leaves it to space once space is pressed during the wait', () => {
    vi.useFakeTimers()
    const clip = aReadyClip({ seconds: 12 })
    fireEvent.play(clip)

    tap('ArrowRight')
    press('Space')
    expect(clip.paused).toBe(false)

    press('Space')
    wait(3000)
    expect(clip.paused).toBe(true)
  })

  it('does not play on once the clip has been played and paused another way', () => {
    vi.useFakeTimers()
    const clip = aReadyClip({ seconds: 12 })
    fireEvent.play(clip)

    tap('ArrowRight')
    fireEvent.play(clip)
    fireEvent.pause(clip)
    wait(3000)

    expect(clip.paused).toBe(true)
  })

  it('shows the time over the clip for a moment', () => {
    vi.useFakeTimers()
    const clip = aReadyClip({ seconds: 12 })
    clip.currentTime = 5

    tap('ArrowRight')
    expect(readout()).toHaveTextContent('0:05.1')

    wait(900)
    expect(readout()).not.toBeInTheDocument()
  })

  it('takes the key rather than letting it scroll the page', () => {
    aReadyClip({ seconds: 12 })

    expect(down('ArrowRight')).toBe(false)
  })

  /* The handle moves itself and seeks the clip to where it lands; a step on top
     of that would leave the playhead a tenth of a second off the boundary. */
  it('leaves the arrows to a loop handle that has focus', () => {
    const clip = aReadyClip({ seconds: 12 })

    fireEvent.keyDown(screen.getByRole('slider', { name: 'Loop start' }), {
      key: 'ArrowRight',
      code: 'ArrowRight',
    })

    expect(clip.currentTime).toBe(1)
  })

  it('leaves the arrows to the caret in the name field', () => {
    const clip = aReadyClip({ seconds: 12 })
    clip.currentTime = 5

    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Loop name' }), {
      key: 'ArrowRight',
      code: 'ArrowRight',
    })

    expect(clip.currentTime).toBe(5)
  })
})

describe('keying a focused loop boundary', () => {
  const start = () => screen.getByRole('slider', { name: 'Loop start' })
  const end = () => screen.getByRole('slider', { name: 'Loop end' })

  it('moves the boundary a second on, and seeks with it', () => {
    const clip = aReadyClip({ seconds: 12 })

    fireEvent.keyDown(start(), { key: 'ArrowRight' })

    expect(start()).toHaveAttribute('aria-valuenow', '1')
    expect(clip.currentTime).toBe(1)
  })

  it('moves it a second back, stopping at the start of the clip', () => {
    aReadyClip({ seconds: 12 })

    fireEvent.keyDown(start(), { key: 'ArrowRight' })
    fireEvent.keyDown(start(), { key: 'ArrowLeft' })
    fireEvent.keyDown(start(), { key: 'ArrowLeft' })

    expect(start()).toHaveAttribute('aria-valuenow', '0')
  })

  it('sends the boundary to the start of the clip with Home', () => {
    aReadyClip({ seconds: 12 })

    fireEvent.keyDown(start(), { key: 'ArrowRight' })
    fireEvent.keyDown(start(), { key: 'Home' })

    expect(start()).toHaveAttribute('aria-valuenow', '0')
  })

  /* Clamped by exactly what a drag is clamped by, because both go through
     `movedTo` — End asks for the end of the clip and gets as far as BR-18 allows
     rather than passing B. */
  it('sends it as far as End can reach without passing the other boundary', () => {
    aReadyClip({ seconds: 12 })

    fireEvent.keyDown(start(), { key: 'End' })

    expect(start()).toHaveAttribute('aria-valuenow', '11.8')
  })

  it('holds B off A when Home is pressed on it', () => {
    aReadyClip({ seconds: 12 })

    fireEvent.keyDown(end(), { key: 'Home' })

    expect(end()).toHaveAttribute('aria-valuenow', '0.2')
  })

  /* An arrow key on a focused element scrolls the page as well. `fireEvent`
     returns false when the handler called `preventDefault`, which is the only
     report jsdom can give of "and the page stays where it is". */
  it('does not let the page scroll out from under the handle', () => {
    aReadyClip({ seconds: 12 })

    expect(fireEvent.keyDown(start(), { key: 'ArrowRight' })).toBe(false)
  })

  it('leaves the loop alone for a key it has no use for', () => {
    aReadyClip({ seconds: 12 })

    fireEvent.keyDown(start(), { key: 'a' })

    expect(start()).toHaveAttribute('aria-valuenow', '0')
  })
})

describe('nudging the playhead', () => {
  const seekControls = () =>
    within(screen.getByRole('toolbar', { name: 'Seek and speed' }))
      .getAllByRole('button')
      .map((control) => control.getAttribute('aria-label'))

  /* A leading slice rather than the whole row, because US-01-09's speed stepper
     shares this toolbar and sits to the right of the seek pair — the mockup's
     arrangement, and the reason the row is `justify-between`. Asserting the
     slice says where the pair is as well as that it is there. */
  it('offers a second back and a second on, ahead of the speed stepper', () => {
    aReadyClip({ seconds: 12 })

    expect(seekControls().slice(0, 2)).toEqual([
      'Back 1 second',
      'Forward 1 second',
    ])
  })

  it('offers nothing to nudge until there is a clip to nudge through', () => {
    renderPlayer(getClip({ src: '/wave-practice.mp4' }))

    expect(
      within(screen.getByRole('toolbar', { name: 'Seek and speed' })).queryByRole(
        'button',
      ),
    ).not.toBeInTheDocument()
  })

  it('moves the clip on by a second', async () => {
    const clip = aReadyClip({ seconds: 12 })
    clip.currentTime = 4

    await userEvent.click(screen.getByRole('button', { name: 'Forward 1 second' }))

    expect(clip.currentTime).toBe(5)
  })

  it('moves the clip back by a second', async () => {
    const clip = aReadyClip({ seconds: 12 })
    clip.currentTime = 4

    await userEvent.click(screen.getByRole('button', { name: 'Back 1 second' }))

    expect(clip.currentTime).toBe(3)
  })

  it('stops at the end of the clip rather than running past it', async () => {
    const clip = aReadyClip({ seconds: 12 })
    clip.currentTime = 11.5

    await userEvent.click(screen.getByRole('button', { name: 'Forward 1 second' }))

    expect(clip.currentTime).toBe(12)
  })

  it('stops at the start of the clip rather than going behind it', async () => {
    const clip = aReadyClip({ seconds: 12 })
    clip.currentTime = 0.4

    await userEvent.click(screen.getByRole('button', { name: 'Back 1 second' }))

    expect(clip.currentTime).toBe(0)
  })

  /* The nudge is for looking around inside the clip, not for reframing it. */
  it('leaves the loop where it is', async () => {
    aReadyClip({ seconds: 12 })

    await userEvent.click(screen.getByRole('button', { name: 'Forward 1 second' }))

    expect(screen.getByRole('slider', { name: 'Loop start' })).toHaveAttribute(
      'aria-valuenow',
      '0',
    )
  })
})

/* Fired at the window rather than at a control, because that is where the handler
   listens: the point of a shortcut is that nothing has to be focused first. */
const press = (code: string) => fireEvent.keyDown(window, { code })

const boundary = (handle: 'Loop start' | 'Loop end') =>
  screen.getByRole('slider', { name: handle })

/* UC-01 steps 9–10. The section gets marked while it goes past, which is the whole
   reason the keyboard is here — aiming at a handle means stopping to aim. */
describe('setting the loop points with enter', () => {
  it('sets A wherever the clip has got to', () => {
    const clip = aReadyClip({ seconds: 12 })
    clip.currentTime = 6

    press('Enter')

    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '6')
  })

  /* BR-02. Setting A alone would leave B behind the playhead and the loop
     invalid, so B goes to the end of the clip and what is on screen stays
     something the dancer could press play on. */
  it('parks B at the end of the clip so what is on screen is still a loop', () => {
    const clip = aReadyClip({ seconds: 12 })
    aLaidOutTrack()
    dragTo(boundary('Loop end'), 100)
    clip.currentTime = 9

    press('Enter')

    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '12')
  })

  /* The pair of presses the story exists for: one as the phrase starts, one as it
     ends, and the section is framed without the clip ever being stopped. */
  it('sets B on the next press, so two presses frame the section', () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 6
    press('Enter')
    clip.currentTime = 9
    press('Enter')

    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '6')
    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '9')
  })

  /* BR-03: presses cycle A, B, A… so the dancer can reframe from wherever they
     are without reaching for anything. */
  it('comes round to A on the press after that', () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 6
    press('Enter')
    clip.currentTime = 9
    press('Enter')
    clip.currentTime = 3
    press('Enter')

    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '3')
  })

  /* BR-18, through the same `movedTo` the drag uses. A press that lands B on top
     of A would leave a loop with nothing in it. */
  it('keeps B off A by the minimum loop', () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 6
    press('Enter')
    clip.currentTime = 6.05
    press('Enter')

    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '6.2')
  })

  /* Enter is the activation key of whatever button was last touched, and the
     dancer has almost certainly just touched one. Marking a section would
     otherwise start the loop over as well. `fireEvent` reports whether the
     default survived. */
  it('takes the key rather than letting it press a button', () => {
    aReadyClip({ seconds: 12 })

    expect(fireEvent.keyDown(window, { code: 'Enter' })).toBe(false)
  })
})

/* #116. Space plays and pauses, as it does in every other video player; Enter
   frames the loop, which space did before. */
describe('playing and pausing with space', () => {
  it('plays a paused clip', () => {
    const clip = aReadyClip({ seconds: 12 })

    press('Space')

    expect(clip.paused).toBe(false)
  })

  it('pauses a playing one', async () => {
    const clip = aReadyClip({ seconds: 12 })
    await userEvent.click(clip)

    press('Space')

    expect(clip.paused).toBe(true)
  })

  it('leaves the loop where it is', () => {
    const clip = aReadyClip({ seconds: 12 })
    clip.currentTime = 6

    press('Space')

    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '0')
  })

  /* Space scrolls the page, and presses whatever button was last touched,
     which would play the clip and then stop it again. */
  it('takes the key rather than letting it scroll the page or press a button', () => {
    aReadyClip({ seconds: 12 })

    expect(fireEvent.keyDown(window, { code: 'Space' })).toBe(false)
  })

  it('plays once however long the key is held', () => {
    const clip = aReadyClip({ seconds: 12 })

    press('Space')
    fireEvent.keyDown(window, { code: 'Space', repeat: true })

    expect(clip.paused).toBe(false)
  })

  it('leaves the clip alone when space is typed into a field', () => {
    const clip = aReadyClip({ seconds: 12 })

    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Loop name' }), {
      code: 'Space',
    })

    expect(clip.paused).toBe(true)
  })
})

/* UC-01 alternate flow 11a. Enter and the handles are two ways into one state,
   not two states — so a dancer who marks A and then decides to place B by hand
   finds enter armed for A again, rather than for a B they have already set. */
describe('finishing a half-set loop by hand', () => {
  it('re-arms enter for A when B is dragged into place', () => {
    const clip = aReadyClip({ seconds: 12 })
    aLaidOutTrack()

    clip.currentTime = 6
    press('Enter')
    dragTo(boundary('Loop end'), 150)
    clip.currentTime = 3
    press('Enter')

    /* A at 3 is the whole of it: had enter still been armed for B it would have
       tried to put B at 3, where BR-18's floor would have held it at 6.2 and left
       A where it was. */
    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '3')
  })

  /* The arrow keys reach the same boundary by the same route, and BR-03 makes
     the ways of setting the points one state — so nudging B finishes the loop
     exactly as dragging it does. */
  it('re-arms enter for A when B is moved with its arrow keys', () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 6
    press('Enter')
    fireEvent.keyDown(boundary('Loop end'), { key: 'ArrowLeft' })
    clip.currentTime = 3
    press('Enter')

    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '3')
  })

  /* Only B finishes a loop. A is already set — that is what made the loop
     half-set — so moving it leaves enter waiting for the B it is still missing. */
  it('leaves enter armed for B when A is the handle that moved', () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 6
    press('Enter')
    fireEvent.keyDown(boundary('Loop start'), { key: 'ArrowLeft' })
    clip.currentTime = 9
    press('Enter')

    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '9')
  })
})

/* UC-01 step 16 and alternate flow 16a. `f` is the key YouTube already trained
   into the hand, and Escape is the way out of everything else that fills a
   screen. */
describe('isolating the video from the keyboard', () => {
  const isolated = () =>
    screen.queryByRole('button', { name: 'Leave the isolated view' }) !== null

  it('isolates the video when f is pressed', () => {
    aReadyClip({ seconds: 12 })

    press('KeyF')

    expect(isolated()).toBe(true)
  })

  it('gives the controls back when f is pressed again', () => {
    aReadyClip({ seconds: 12 })

    press('KeyF')
    press('KeyF')

    expect(isolated()).toBe(false)
  })

  it('leaves the isolated view when Escape is pressed', () => {
    aReadyClip({ seconds: 12 })

    press('KeyF')
    press('Escape')

    expect(isolated()).toBe(false)
  })

  /* A clip that will not decode has nothing to isolate and no position to mark,
     so nothing is bound on it — the same gate that keeps enter off it. Without
     that, `f` would black out a screen whose only content is the sentence saying
     the clip could not be played. */
  it('does nothing on a clip that will not decode', () => {
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))

    fireEvent.error(clipSurface(container))
    press('KeyF')

    expect(isolated()).toBe(false)
  })
})

/* #128. Escape undoes a mistimed enter: the whole clip framed again and enter
   armed for A, so the loop starts again from A without reaching for the
   slider. In zen mode it only leaves it, as it always has. */
describe('starting the loop again with escape', () => {
  const hint = () => screen.getByRole('note', { name: 'Keyboard shortcuts' })

  it('frames the whole clip again, with enter armed for A', () => {
    const clip = aReadyClip({ seconds: 12 })
    clip.currentTime = 2
    press('Enter')
    clip.currentTime = 5
    press('Enter')

    press('Escape')

    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '0')
    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '12')
    expect(hint()).toHaveTextContent(/enter\s+sets\s+A/i)
  })

  it('lets go of a loop half set', () => {
    const clip = aReadyClip({ seconds: 12 })
    clip.currentTime = 6
    press('Enter')

    press('Escape')

    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '0')
    expect(hint()).toHaveTextContent(/enter\s+sets\s+A/i)
  })

  /* Left open, the next save would write the whole clip over it */
  it('lets go of the saved loop that was open, so the next save is a new one', async () => {
    aReadyClip({ seconds: 24, ...withSections(theOpening) })
    await userEvent.click(savedLoop('the opening'))
    expect(updateControl()).toBeInTheDocument()

    press('Escape')

    expect(saveControl()).toBeInTheDocument()
  })

  it('leaves the playhead where it is', () => {
    const clip = aReadyClip({ seconds: 12 })
    clip.currentTime = 2
    press('Enter')
    clip.currentTime = 5

    press('Escape')

    expect(clip.currentTime).toBe(5)
  })

  it('only leaves zen mode when the clip is isolated, and keeps the loop', () => {
    const clip = aReadyClip({ seconds: 12 })
    clip.currentTime = 2
    press('Enter')
    clip.currentTime = 5
    press('Enter')
    press('KeyF')

    press('Escape')

    expect(
      screen.queryByRole('button', { name: 'Leave the isolated view' }),
    ).not.toBeInTheDocument()
    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '2')
    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '5')
  })

  it('starts the Loop Finder\'s count again', () => {
    aWindow({ wide: true })
    const clip = aReadyClip({ seconds: 12 })
    fireEvent.click(screen.getByRole('button', { name: 'Loop Finder' }))
    clip.currentTime = 2
    press('Enter')

    press('Escape')

    expect(document.querySelectorAll('.loop-mark')).toHaveLength(0)
    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '0')
    expect(screen.getByRole('group', { name: 'Loop Finder' })).toBeInTheDocument()
  })
})

/* BR-05 and UC-01 alternate flow *a. Every shortcut here is a key a text field
   has a use for, so a caret in a text field turns each of them into
   something the dancer meant to type — otherwise a loop could not be named
   "space fix" without reframing the clip.

   The field is stood up here rather than found on screen: the player has none of
   its own until US-01-11 adds the loop-name field. It is a fair stand-in, because
   the rule the handler applies is about what the key landed on, not about where in
   the page that thing sits. */
describe('typing rather than pressing a shortcut', () => {
  const typeInAField = (code: string) => {
    const field = document.body.appendChild(document.createElement('input'))
    const survived = fireEvent.keyDown(field, { code })

    field.remove()

    return survived
  }

  it('leaves the loop alone when enter is typed', () => {
    const clip = aReadyClip({ seconds: 12 })
    clip.currentTime = 6

    typeInAField('Enter')

    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '0')
  })

  it('leaves the video where it is when f is typed', () => {
    aReadyClip({ seconds: 12 })

    typeInAField('KeyF')

    expect(
      screen.queryByRole('button', { name: 'Leave the isolated view' }),
    ).toBeNull()
  })

  /* The other half of the criterion, and the half firing nothing does not buy:
     a handler that stood down but still took the key would leave the field
     empty however carefully it did nothing else. The default has to survive for
     the character to arrive, which is what makes a loop nameable "space fix".

     Pinned here rather than left to the shape of the handler, because US-01-11
     binds `s` under the same gate and is the story most able to move a
     `preventDefault` above it. */
  it('lets the character reach the field it was typed into', () => {
    aReadyClip({ seconds: 12 })

    expect(typeInAField('Space')).toBe(true)
  })
})

/* None of the above is discoverable, and the point that enter will set next is
   not something the dancer can read off the screen any other way — two presses in
   and a glance away, and which one is coming is a guess. */
describe('the hint line', () => {
  const hint = () => screen.getByRole('note', { name: 'Keyboard shortcuts' })

  it('names the keys the player answers to', () => {
    aReadyClip({ seconds: 12 })

    expect(hint()).toHaveTextContent(/enter/i)
    expect(hint()).toHaveTextContent(/f\s+toggles zen mode/i)
  })

  it('says enter will set A before anything has been marked', () => {
    aReadyClip({ seconds: 12 })

    expect(hint()).toHaveTextContent(/enter\s+sets\s+A/i)
  })

  it('says enter will set B once A is marked', () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 6
    press('Enter')

    expect(hint()).toHaveTextContent(/enter\s+sets\s+B/i)
  })

  /* The keys do nothing on a clip that will not decode, so the line that offers
     them says nothing either — the region stays where it is, because the five the
     player reserves are what zen mode hides and gives back (BR-08). */
  it('offers nothing on a clip that will not decode', () => {
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))

    fireEvent.error(clipSurface(container))

    expect(hint()).toBeEmptyDOMElement()
  })
})

/* A key held rather than tapped repeats at the operating system's rate, and every
   repeat arrives as another keydown. Marking a section is one act however long the
   thumb stays down — left alone, a held enter would flicker A and B against each
   other tens of times a second and land wherever the release happened to fall. */
describe('a shortcut key held down', () => {
  it('sets one loop point rather than one per repeat', () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 6
    press('Enter')
    clip.currentTime = 9
    fireEvent.keyDown(window, { code: 'Enter', repeat: true })

    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '12')
  })

  it('leaves the video alone when f repeats', () => {
    aReadyClip({ seconds: 12 })

    fireEvent.keyDown(window, { code: 'KeyF', repeat: true })

    expect(
      screen.queryByRole('button', { name: 'Leave the isolated view' }),
    ).toBeNull()
  })
})

/* UC-01 steps 17–22, and the last of the five regions US-01-05 reserved. The
   panel is where a clip's four seconds stop being framed and start being kept. */
const panel = () => within(screen.getByRole('region', { name: 'Saved loops' }))

const nameField = () => panel().getByRole('textbox', { name: 'Loop name' })

const saveControl = () => panel().getByRole('button', { name: 'Save' })

/* #30. The same control, saying which of the two writes it would make. They are
   asked for by their names rather than by position, so a test that expects an
   Update and gets a Save fails on the control not being there at all. */
const updateControl = () => panel().getByRole('button', { name: 'Update' })

const saveAsNewControl = () =>
  panel().getByRole('button', { name: 'Save as new' })

describe('the saved loops panel', () => {
  it('names itself, so the region is more than a box', () => {
    aReadyClip({ seconds: 12 })

    expect(panel().getByRole('heading')).toHaveTextContent(/saved loops/i)
  })

  it('offers a name to type and a way to save it', () => {
    aReadyClip({ seconds: 12 })

    expect(nameField()).toBeInTheDocument()
    expect(saveControl()).toBeInTheDocument()
  })

  /* BR-10: naming is optional, so the field says what the loop would be called
     if the dancer types nothing at all. */
  it('offers a name rather than leaving the field blank', () => {
    aReadyClip({ seconds: 12 })

    expect(nameField()).toHaveAttribute('placeholder', 'Loop 1')
  })

  /* #61. No hint line under the field: with nothing saved, the list is
     empty, and the field and Save say what to do. */
  it('lists nothing until a loop is saved', () => {
    aReadyClip({ seconds: 12 })

    expect(panel().queryAllByRole('listitem')).toHaveLength(0)
  })

  /* Gated exactly as the transport, the slider and the stepper already are. A
     clip that will not decode has no loop to keep, and a Save button over it
     would be the dead control US-01-07 refused to draw. The heading stays,
     because the five regions are hidden and given back rather than built and
     torn down (BR-08). */
  it('offers nothing to save on a clip that will not decode', () => {
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))

    fireEvent.error(clipSurface(container))

    expect(panel().getByRole('heading')).toHaveTextContent(/saved loops/i)
    expect(panel().queryByRole('textbox')).toBeNull()
    expect(panel().queryByRole('button')).toBeNull()
  })
})

/* What each entry says, read off the control that recalls it rather than off the
   row — the row also holds the × that removes it, and a list of loops is not the
   place to be asserting on that glyph. */
const savedEntries = () =>
  panel()
    .queryAllByRole('listitem')
    .flatMap((entry) => within(entry).queryAllByRole('button').slice(0, 1))
    .map((recall) => recall.textContent?.trim())

/* UC-01 steps 18–19. BR-09: what gets kept is the name, A, B *and* the speed —
   the tempo is part of the loop rather than a setting that happens to be on. */
describe('saving a loop', () => {
  it('keeps it under the name that was offered, when none was typed', async () => {
    aReadyClip({ seconds: 12 })

    await userEvent.click(saveControl())

    expect(savedEntries()).toEqual(['Loop 10:00 - 0:12 · 1x'])
  })

  it('keeps it under the name the dancer typed', async () => {
    aReadyClip({ seconds: 12 })

    await userEvent.type(nameField(), 'chasse')
    await userEvent.click(saveControl())

    expect(savedEntries()).toEqual(['chasse0:00 - 0:12 · 1x'])
  })

  it('keeps the section actually framed, not the whole clip', async () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 3
    press('Enter')
    clip.currentTime = 7
    press('Enter')
    await userEvent.click(saveControl())

    expect(savedEntries()).toEqual(['Loop 10:03 - 0:07 · 1x'])
  })

  it('keeps the tempo it was learned at, not the one it opened at', async () => {
    aReadyClip({ seconds: 12 })

    await userEvent.click(screen.getByRole('button', { name: 'Much slower' }))
    await userEvent.click(saveControl())

    expect(savedEntries()).toEqual(['Loop 10:00 - 0:12 · 0.9x'])
  })

  it('empties the field, ready for the next one', async () => {
    aReadyClip({ seconds: 12 })

    await userEvent.type(nameField(), 'chasse')
    await userEvent.click(saveControl())

    expect(nameField()).toHaveValue('')
  })

  /* BR-10 again: the offered name is what an empty field means, and a field
     holding only spaces is empty in every sense the dancer intends. */
  it('takes the offered name when the field holds only spaces', async () => {
    aReadyClip({ seconds: 12 })

    await userEvent.type(nameField(), '   ')
    await userEvent.click(saveControl())

    expect(savedEntries()).toEqual(['Loop 10:00 - 0:12 · 1x'])
  })
})

/* #71. Since #30 the loop just written had been left open, so the next Save
   wrote over it — and a dancer who framed the next section and pressed Save, as
   they always had, lost the one they had just kept. Every write now hands the
   player back the way a clip opens: the whole clip framed, nothing open, nothing
   typed. Correcting a loop starts from clicking it in the list. */
describe('after a loop is written', () => {
  it('keeps the next section saved as a second loop, not over the first', async () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 3
    press('Enter')
    clip.currentTime = 7
    press('Enter')
    await userEvent.click(saveControl())
    clip.currentTime = 8
    press('Enter')
    clip.currentTime = 11
    press('Enter')
    await userEvent.click(saveControl())

    expect(savedEntries()).toEqual([
      'Loop 10:03 - 0:07 · 1x',
      'Loop 20:08 - 0:11 · 1x',
    ])
  })

  it('offers Save again, with nothing to update', async () => {
    aReadyClip({ seconds: 12 })

    await userEvent.click(saveControl())

    expect(saveControl()).toBeInTheDocument()
    expect(panel().queryByRole('button', { name: 'Update' })).toBeNull()
    expect(panel().queryByRole('button', { name: 'Save as new' })).toBeNull()
  })

  it('frames the whole clip again', async () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 3
    press('Enter')
    clip.currentTime = 7
    press('Enter')
    await userEvent.click(saveControl())

    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '0')
    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '12')
  })

  it('leaves no loop marked as the one a save writes to', async () => {
    aReadyClip({ seconds: 12 })

    await userEvent.click(saveControl())

    expect(markedEntries()).toEqual([])
  })

  /* BR-10: with nothing open, an empty field means the next number going. */
  it('offers the next number going', async () => {
    aReadyClip({ seconds: 12 })

    await userEvent.click(saveControl())

    expect(nameField()).toHaveAttribute('placeholder', 'Loop 2')
  })

  /* Only the loop goes back. The tempo is the dancer's, and the next section
     is usually learned at the one the last was. */
  it('leaves the tempo where it was', async () => {
    aReadyClip({ seconds: 12 })

    await userEvent.click(screen.getByRole('button', { name: 'Much slower' }))
    await userEvent.click(saveControl())

    expect(speedShown()).toBe('0.9')
  })

  it('does the same after an update', async () => {
    await aLoopSavedAndOpened()

    fireEvent.keyDown(boundary('Loop end'), { key: 'ArrowLeft' })
    await userEvent.click(updateControl())

    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '12')
    expect(markedEntries()).toEqual([])
    expect(saveControl()).toBeInTheDocument()
  })

  it('does the same after Save as new', async () => {
    await aLoopSavedAndOpened()

    fireEvent.keyDown(boundary('Loop end'), { key: 'ArrowLeft' })
    await userEvent.click(saveAsNewControl())

    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '12')
    expect(markedEntries()).toEqual([])
    expect(saveControl()).toBeInTheDocument()
  })
})

/* A preview of the entry that a Save would add, in the same words it will read
   in — so the dancer confirms what they framed before it joins the list rather
   than after. */
describe('the line beneath the name field', () => {
  it('says what a save would keep', () => {
    aReadyClip({ seconds: 12 })

    expect(panel().getByText(/^saves 0:00 - 0:12 · 1x$/)).toBeInTheDocument()
  })

  it('follows the loop as it is framed', () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 3
    press('Enter')
    clip.currentTime = 7
    press('Enter')

    expect(panel().getByText(/^saves 0:03 - 0:07 · 1x$/)).toBeInTheDocument()
  })

  it('follows the tempo as it is slowed', async () => {
    aReadyClip({ seconds: 12 })

    await userEvent.click(screen.getByRole('button', { name: 'Much slower' }))

    expect(panel().getByText(/^saves 0:00 - 0:12 · 0.9x$/)).toBeInTheDocument()
  })

  /* #30. Once there is an entry to write over, the line has to say which one —
     the field above may already be showing a different name, and the loop about
     to be overwritten is the fact the dancer needs in order not to lose it. By
     its **stored** name for exactly that reason. */
  it('names the loop an update would write over', async () => {
    aReadyClip({ seconds: 12 })

    await userEvent.type(nameField(), 'chasse')
    await userEvent.click(saveControl())
    await userEvent.click(savedLoop('chasse'))
    fireEvent.keyDown(boundary('Loop end'), { key: 'ArrowLeft' })

    expect(
      panel().getByText(/^updates chasse to 0:00 - 0:11 · 1x$/),
    ).toBeInTheDocument()
  })

  it('goes on naming it by the name it is stored under while it is renamed', async () => {
    aReadyClip({ seconds: 12 })

    await userEvent.type(nameField(), 'chasse')
    await userEvent.click(saveControl())
    await userEvent.click(savedLoop('chasse'))
    await userEvent.type(nameField(), 'the hard bit')

    expect(
      panel().getByText(/^updates chasse to 0:00 - 0:12 · 1x$/),
    ).toBeInTheDocument()
  })
})

/* BR-04. Between enter setting A and enter setting B, B is still parked at the
   end of the clip — so a save would keep something nobody chose. The refusal is
   one guard read by every route in, which is why the button being disabled and
   the key doing nothing can never disagree. */
describe('a half-set loop', () => {
  it('refuses to be saved', () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 3
    press('Enter')

    expect(saveControl()).toBeDisabled()
  })

  it('says what is missing rather than what it would keep', () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 3
    press('Enter')

    expect(panel().getByText(/set b to finish the loop/i)).toBeInTheDocument()
    expect(panel().queryByText(/^saves /)).toBeNull()
  })

  it('can be saved again once B is set', () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 3
    press('Enter')
    clip.currentTime = 7
    press('Enter')

    expect(saveControl()).toBeEnabled()
    expect(panel().getByText(/^saves 0:03 - 0:07 · 1x$/)).toBeInTheDocument()
  })

  /* UC-01 alternate flow 11a: dragging B by hand is the other way of finishing a
     loop enter left half-set, so it lifts the refusal too. */
  it('can be saved again once B is dragged into place', () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 3
    press('Enter')
    fireEvent.keyDown(boundary('Loop end'), { key: 'ArrowLeft' })

    expect(saveControl()).toBeEnabled()
  })
})

/* An entry's accessible name is everything it says — its own name and the summary
   beneath it — so this matches the leading name rather than the whole run. The two
   are separate blocks on screen; jsdom does no layout, so nothing separates them
   here, and asserting the exact concatenation would be pinning that quirk. */
const savedLoop = (name: string) =>
  panel().getByRole('button', { name: new RegExp(`^${name}`) })

/* A loop is opened by clicking it in the list, so the cases about correcting one
   keep it and then open it that way — the whole clip, saved as `Loop 1`. */
const aLoopSavedAndOpened = async () => {
  const clip = aReadyClip({ seconds: 12 })

  await userEvent.click(saveControl())
  await userEvent.click(savedLoop('Loop 1'))

  return clip
}

const speedShown = () => screen.getByLabelText('Playback speed').textContent

/* UC-01 step 21. BR-09's other half: the speed was saved *with* the loop, so
   recalling one has to bring the tempo back or the section is unlearnable at the
   rate it was learned at. */
describe('recalling a saved loop', () => {
  const aClipWithASlowLoopSaved = async () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 3
    press('Enter')
    clip.currentTime = 7
    press('Enter')
    await userEvent.click(screen.getByRole('button', { name: 'Much slower' }))
    await userEvent.type(nameField(), 'chasse')
    await userEvent.click(saveControl())

    clip.currentTime = 0
    await userEvent.click(screen.getByRole('button', { name: 'Much faster' }))

    return clip
  }

  it('brings both boundaries back', async () => {
    await aClipWithASlowLoopSaved()

    await userEvent.click(savedLoop('chasse'))

    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '3')
    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '7')
  })

  it('brings the tempo back with them', async () => {
    await aClipWithASlowLoopSaved()

    await userEvent.click(savedLoop('chasse'))

    expect(speedShown()).toBe('0.9')
  })

  it('takes the loop back up rather than leaving it released', async () => {
    await aClipWithASlowLoopSaved()

    await userEvent.click(screen.getByRole('button', { name: 'LOOPING' }))
    await userEvent.click(savedLoop('chasse'))

    expect(
      screen.getByRole('button', { name: 'LOOPING' }),
    ).toHaveAttribute('aria-pressed', 'true')
  })

  it('puts the clip at A, ready to run the section again', async () => {
    const clip = await aClipWithASlowLoopSaved()

    await userEvent.click(savedLoop('chasse'))

    expect(clip.currentTime).toBe(3)
  })

  /* A loop recalled is a whole loop, so enter is armed for A again — otherwise
     the next press would move B on a section the dancer had just restored. */
  it('arms enter for A, not for the B it already has', async () => {
    const clip = aReadyClip({ seconds: 12 })

    await userEvent.click(saveControl())
    clip.currentTime = 5
    press('Enter')
    await userEvent.click(savedLoop('Loop 1'))

    expect(
      screen.getByRole('note', { name: 'Keyboard shortcuts' }),
    ).toHaveTextContent(/enter\s+sets\s+A/i)
  })
})

const removeControl = (name: string) =>
  panel().getByRole('button', { name: `Remove ${name}` })

/* UC-01 step 22. The two controls sit side by side on one row, and the dancer is
   reaching for them with a thumb — so removing has to be its own target, not a
   corner of the one that recalls. */
describe('removing a saved loop', () => {
  /* Three presses of Save are three loops (#71). */
  const threeSaved = async () => {
    aReadyClip({ seconds: 12 })

    await userEvent.click(saveControl())
    await userEvent.click(saveControl())
    await userEvent.click(saveControl())
  }

  it('takes it out of the list', async () => {
    await threeSaved()

    await userEvent.click(removeControl('Loop 2'))

    expect(savedEntries()).toEqual([
      'Loop 10:00 - 0:12 · 1x',
      'Loop 30:00 - 0:12 · 1x',
    ])
  })

  it('frees the number for the next loop saved', async () => {
    await threeSaved()

    await userEvent.click(removeControl('Loop 1'))

    expect(nameField()).toHaveAttribute('placeholder', 'Loop 1')
  })

  it('is a target of its own, so tapping the loop cannot remove it', async () => {
    await threeSaved()

    await userEvent.click(savedLoop('Loop 2'))

    expect(savedEntries()).toHaveLength(3)
  })

  it('does not recall the loop it removes', async () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 3
    press('Enter')
    clip.currentTime = 7
    press('Enter')
    await userEvent.click(saveControl())

    await userEvent.click(removeControl('Loop 1'))

    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '12')
  })

  it('lists nothing once the last one is gone', async () => {
    aReadyClip({ seconds: 12 })

    await userEvent.click(saveControl())
    await userEvent.click(removeControl('Loop 1'))

    expect(panel().queryAllByRole('listitem')).toHaveLength(0)
  })
})

const markedEntries = () =>
  panel()
    .queryAllByRole('listitem')
    .flatMap((entry) => within(entry).queryAllByRole('button').slice(0, 1))
    .filter((recall) => recall.getAttribute('aria-current') === 'true')
    .map((recall) => recall.textContent?.trim())

/* UC-01 step 20. With half a dozen loops on one clip, the list says which of them
   the player is set to — otherwise the dancer is reading times off the slider and
   matching them by eye.

   **Marked by id since #30**, which reverses US-01-11's approval gate. The mark's
   job is to name the entry the next save lands on, and value equality let go of
   that at exactly the moment it mattered: drag A back half a second and the app
   had forgotten which loop was being corrected. */
describe('the loop the player is set to', () => {
  /* Opened from the list, and only from there (#71): a save leaves nothing
     marked, which the cases after a write pin. */
  it('is marked once it is opened from the list', async () => {
    aReadyClip({ seconds: 12 })

    await userEvent.click(saveControl())
    await userEvent.click(saveControl())
    await userEvent.click(savedLoop('Loop 1'))

    expect(markedEntries()).toEqual(['Loop 10:00 - 0:12 · 1x'])
  })

  it('stays marked while the loop is reframed, because that is what an update writes to', async () => {
    await aLoopSavedAndOpened()

    fireEvent.keyDown(boundary('Loop end'), { key: 'ArrowLeft' })

    expect(markedEntries()).toEqual(['Loop 10:00 - 0:12 · 1x'])
  })

  it('stays marked while the tempo changes', async () => {
    await aLoopSavedAndOpened()

    await userEvent.click(screen.getByRole('button', { name: 'Much slower' }))

    expect(markedEntries()).toEqual(['Loop 10:00 - 0:12 · 1x'])
  })

  it('moves to the next loop opened, and off the one before', async () => {
    aReadyClip({ seconds: 12 })

    await userEvent.click(saveControl())
    await userEvent.click(saveControl())
    await userEvent.click(savedLoop('Loop 1'))
    await userEvent.click(savedLoop('Loop 2'))

    expect(markedEntries()).toEqual(['Loop 20:00 - 0:12 · 1x'])
  })

  /* Looked up rather than held, so the mark cannot outlive the entry — and the
     panel goes back to adding, which is what the Save label says. Held, the
     next press would write to an id that is gone, which writes nothing. */
  it('stops being the one a save writes to once that loop is removed', async () => {
    await aLoopSavedAndOpened()

    await userEvent.click(removeControl('Loop 1'))
    await userEvent.click(saveControl())

    expect(savedEntries()).toEqual(['Loop 10:00 - 0:12 · 1x'])
  })
})

/* #30, and the whole of it: the loop you opened is the loop you correct. A
   dancer fixing a section that starts half a second late was getting a second
   entry for it instead — and with no rename and no reorder in the panel, a few
   of those is how the list stops being usable. */
describe('correcting the loop the player is set to', () => {
  const aSavedLoopReframed = async () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 3
    press('Enter')
    clip.currentTime = 7
    press('Enter')
    await userEvent.type(nameField(), 'chasse')
    await userEvent.click(saveControl())
    await userEvent.click(savedLoop('chasse'))

    fireEvent.keyDown(boundary('Loop start'), { key: 'ArrowLeft' })

    return clip
  }

  it('offers to update rather than to save', async () => {
    await aSavedLoopReframed()

    expect(updateControl()).toBeInTheDocument()
    expect(panel().queryByRole('button', { name: 'Save' })).toBeNull()
  })

  it('writes the new boundaries over the entry that was there', async () => {
    await aSavedLoopReframed()

    await userEvent.click(updateControl())

    expect(savedEntries()).toEqual(['chasse0:02 - 0:07 · 1x'])
  })

  it('writes the new tempo over it too, because the tempo is part of the loop', async () => {
    await aSavedLoopReframed()

    await userEvent.click(screen.getByRole('button', { name: 'Much slower' }))
    await userEvent.click(updateControl())

    expect(savedEntries()).toEqual(['chasse0:02 - 0:07 · 0.9x'])
  })

  /* The rename US-01-11 listed as an open question and never had: the field is
     already the name of the loop being written, so typing in it renames. */
  it('renames it when a different name is typed', async () => {
    await aSavedLoopReframed()

    await userEvent.type(nameField(), 'the hard bit')
    await userEvent.click(updateControl())

    expect(savedEntries()).toEqual(['the hard bit0:02 - 0:07 · 1x'])
  })

  it('keeps the name it had when the field is left empty', async () => {
    await aSavedLoopReframed()

    await userEvent.click(updateControl())

    expect(savedEntries()).toEqual(['chasse0:02 - 0:07 · 1x'])
  })

  /* In the file, which is what the replacement is about: the entry is written
     over rather than removed and re-added. What the panel *shows* has been start
     order since #28, so a correction that moves A moves the row with it — by
     that rule rather than as a side effect of this one. */
  it('leaves it where it was rather than sending it to the end', async () => {
    aReadyClip({ seconds: 12 })

    await userEvent.click(saveControl())
    await userEvent.click(saveControl())
    await userEvent.click(savedLoop('Loop 1'))
    fireEvent.keyDown(boundary('Loop end'), { key: 'ArrowLeft' })
    await userEvent.click(updateControl())

    expect(savedEntries()).toEqual([
      'Loop 10:00 - 0:11 · 1x',
      'Loop 20:00 - 0:12 · 1x',
    ])
  })

  it('goes back to saving once the loop being corrected is removed', async () => {
    await aSavedLoopReframed()

    await userEvent.click(removeControl('chasse'))

    expect(saveControl()).toBeInTheDocument()
    expect(panel().queryByRole('button', { name: 'Update' })).toBeNull()
  })

  /* BR-04's guard is single across every route in, and an update is a fourth
     route rather than an exception to it. */
  it('is refused on a half-set loop, exactly as a save is', async () => {
    const clip = await aSavedLoopReframed()

    clip.currentTime = 5
    press('Enter')

    expect(updateControl()).toBeDisabled()
  })
})

/* The way out. Opening a loop and then wanting a *second* one out of the same
   stretch of clip is a real move — it is just the rarer one, so it gets the
   smaller control rather than the default. */
describe('saving a new loop while one is open', () => {
  it('adds one rather than writing over the open one', async () => {
    await aLoopSavedAndOpened()

    fireEvent.keyDown(boundary('Loop end'), { key: 'ArrowLeft' })
    await userEvent.click(saveAsNewControl())

    expect(savedEntries()).toEqual([
      'Loop 10:00 - 0:12 · 1x',
      'Loop 20:00 - 0:11 · 1x',
    ])
  })

  it('takes the next number going, rather than the open loop’s name', async () => {
    await aLoopSavedAndOpened()

    await userEvent.click(saveAsNewControl())

    expect(savedEntries()).toEqual([
      'Loop 10:00 - 0:12 · 1x',
      'Loop 20:00 - 0:12 · 1x',
    ])
  })

  it('is not offered before there is a loop to write over', () => {
    aReadyClip({ seconds: 12 })

    expect(panel().queryByRole('button', { name: 'Save as new' })).toBeNull()
  })

  it('is refused on a half-set loop, exactly as a save is', async () => {
    const clip = await aLoopSavedAndOpened()

    clip.currentTime = 5
    press('Enter')

    expect(saveAsNewControl()).toBeDisabled()
  })
})

/* An entry that no longer matches the player is the thing value equality used to
   say by dropping the mark. Said by the entry itself now, which is the more
   useful claim: not "you are elsewhere" but "this is what you would write over,
   and it has moved". */
describe('an open loop with changes not written yet', () => {
  const editedEntry = () =>
    panel().getAllByRole('listitem')[0]?.textContent ?? ''

  it('says nothing while the entry and the player agree', async () => {
    await aLoopSavedAndOpened()

    expect(editedEntry()).not.toMatch(/unsaved/i)
  })

  it('says so once a boundary moves', async () => {
    await aLoopSavedAndOpened()

    fireEvent.keyDown(boundary('Loop end'), { key: 'ArrowLeft' })

    expect(editedEntry()).toMatch(/unsaved/i)
  })

  it('says so once a different name is typed', async () => {
    await aLoopSavedAndOpened()

    await userEvent.type(nameField(), 'the hard bit')

    expect(editedEntry()).toMatch(/unsaved/i)
  })

  it('stops saying so once the update lands', async () => {
    await aLoopSavedAndOpened()

    fireEvent.keyDown(boundary('Loop end'), { key: 'ArrowLeft' })
    await userEvent.click(updateControl())

    expect(editedEntry()).not.toMatch(/unsaved/i)
  })
})

/* The shortcut moved here from US-01-10 at that story's approval gate: `s` had
   nothing to call until this panel existed. It reads the same guard the button
   does, so the two cannot disagree about what a half-set loop means (BR-04). */
describe('saving with the s key', () => {
  it('keeps the loop, as the button would', () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 3
    press('Enter')
    clip.currentTime = 7
    press('Enter')
    press('KeyS')

    expect(savedEntries()).toEqual(['Loop 10:03 - 0:07 · 1x'])
  })

  /* #71, by the route a dancer framing with enter is already on: two sections,
     two presses, two loops. */
  it('keeps the next section as a second loop on the next press', async () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 3
    press('Enter')
    clip.currentTime = 7
    press('Enter')
    press('KeyS')
    await panel().findByRole('button', { name: /^Loop 1/ })
    clip.currentTime = 8
    press('Enter')
    clip.currentTime = 11
    press('Enter')
    press('KeyS')

    expect(savedEntries()).toEqual([
      'Loop 10:03 - 0:07 · 1x',
      'Loop 20:08 - 0:11 · 1x',
    ])
  })

  it('keeps it under the name the field is showing', async () => {
    aReadyClip({ seconds: 12 })

    await userEvent.type(nameField(), 'chasse')
    await userEvent.tab()
    press('KeyS')

    expect(savedEntries()).toEqual(['chasse0:00 - 0:12 · 1x'])
  })

  it('is refused on a half-set loop, exactly as the button is', () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 3
    press('Enter')
    press('KeyS')

    expect(savedEntries()).toEqual([])
  })

  /* BR-05: with the caret in the name field, `s` is a letter the dancer is
     typing. This is the first field on the player, so it is the first time the
     rule has anything to yield to. */
  it('types rather than saves while the name is being written', async () => {
    aReadyClip({ seconds: 12 })

    await userEvent.type(nameField(), 'chasse')

    expect(savedEntries()).toEqual([])
    expect(nameField()).toHaveValue('chasse')
  })

  it('saves once however long the key is held', () => {
    aReadyClip({ seconds: 12 })

    press('KeyS')
    fireEvent.keyDown(window, { code: 'KeyS', repeat: true })

    expect(savedEntries()).toEqual(['Loop 10:00 - 0:12 · 1x'])
  })

  it('does nothing on a clip that will not decode', () => {
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))

    fireEvent.error(clipSurface(container))
    press('KeyS')

    expect(panel().queryAllByRole('listitem')).toEqual([])
  })
})

/* #30. The key follows the button rather than keeping a rule of its own — `s`
   means whichever write the control is offering, and shift is the way to the
   other one, exactly as the smaller control beside it is. */
describe('correcting and adding with the s key', () => {
  it('writes over the open loop, as the button would', async () => {
    await aLoopSavedAndOpened()

    fireEvent.keyDown(boundary('Loop end'), { key: 'ArrowLeft' })
    press('KeyS')

    expect(savedEntries()).toEqual(['Loop 10:00 - 0:11 · 1x'])
  })

  it('adds one instead when shift is held', async () => {
    await aLoopSavedAndOpened()

    fireEvent.keyDown(boundary('Loop end'), { key: 'ArrowLeft' })
    fireEvent.keyDown(window, { code: 'KeyS', shiftKey: true })

    expect(savedEntries()).toEqual([
      'Loop 10:00 - 0:12 · 1x',
      'Loop 20:00 - 0:11 · 1x',
    ])
  })

  it('is refused on a half-set loop with shift held, exactly as without it', () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 3
    press('Enter')
    fireEvent.keyDown(window, { code: 'KeyS', shiftKey: true })

    expect(savedEntries()).toEqual([])
  })
})

/* Added at this story's approval gate. BR-05 costs something for the first time
   here: with the caret in the name box, `s` is a letter — so without Enter the
   one action that needs the field is the one the shortcut cannot finish, and
   naming a loop means typing, leaving the field, then pressing the key. */
describe('saving with Enter from the name field', () => {
  it('keeps the loop without the caret leaving the field', async () => {
    aReadyClip({ seconds: 12 })

    await userEvent.type(nameField(), 'chasse{Enter}')

    expect(savedEntries()).toEqual(['chasse0:00 - 0:12 · 1x'])
    expect(nameField()).toHaveFocus()
  })

  it('takes the offered name when nothing was typed', async () => {
    aReadyClip({ seconds: 12 })

    nameField().focus()
    await userEvent.keyboard('{Enter}')

    expect(savedEntries()).toEqual(['Loop 10:00 - 0:12 · 1x'])
  })

  it('is refused on a half-set loop, exactly as the button is', async () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 3
    press('Enter')
    await userEvent.type(nameField(), 'chasse{Enter}')

    expect(savedEntries()).toEqual([])
  })

  it('saves once however long the key is held', () => {
    aReadyClip({ seconds: 12 })

    fireEvent.keyDown(nameField(), { key: 'Enter' })
    fireEvent.keyDown(nameField(), { key: 'Enter', repeat: true })

    expect(savedEntries()).toEqual(['Loop 10:00 - 0:12 · 1x'])
  })
})

/* US-01-10 built the line with two segments and said the third would arrive with
   the panel `s` saves to. This is it — and the segment says when the key will not
   work, because a hint that keeps offering a key that does nothing is worse than
   one that admits it. */
describe('the s segment of the hint line', () => {
  const hintLine = () =>
    screen.getByRole('note', { name: 'Keyboard shortcuts' })

  it('names s among the keys the player answers to', () => {
    aReadyClip({ seconds: 12 })

    expect(hintLine()).toHaveTextContent(/s\s+saves the loop/i)
  })

  it('says B must be set first while the loop is half-set', () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 3
    press('Enter')

    expect(hintLine()).toHaveTextContent(/s\s+saves once B is set/i)
  })

  it('offers the key again once B is set', () => {
    const clip = aReadyClip({ seconds: 12 })

    clip.currentTime = 3
    press('Enter')
    clip.currentTime = 7
    press('Enter')

    expect(hintLine()).toHaveTextContent(/s\s+saves the loop/i)
  })

  /* #30. The line says which write the key would make, for the same reason the
     button does — and names shift only once there is a loop for it to be an
     alternative to. */
  it('says the key updates while a loop is open', async () => {
    await aLoopSavedAndOpened()

    expect(hintLine()).toHaveTextContent(/s\s+updates it/i)
  })

  it('names shift-s as the way to a new one while a loop is open', async () => {
    await aLoopSavedAndOpened()

    expect(hintLine()).toHaveTextContent(/s\s+saves a new one/i)
  })

  it('leaves shift-s unmentioned while there is nothing to write over', () => {
    aReadyClip({ seconds: 12 })

    expect(hintLine()).not.toHaveTextContent(/saves a new one/i)
  })
})

/* US-01-15. The panel's list is no longer something the screen keeps — it is
   what Drive holds, handed down from `App`. These are the four things that
   changes on screen. */
describe('a loop on its way to Drive', () => {
  const holdOpen = () => {
    const gate = new EventTarget()

    return {
      held: new Promise<void>((resolve) => {
        gate.addEventListener('let-go', () => resolve(), { once: true })
      }),
      letGo: () => gate.dispatchEvent(new Event('let-go')),
    }
  }

  /* Two hundred milliseconds is short, and it is not nothing — a Save that
     looked inert would be pressed twice, and the second press would save the
     same section again under the next offered name. */
  it('holds the Save while the write is in flight', async () => {
    const { held, letGo } = holdOpen()

    aReadyClip({ seconds: 12, held })

    await userEvent.click(saveControl())

    expect(saveControl()).toBeDisabled()

    letGo()
    /* Save, not Update, by the time it is enabled again: the loop that has
       just landed is not left open for the next press to write over (#71). */
    await waitFor(() => {
      expect(saveControl()).toBeEnabled()
    })
  })

  /* #71. The player goes back to a fresh loop when the write lands, not when
     it is asked for — so a enter pressed while it was going is undone with
     everything else, and enter is armed for A rather than for the B of a mark
     that is no longer there. */
  it('lands on a fresh loop even if enter was pressed while it was going', async () => {
    const { held, letGo } = holdOpen()

    const clip = aReadyClip({ seconds: 12, held })

    await userEvent.click(saveControl())
    clip.currentTime = 5
    press('Enter')

    letGo()
    await waitFor(() => {
      expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '0')
    })
    expect(
      screen.getByRole('note', { name: 'Keyboard shortcuts' }),
    ).toHaveTextContent(/enter\s+sets\s+A/i)
  })

  it('refuses the s key while one is already going', async () => {
    const { held, letGo } = holdOpen()

    aReadyClip({ seconds: 12, held })

    await userEvent.click(saveControl())
    press('KeyS')

    letGo()
    await waitFor(() => {
      expect(savedEntries()).toHaveLength(1)
    })
  })

  /* The criterion the story turns on: the list means "what is in Drive", so a
     write that did not land puts nothing in it. */
  it('adds nothing to the list when the write does not land', async () => {
    aReadyClip({ seconds: 12, refuses: true })

    await userEvent.click(saveControl())

    expect(savedEntries()).toEqual([])
    expect(await screen.findByRole('alert')).toHaveTextContent(A_REFUSAL)
  })

  /* Losing the write is bad enough; losing what they called it as well would
     make the retry a re-type rather than a second press. */
  it('keeps the name that was typed, so the retry is one press', async () => {
    aReadyClip({ seconds: 12, refuses: true })

    await userEvent.type(nameField(), 'the hard bit')
    await userEvent.click(saveControl())

    expect(nameField()).toHaveValue('the hard bit')
  })

  /* And the section they framed, for the same reason (#71): only a write that
     landed hands the player back as a fresh loop. */
  it('keeps the section framed, so the retry is one press', async () => {
    const clip = aReadyClip({ seconds: 12, refuses: true })

    clip.currentTime = 3
    press('Enter')
    clip.currentTime = 7
    press('Enter')
    await userEvent.click(saveControl())

    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '3')
    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '7')
  })
})

/* #102. A visitor's first look at the app: a showcase video opens on its first
   loop, already playing, so what the app is for shows rather than having to be
   found. Once per open, and only in the showcase. */
describe('a showcase video opening', () => {
  const TWO_LOOPS = {
    ...NO_LOOPS,
    clips: {
      'shuffle-drill': [
        getLoop({ id: 'later', name: 'the turn', a: 6, b: 9 }),
        getLoop({ id: 'earlier', name: 'the basic', a: 2, b: 4, speed: 0.75 }),
      ],
    },
  }

  const opened = ({
    demo = true,
    seed = TWO_LOOPS,
    autoplayBlocked = false,
  }: {
    readonly demo?: boolean
    readonly seed?: typeof NO_LOOPS
    readonly autoplayBlocked?: boolean
  } = {}) => {
    const { container } = render(
      inASession(
        <MemoryRouter initialEntries={['/clip/shuffle-drill']}>
          <Routes>
            <Route
              path="/clip/:clipId"
              element={
                <Player
                  clip={getClip({ src: '/wave-practice.mp4' })}
                  demo={demo}
                  seed={seed}
                />
              }
            />
          </Routes>
        </MemoryRouter>,
      ),
    )
    const clip = playable(clipSurface(container), { seconds: 12 })

    /* What a browser does with a video that tries to start itself with sound
       and no tap behind it: an iPhone, or a desktop browser's autoplay rules. */
    if (autoplayBlocked) {
      clip.play = () => Promise.reject(new DOMException('blocked', 'NotAllowedError'))
    }

    fireEvent.loadedMetadata(clip)

    return clip
  }

  it('opens on its first loop, as if it had been tapped, playing from A', async () => {
    const clip = opened()

    await waitFor(() => {
      expect(clip.paused).toBe(false)
    })
    expect(clip.currentTime).toBe(2)
    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '2')
    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '4')
    expect(screen.getByLabelText('Playback speed')).toHaveTextContent('0.75')
    expect(screen.getByRole('button', { name: /^the basic/ })).toHaveAttribute(
      'aria-current',
      'true',
    )
  })

  /* Whatever the visitor does next is theirs: a save changes the loops, and
     must not send them back to the first one. */
  it('does it once, so a pause and a save afterwards are left be', async () => {
    const clip = opened()
    await waitFor(() => {
      expect(clip.paused).toBe(false)
    })
    fireEvent.pause(clip)

    await userEvent.click(screen.getByRole('button', { name: 'Save as new' }))
    await waitFor(() => {
      expect(savedEntries()).toHaveLength(3)
    })

    expect(clip.paused).toBe(true)
  })

  it('still opens the loop when the browser will not let it play by itself', async () => {
    const clip = opened({ autoplayBlocked: true })

    await waitFor(() => {
      expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '2')
    })
    expect(clip.paused).toBe(true)
  })

  it('opens as before, paused on the whole video, when it has no loops', () => {
    const clip = opened({ seed: NO_LOOPS })

    expect(clip.paused).toBe(true)
    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '12')
  })

  it('opens as before in the dancer’s own library', () => {
    const clip = opened({ demo: false })

    expect(clip.paused).toBe(true)
    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '0')
    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '12')
  })
})

describe('the loops this clip already had', () => {
  it('lists what Drive was holding for it', () => {
    aReadyClip({
      seconds: 12,
      seed: {
        ...NO_LOOPS,
        clips: {
          'shuffle-drill': [getLoop({ name: 'from the laptop', a: 3, b: 7 })],
        },
      },
    })

    expect(savedEntries()).toEqual(['from the laptop0:03 - 0:07 · 1x'])
  })

  /* One file holds every clip's loops, so the panel has to take its own and
     leave the rest — which is also what stops an orphaned clip's loops from
     showing up under something else. */
  it('leaves another clip’s loops where they are', () => {
    aReadyClip({
      seconds: 12,
      seed: {
        ...NO_LOOPS,
        clips: { 'pivot-turn': [getLoop({ name: 'not this clip' })] },
      },
    })

    expect(savedEntries()).toEqual([])
  })

  /* BR-10, settled at US-01-11's gate on exactly this ground: a monotonic
     counter would reset on reload and collide with the loops Drive gave back,
     which is why the offer is the lowest unused number instead. */
  it('offers a number the restored loops have not already taken', () => {
    aReadyClip({
      seconds: 12,
      seed: {
        ...NO_LOOPS,
        clips: { 'shuffle-drill': [getLoop({ name: 'Loop 1' })] },
      },
    })

    expect(nameField()).toHaveAttribute('placeholder', 'Loop 2')
  })
})

/* #28. Two sections of a routine kept the way a dancer drills them — the opening,
   then the answer to it — at the two tempos they were each learned at. Seeded
   rather than framed and saved four times over, because what these are about is
   what the ticks do with loops that are already there. */
const withSections = (...sections: readonly SavedLoop[]) => ({
  seed: { ...NO_LOOPS, clips: { 'shuffle-drill': sections } },
})

const theOpening = getLoop({
  id: 'opening',
  name: 'the opening',
  a: 4,
  b: 11,
  speed: 0.8,
})

const theAnswer = getLoop({
  id: 'answer',
  name: 'the answer',
  a: 11,
  b: 18,
  speed: 1,
})

const theEnding = getLoop({ id: 'ending', name: 'the ending', a: 18, b: 24 })

const aClipWithTwoSections = () =>
  aReadyClip({ seconds: 24, ...withSections(theOpening, theAnswer) })

const chainBox = (name: string) =>
  panel().getByRole('checkbox', { name: `Chain ${name}` })

/* #28. Learning a routine goes segment 1, segment 2, then 1+2 together. The third
   of those had no answer here: running two sections as one meant framing and
   keeping a third loop that duplicated both. */
describe('chaining saved loops together', () => {
  it('offers a tick box on each loop once there are two to chain', () => {
    aClipWithTwoSections()

    expect(chainBox('the opening')).toBeInTheDocument()
    expect(chainBox('the answer')).toBeInTheDocument()
  })

  /* A box on a lone loop would be a control that cannot do anything: there is
     nothing to chain it to. */
  it('offers none on the only loop a clip has', () => {
    aReadyClip({ seconds: 24, ...withSections(theOpening) })

    expect(panel().queryByRole('checkbox')).toBeNull()
  })

  it('runs from the first section’s start to the last one’s end', async () => {
    aClipWithTwoSections()

    await userEvent.click(chainBox('the opening'))
    await userEvent.click(chainBox('the answer'))

    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '4')
    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '18')
  })

  it('puts the clip at the start of the run, ready to take it from the top', async () => {
    const clip = aClipWithTwoSections()

    await userEvent.click(chainBox('the opening'))
    await userEvent.click(chainBox('the answer'))

    expect(clip.currentTime).toBe(4)
  })

  /* The point of ticking two is to run them round, so the loop is taken back up
     for the same reason recalling one does it. */
  it('takes the loop back up rather than leaving it released', async () => {
    aClipWithTwoSections()

    await userEvent.click(screen.getByRole('button', { name: 'LOOPING' }))
    await userEvent.click(chainBox('the opening'))
    await userEvent.click(chainBox('the answer'))

    expect(screen.getByRole('button', { name: 'LOOPING' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  /* BR-09: the tempo is part of the loop. A chain is one loop, so it carries one
     tempo — the one the section it opens with was learned at. */
  it('runs at the tempo the opening section was learned at', async () => {
    aClipWithTwoSections()

    await userEvent.click(chainBox('the answer'))
    await userEvent.click(chainBox('the opening'))

    expect(speedShown()).toBe('0.8')
  })

  /* The whole reason the feature exists rather than being a third Save: a chain
     is a way to play the loops already kept, not another loop to keep. */
  it('adds nothing to the list — a chain is played, not saved', async () => {
    aClipWithTwoSections()

    await userEvent.click(chainBox('the opening'))
    await userEvent.click(chainBox('the answer'))

    expect(savedEntries()).toEqual([
      'the opening0:04 - 0:11 · 0.8x',
      'the answer0:11 - 0:18 · 1x',
    ])
  })

  it('falls back to the section still ticked when one comes off', async () => {
    aClipWithTwoSections()

    await userEvent.click(chainBox('the opening'))
    await userEvent.click(chainBox('the answer'))
    await userEvent.click(chainBox('the answer'))

    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '4')
    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '11')
  })

  /* Unticking the last box is not a request to go anywhere. The dancer is
     standing in a section; taking the marks off the list must not move it. */
  it('leaves the loop where it is once the last tick comes off', async () => {
    aClipWithTwoSections()

    await userEvent.click(chainBox('the opening'))
    await userEvent.click(chainBox('the answer'))
    await userEvent.click(chainBox('the answer'))
    await userEvent.click(chainBox('the opening'))

    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '4')
    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '11')
  })

  /* Tapping a loop is a whole answer to "what am I practising now". Ticks left
     behind it would be a second answer disagreeing with the first. */
  it('clears the ticks when a loop is opened by tapping it', async () => {
    aClipWithTwoSections()

    await userEvent.click(chainBox('the opening'))
    await userEvent.click(chainBox('the answer'))
    await userEvent.click(savedLoop('the answer'))

    expect(chainBox('the opening')).not.toBeChecked()
    expect(chainBox('the answer')).not.toBeChecked()
    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '11')
  })

  /* #71. Saving the run as a loop of its own hands the player back as a fresh
     loop, and ticks left behind would claim a run it is no longer set to. */
  it('takes the ticks off once the run is saved', async () => {
    aClipWithTwoSections()

    await userEvent.click(chainBox('the opening'))
    await userEvent.click(chainBox('the answer'))
    await userEvent.click(saveControl())

    expect(chainBox('the opening')).not.toBeChecked()
    expect(chainBox('the answer')).not.toBeChecked()
  })

  it('drops the tick of a loop that is removed, and stays where it is', async () => {
    aReadyClip({
      seconds: 24,
      ...withSections(theOpening, theAnswer, theEnding),
    })

    await userEvent.click(chainBox('the opening'))
    await userEvent.click(chainBox('the answer'))
    await userEvent.click(removeControl('the answer'))

    expect(chainBox('the opening')).toBeChecked()
    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '18')
  })
})

/* #28 rests on this: ticked rows have to read down the list as one run, and they
   only can if the list runs the way the clip does. Loops arrive in the order they
   were saved, which is not that order — frame the ending first and it would sit
   above the opening forever. */
describe('the order the panel lists loops in', () => {
  it('runs the way the clip does, not the way they were saved', () => {
    aReadyClip({
      seconds: 24,
      ...withSections(theEnding, theOpening, theAnswer),
    })

    expect(savedEntries()).toEqual([
      'the opening0:04 - 0:11 · 0.8x',
      'the answer0:11 - 0:18 · 1x',
      'the ending0:18 - 0:24 · 1x',
    ])
  })
})

/* #21. Where you are in the clip, drawn on the clip — the video carried no
   position indicator at all before this, no `controls` and nothing of our own,
   so it simply played blind. */
const scrubTrack = () => document.querySelector('.scrub-track')

const scrubFill = () => document.querySelector('.scrub-fill')

const seekForward = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Forward 1 second' }))

describe('the position bar on the clip', () => {
  it('writes the elapsed and total time on the clip', () => {
    aReadyClip({ seconds: 12 })

    expect(screen.getByText('0:00 / 0:12')).toBeInTheDocument()
  })

  /* Written with `formatDuration` like every other length on this screen, rather
     than the mockup's own spelling — the player should not write a time
     differently from the tile it was opened from. */
  it('writes a longer clip the way the grid writes lengths', () => {
    aReadyClip({ seconds: 148 })

    expect(screen.getByText('0:00 / 2:28')).toBeInTheDocument()
  })

  it('fills the bar to where the playhead is', () => {
    aReadyClip({ seconds: 20 })

    seekForward()

    expect(scrubFill()).toHaveStyle({ width: '5%' })
  })

  it('says the time the playhead moved to', () => {
    aReadyClip({ seconds: 20 })

    seekForward()

    expect(screen.getByText('0:01 / 0:20')).toBeInTheDocument()
  })

  /* Gated exactly as the slider and the transport are. Before metadata there is
     no length to lay a bar out against, and a bar spanning an unknown clip would
     be inviting a drag against nothing. */
  it('draws no bar until the clip has a length', () => {
    renderPlayer(getClip({ src: '/wave-practice.mp4' }))

    expect(scrubTrack()).toBeNull()
  })

  /* The reason it rides inside the video wrapper rather than under the card:
     zen hides the whole control strip, so this is the only thing left that says
     where the clip has got to — and that is where it matters most. */
  it('stays on the clip in zen, where the control strip is not', () => {
    const { container } = renderPlayer(getClip({ src: '/wave-practice.mp4' }))

    fireEvent.loadedMetadata(playable(clipSurface(container), { seconds: 12 }))
    fireEvent.click(screen.getByRole('button', { name: 'Isolate the video' }))

    expect(scrubTrack()).toBeInTheDocument()
    expect(screen.getByText('0:00 / 0:12')).toBeVisible()
  })
})

/* The rescale, which is the whole reason this bar is not the loop slider: a
   six-second loop in a 2:28 clip is 4% of the slider's width, and the tighter the
   loop the worse it gets — backwards, because a tight loop is exactly when you
   most need to move inside it. */
const aClipLoopingPartOfIt = ({ seconds = 12, a = 2, b = 6 } = {}) => {
  const clip = aReadyClip({ seconds })

  clip.currentTime = a
  press('Enter')
  clip.currentTime = b
  press('Enter')

  return clip
}

const releaseTheLoop = () =>
  fireEvent.click(screen.getByRole('button', { name: 'LOOPING' }))

/* Space marks a boundary off the element's own `currentTime`, which React never
   hears about — so a playhead put there by hand draws at zero. These two move it
   through the controls the dancer would use, which is what makes the drawn
   position real. */
const toStartOfLoop = () =>
  fireEvent.click(screen.getByRole('button', { name: 'START' }))

describe('the position bar once a loop is armed', () => {
  it('labels its ends with the two times it spans', () => {
    aClipLoopingPartOfIt({ a: 2, b: 6 })

    expect(screen.getByText('0:02 – 0:06')).toBeInTheDocument()
  })

  /* The bar is full at B, not four-twelfths along at the end of the clip. This
     and the test below it are one assertion in two halves: the same playhead, the
     same clip, and a different reading the moment the loop stops penning it in. */
  it('fills against the loop rather than against the clip', () => {
    aClipLoopingPartOfIt({ seconds: 20, a: 4, b: 6 })

    toStartOfLoop()
    seekForward()

    expect(scrubFill()).toHaveStyle({ width: '50%' })
  })

  it('reads the same playhead against the whole clip once the loop is released', () => {
    aClipLoopingPartOfIt({ seconds: 20, a: 4, b: 6 })

    toStartOfLoop()
    seekForward()
    releaseTheLoop()

    expect(scrubFill()).toHaveStyle({ width: '25%' })
  })

  it('says nothing about a range while the loop is the whole clip', () => {
    aReadyClip({ seconds: 12 })

    expect(screen.queryByText(/–/)).toBeNull()
  })

  it('drops the range label when the loop is released', () => {
    aClipLoopingPartOfIt({ a: 2, b: 6 })

    releaseTheLoop()

    expect(screen.queryByText('0:02 – 0:06')).toBeNull()
  })
})

/* A drag reads where the pointer landed against the width of the bar, and jsdom
   lays nothing out — so the bar has to be given a size first, exactly as the loop
   track is. 200px makes every position a round number. */
const aLaidOutBar = ({ width = 200 } = {}) => {
  const bar = scrubTrack()

  if (!bar) throw new Error('The player drew no position bar')

  return laidOut(bar, { width })
}

const scrubAt = (clientX: number) =>
  fireEvent.pointerDown(aLaidOutBar(), { pointerId: 1, clientX })

describe('scrubbing the position bar', () => {
  it('seeks to where the bar was touched', () => {
    const clip = aReadyClip({ seconds: 12 })

    scrubAt(100)

    expect(clip.currentTime).toBe(6)
  })

  /* The same pixel, a different moment. Halfway along a bar spanning the whole
     12s clip is 6s; halfway along one spanning a 4-to-6 loop is 5s — which is the
     rescale doing its work through the real screen rather than in arithmetic. */
  it('seeks within the loop once the bar spans one', () => {
    const clip = aClipLoopingPartOfIt({ seconds: 20, a: 4, b: 6 })

    scrubAt(100)

    expect(clip.currentTime).toBe(5)
  })

  /* Criterion four. There is nothing clamping here — the far end of the bar *is*
     B, so a drag that carries on past it has nowhere further to go. */
  it('travels exactly the loop and no further', () => {
    const clip = aClipLoopingPartOfIt({ seconds: 20, a: 4, b: 6 })

    /* Off A first, or the assertion below is satisfied by the playhead enter
       already left at B and says nothing about the drag. */
    toStartOfLoop()
    scrubAt(900)

    expect(clip.currentTime).toBe(6)
  })

  it('follows the pointer as the drag moves', () => {
    const clip = aReadyClip({ seconds: 12 })

    fireEvent.pointerDown(aLaidOutBar(), { pointerId: 1, clientX: 50 })
    fireEvent.pointerMove(aLaidOutBar(), { pointerId: 1, clientX: 150 })

    expect(clip.currentTime).toBe(9)
  })

  /* A move with no drag behind it is a mouse passing over the bar on its way
     somewhere else. Seeking on that would make the clip jump whenever the pointer
     crossed the video. */
  it('ignores a pointer merely passing over it', () => {
    const clip = aReadyClip({ seconds: 12 })

    fireEvent.pointerMove(aLaidOutBar(), { pointerId: 1, clientX: 150 })

    expect(clip.currentTime).toBe(0)
  })

  /* The separation the loop track already keeps, kept here too: scrubbing and
     framing are different acts, and a bar that dragged a boundary along with the
     playhead would destroy the loop every time the dancer looked elsewhere. */
  it('never moves A or B', () => {
    aClipLoopingPartOfIt({ seconds: 20, a: 4, b: 6 })

    scrubAt(20)

    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '4')
    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '6')
  })

  it('draws the playhead where the drag left it', () => {
    aReadyClip({ seconds: 20 })

    scrubAt(50)

    expect(scrubFill()).toHaveStyle({ width: '25%' })
  })
})

/* The half of #19 that turned out to matter. A pointermove fires far faster than
   a seek on a ~6MB clip can land — the mockup gate measured a median of 49 ms
   against a pointer stream arriving every few milliseconds — so seeking on every
   one of them builds a queue the decoder works through late, and the clip chases
   where the finger was half a second ago.

   Dropping the intermediate positions rather than queueing them is what keeps the
   clip under the thumb. It is not a compromise on precision: a slow drag, where
   seeks land faster than the finger asks, still resolves every frame. */
describe('scrubbing faster than the seeks can land', () => {
  const dragAcross = (...positions: readonly number[]) => {
    fireEvent.pointerDown(aLaidOutBar(), { pointerId: 1, clientX: positions[0] })

    for (const clientX of positions.slice(1))
      fireEvent.pointerMove(aLaidOutBar(), { pointerId: 1, clientX })
  }

  it('holds a position back while the last seek is still in flight', () => {
    const clip = aReadyClip({ seconds: 12 })
    holdSeeks(clip)

    dragAcross(50, 150)

    expect(clip.currentTime).toBe(3)
  })

  it('seeks to the newest position once the one in flight lands', () => {
    const clip = aReadyClip({ seconds: 12 })
    const land = holdSeeks(clip)

    dragAcross(50, 150)
    land()

    expect(clip.currentTime).toBe(9)
  })

  /* The line between this and a queue, and the only assertion that can draw it —
     a queue and a gate agree about where the drag ended and disagree about
     everything on the way. 100 and 120 are where the finger was and had left
     before either could be issued. */
  it('never seeks to the positions it passed over', () => {
    const clip = aReadyClip({ seconds: 12 })
    const land = holdSeeks(clip)

    dragAcross(50, 100, 120, 150)
    land()

    expect(seeksSeen(clip)).toEqual([3, 9])
  })

  /* Not a hypothetical lost event. Assigning `currentTime` the value the element
     already holds fires no `seeked` at all — so a drag that comes back to where
     it started, or a nudge against the end of the clip, would leave the gate
     waiting for a report that is never coming. Without a way back out, the bar
     would simply stop moving for the rest of the session. */
  /* Where the drag ended is the one position that must survive being dropped —
     it is where the dancer chose to leave the clip. It survives because it is
     never superseded: the gate holds the newest ask, and after the finger lifts
     there is no newer one for it to be replaced by. */
  it('settles where the finger left it, not where the last issued seek was', () => {
    const clip = aReadyClip({ seconds: 12 })
    const land = holdSeeks(clip)

    dragAcross(50, 100, 150)
    fireEvent.pointerUp(aLaidOutBar(), { pointerId: 1 })
    land()

    expect(clip.currentTime).toBe(9)
  })

  it('reopens the gate when a seek never reports back', () => {
    vi.useFakeTimers()
    const clip = aReadyClip({ seconds: 12 })
    holdSeeks(clip)

    dragAcross(50, 150)
    act(() => vi.advanceTimersByTime(SEEK_BACKSTOP))

    expect(clip.currentTime).toBe(9)
  })

  /* #23 made a slow drag resolve frame by frame, which is the thing the bar
     exists for — and every one of those frames lands its own fragment of sound.
     Dragging slowly through two seconds of a turn is a burst of clicks and
     half-syllables, and the finer the scrub the worse it gets: the same backwards
     relationship #21's rescale was built to break.

     Riding on `adjusting` rather than on the bar, so it covers every surface that
     drags the playhead — the scrub bar and both loop handles. */
  describe('the sound while a hand is on the clip', () => {
    it('goes quiet for the length of the drag', () => {
      const clip = aReadyClip({ seconds: 12 })

      dragAcross(50, 150)

      expect(clip.muted).toBe(true)
    })

    it('comes back when the bar is let go', () => {
      const clip = aReadyClip({ seconds: 12 })

      dragAcross(50, 150)
      fireEvent.pointerUp(aLaidOutBar(), { pointerId: 1 })

      expect(clip.muted).toBe(false)
    })

    /* Put back the way it was, not switched on. A dancer practising silently in a
       studio has the clip muted already, and a scrub that handed them audio would
       be a worse bug than the one this fixes. */
    it('leaves a clip the dancer had already muted alone', () => {
      const clip = aReadyClip({ seconds: 12 })
      clip.muted = true

      dragAcross(50, 150)
      fireEvent.pointerUp(aLaidOutBar(), { pointerId: 1 })

      expect(clip.muted).toBe(true)
    })

    /* Both surfaces, not just the bar. Dragging A or B seeks continuously too,
       and what comes out is the clip sped up or slowed to whatever rate the hand
       is moving at — the same noise arriving by a different route. */
    it('goes quiet while a loop boundary is being dragged', () => {
      const clip = aReadyClip({ seconds: 12 })

      fireEvent.pointerDown(boundary('Loop start'), { pointerId: 1, clientX: 0 })

      expect(clip.muted).toBe(true)
    })

    it('brings the sound back when the boundary is let go', () => {
      const clip = aReadyClip({ seconds: 12 })

      fireEvent.pointerDown(boundary('Loop start'), { pointerId: 1, clientX: 0 })
      fireEvent.pointerUp(boundary('Loop start'), { pointerId: 1 })

      expect(clip.muted).toBe(false)
    })
  })

  /* The other half of keeping up, and the one that is visible rather than
     measurable. Dropping the queue stops the clip falling behind; this stops the
     *bar* falling behind, which is what the thumb is actually watching.

     BR-07 samples `currentTime` every frame, so a seek still in flight would have
     the marker snap back to wherever the decoder had got to — the finger at 75%
     and the fill at 25% under it, a frame after the drag put it there. That
     rubber-band is what reads as the bar fighting the thumb.

     Enforcement already stands down for a held boundary under BR-19. This is the
     same clip pulled two ways by the same hand, so the marker stands down with
     it. */
  describe('while the seek catches up', () => {
    it('draws where the finger is, not where the decoder is', () => {
      vi.useFakeTimers()
      const clip = aReadyClip({ seconds: 12 })
      holdSeeks(clip)
      fireEvent.play(clip)

      dragAcross(50, 150)
      act(() => vi.advanceTimersByTime(A_FEW_FRAMES))

      expect(scrubFill()).toHaveStyle({ width: '75%' })
    })

    /* The half that stops this becoming a marker that freezes. Standing down is
       for the length of the hold and no longer. */
    it('goes back to tracking the clip once the drag is released', () => {
      vi.useFakeTimers()
      const clip = aReadyClip({ seconds: 12 })
      fireEvent.play(clip)

      dragAcross(150)
      fireEvent.pointerUp(aLaidOutBar(), { pointerId: 1 })
      clip.currentTime = 6
      act(() => vi.advanceTimersByTime(A_FEW_FRAMES))

      expect(scrubFill()).toHaveStyle({ width: '50%' })
    })
  })
})

/* BR-19 again, and the one piece of behaviour the mockup left for the app to
   settle. Dragging to the far end of a rescaled bar lands exactly on B, and
   enforcement fires on `currentTime >= b` — so the playhead would jump to A
   while the finger is still at the right-hand edge, and the fill would snap to
   empty under it. The drag and enforcement are the same clip pulled two ways,
   which is precisely the fight a held handle already stands enforcement down
   for. */
describe('scrubbing while the loop runs', () => {
  const aRunningLoop = () => {
    const clip = aClipLoopingPartOfIt({ seconds: 20, a: 4, b: 6 })

    /* Off B first: enter left the playhead there, and enforcement would send it
       to A on the first frame of playback before the drag happened at all. */
    toStartOfLoop()
    fireEvent.play(clip)

    return clip
  }

  it('stays where the drag reached rather than restarting the loop', () => {
    vi.useFakeTimers()
    const clip = aRunningLoop()

    scrubAt(900)
    act(() => vi.advanceTimersByTime(A_FEW_FRAMES))

    expect(clip.currentTime).toBe(6)
  })

  /* Standing down lasts the length of the drag and no longer. Letting go is the
     dancer saying they are done moving about, and the loop they were listening
     to is what they want back — so landing on B and releasing wraps to A, which
     is the loop doing its job rather than fighting the finger. */
  it('takes the loop back up as soon as the drag ends', () => {
    vi.useFakeTimers()
    const clip = aRunningLoop()
    const bar = aLaidOutBar()

    fireEvent.pointerDown(bar, { pointerId: 1, clientX: 900 })
    fireEvent.pointerUp(bar, { pointerId: 1 })
    act(() => vi.advanceTimersByTime(A_FEW_FRAMES))

    expect(clip.currentTime).toBe(4)
  })

  /* A drag that leaves the window never sees its own pointer-up. Without this
     the loop would stay stood down for the rest of the session, and the dancer
     would have a clip that quietly stopped looping. */
  it('takes the loop back up when the drag is cancelled', () => {
    vi.useFakeTimers()
    const clip = aRunningLoop()
    const bar = aLaidOutBar()

    fireEvent.pointerDown(bar, { pointerId: 1, clientX: 900 })
    fireEvent.pointerCancel(bar, { pointerId: 1 })
    act(() => vi.advanceTimersByTime(A_FEW_FRAMES))

    expect(clip.currentTime).toBe(4)
  })

  /* Scrubbing to somewhere inside the loop is the ordinary case, and it must
     keep playing from there rather than being pulled anywhere. */
  it('plays on from a scrub that lands inside the loop', () => {
    vi.useFakeTimers()
    const clip = aRunningLoop()

    scrubAt(100)
    act(() => vi.advanceTimersByTime(A_FEW_FRAMES))

    expect(clip.currentTime).toBe(5)
  })
})

/* Where #28 and #30 meet, settled when they were merged. A chain and an open
   loop are two different answers to "what is the player set to" — one is *which
   loops to play*, the other is *which entry a save writes over* — and four rows
   ticked have no single answer to the second. */
describe('ticking a run while a loop is open', () => {
  it('releases the open loop, so a save adds rather than overwrites', async () => {
    aClipWithTwoSections()

    await userEvent.click(savedLoop('the opening'))
    await userEvent.click(chainBox('the opening'))
    await userEvent.click(chainBox('the answer'))
    await userEvent.click(saveControl())

    /* Listed in start order since #28, so the run sits beside the section it
       opens with rather than at the end. */
    expect(savedEntries()).toEqual([
      'the opening0:04 - 0:11 · 0.8x',
      'Loop 10:04 - 0:18 · 0.8x',
      'the answer0:11 - 0:18 · 1x',
    ])
  })

  it('leaves no entry claiming to be the one a save writes to', async () => {
    aClipWithTwoSections()

    await userEvent.click(savedLoop('the opening'))
    await userEvent.click(chainBox('the answer'))

    expect(markedEntries()).toEqual([])
  })

  /* The other direction is #28's own rule, read from this side: opening a loop
     takes the ticks off, and it is that loop a save then writes over. */
  it('takes the open loop back up when one is tapped again', async () => {
    aClipWithTwoSections()

    await userEvent.click(chainBox('the opening'))
    await userEvent.click(chainBox('the answer'))
    await userEvent.click(savedLoop('the answer'))
    await userEvent.click(updateControl())

    expect(savedEntries()).toEqual([
      'the opening0:04 - 0:11 · 0.8x',
      'the answer0:11 - 0:18 · 1x',
    ])
  })
})

/* Three facts this suite cannot actually check. jsdom implements neither
   `pointer-events` nor `touch-action`, and it has no notion of how big a thumb
   is — so what follows asserts that the classes carrying them are *present*, not
   that they work. It is a guard against them being dropped in a refactor, and
   the real check is a smoke test on a phone.

   Said once, as one test, rather than spread over three that would read like
   behavioural coverage of the criteria they stand in for. */
describe('the position bar under a thumb', () => {
  it('keeps the classes the phone depends on', () => {
    aReadyClip({ seconds: 12 })

    const strip = scrubTrack()

    /* A drag down the bottom of a video is otherwise a page scroll. */
    expect(strip).toHaveClass('touch-none')
    /* A 2px line is not a touch target: the line stays hairline and the strip
       around it is padded to something a thumb can find. */
    expect(strip).toHaveClass('py-3')
    /* The scrim is a tall gradient over the bottom of the frame, and the video
       under it is the play/pause target — so it takes no pointer events and only
       the strip takes them back. Without this, tapping the clip to pause it
       would stop working wherever the bar happens to be. */
    expect(strip).toHaveClass('pointer-events-auto')
    expect(strip?.parentElement).toHaveClass('pointer-events-none')
  })
})

/* #54. The name in the header is the one place the player says which clip this
   is, so it is also where the clip is renamed — in place, rather than over the
   clip the dancer is practising to. */
describe('renaming the clip from the player', () => {
  const A_STORED_CLIP = getClip({
    name: 'Shuffle drill',
    src: '/wave-practice.mp4',
    driveId: 'drive-1',
  })

  const renderRenamable = ({
    clip = A_STORED_CLIP,
    onRename = vi.fn(async () => true),
    demo = false,
  }: {
    readonly clip?: Clip
    readonly onRename?: (clip: Clip, name: string) => Promise<boolean>
    readonly demo?: boolean
  } = {}) => {
    const rendered = render(
      inASession(
        <MemoryRouter initialEntries={[`/clip/${clip.id}`]}>
          <Routes>
            <Route
              path="/clip/:clipId"
              element={<Player clip={clip} onRename={onRename} demo={demo} />}
            />
          </Routes>
        </MemoryRouter>,
      ),
    )

    return { ...rendered, onRename }
  }

  const header = () => within(screen.getByRole('banner'))

  const thePencil = () =>
    screen.queryByRole('button', { name: 'Rename Shuffle drill' })

  const theForm = () =>
    screen.queryByRole('form', { name: 'Rename Shuffle drill' })

  const theField = () =>
    screen.getByRole<HTMLInputElement>('textbox', { name: 'Clip name' })

  const retype = async (name: string) => {
    await userEvent.click(thePencil() as HTMLElement)
    await userEvent.clear(theField())
    await userEvent.type(theField(), name)
  }

  it('carries a pencil beside the clip’s name, in the header', () => {
    renderRenamable()

    expect(header().getByRole('button', { name: 'Rename Shuffle drill' })).toBeInTheDocument()
  })

  it('turns the name into a field holding it, ready to type over', async () => {
    renderRenamable()

    await userEvent.click(thePencil() as HTMLElement)

    expect(header().getByRole('textbox', { name: 'Clip name' })).toHaveValue(
      'Shuffle drill',
    )
    expect(theField()).toHaveFocus()
    expect(theField().selectionEnd).toBe('Shuffle drill'.length)
    expect(thePencil()).not.toBeInTheDocument()
  })

  it('renames the clip when the name is saved', async () => {
    const { onRename } = renderRenamable()

    await retype('Basic step')
    await userEvent.click(
      within(theForm() as HTMLElement).getByRole('button', { name: 'Save name' }),
    )

    expect(onRename).toHaveBeenCalledWith(
      expect.objectContaining({ id: A_STORED_CLIP.id }),
      'Basic step',
    )
    expect(theForm()).not.toBeInTheDocument()
  })

  it('renames it on Enter, trimmed', async () => {
    const { onRename } = renderRenamable()

    await retype('  Basic step {Enter}')

    expect(onRename).toHaveBeenCalledWith(expect.anything(), 'Basic step')
  })

  it('will not save a name that is empty or only spaces', async () => {
    const { onRename } = renderRenamable()

    await retype('  {Enter}')

    expect(
      within(theForm() as HTMLElement).getByRole('button', { name: 'Save name' }),
    ).toBeDisabled()
    expect(onRename).not.toHaveBeenCalled()
  })

  it('changes nothing when cancelled, and the name is back', async () => {
    const { onRename } = renderRenamable()

    await retype('Basic step')
    await userEvent.click(
      within(theForm() as HTMLElement).getByRole('button', { name: 'Cancel' }),
    )

    expect(onRename).not.toHaveBeenCalled()
    expect(header().getByText('Shuffle drill')).toBeInTheDocument()
  })

  it('changes nothing on Escape', async () => {
    const { onRename } = renderRenamable()

    await retype('Basic step{Escape}')

    expect(onRename).not.toHaveBeenCalled()
    expect(theForm()).not.toBeInTheDocument()
  })

  /* The pencil was swapped out for the field, so it comes back holding the
     focus the field had — or a keyboard lands on the document. */
  it('hands the keyboard back to the pencil when the field closes', async () => {
    renderRenamable()

    await retype('Basic step{Enter}')

    expect(thePencil()).toHaveFocus()

    await userEvent.click(thePencil() as HTMLElement)
    await userEvent.keyboard('{Escape}')

    expect(thePencil()).toHaveFocus()
  })

  it('leaves the focus alone when the clip opens', () => {
    renderRenamable()

    expect(thePencil()).not.toHaveFocus()
  })

  /* BR-05 again, for the second text field on this screen: `f` typed into a
     name isolates nothing. */
  it('fires no shortcut while a name is typed', async () => {
    const { container } = renderRenamable()
    fireEvent.loadedMetadata(playable(clipSurface(container), { seconds: 12 }))

    await retype('fix')

    expect(theField()).toHaveValue('fix')
    expect(
      screen.queryByRole('button', { name: 'Leave the isolated view' }),
    ).toBeNull()
  })

  /* The grid's alert is out of sight from here, so the player says so itself. */
  it('says so when Drive would not take the name', async () => {
    renderRenamable({ onRename: vi.fn(async () => false) })

    await retype('Basic step{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The new name could not be saved to Drive',
    )
  })

  it('says nothing once a name is taken', async () => {
    renderRenamable()

    await retype('Basic step{Enter}')

    await waitFor(() => {
      expect(theForm()).not.toBeInTheDocument()
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  /* No Drive file yet to rename: the bytes are still going up. */
  it('offers no rename before the clip is stored', () => {
    renderRenamable({ clip: getClip({ ...A_STORED_CLIP, driveId: undefined }) })

    expect(thePencil()).not.toBeInTheDocument()
  })

  it('offers no rename in the demo', () => {
    renderRenamable({ demo: true })

    expect(thePencil()).not.toBeInTheDocument()
  })

  it('offers no rename where the name cannot be changed', () => {
    renderPlayer(A_STORED_CLIP)

    expect(thePencil()).not.toBeInTheDocument()
  })
})

/* #20. A YouTube video opens in the same player, playing from YouTube's own
   player where the <video> would be. Everything the player does to a clip it
   does through the surface YouTube is made into (`youtubeSurface`), so these
   cases are about the seam — what YouTube is told and what it says back. */
describe('a YouTube video in the player', () => {
  const A_VIDEO = 'EuT94T544Mg'
  const A_YOUTUBE_CLIP = getClip({
    id: `yt:${A_VIDEO}`,
    name: 'Paseala',
    source: 'youtube',
    videoId: A_VIDEO,
    driveId: 'drive-yt-1',
    src: undefined,
  })

  const renderYouTube = (
    youtube = aYouTube(),
    shapeYouTube?: (videoId: string) => Promise<VideoShape>,
    {
      demo = false,
      seed = NO_LOOPS,
      sendLoop = aSender(),
    }: {
      readonly demo?: boolean
      readonly seed?: typeof NO_LOOPS
      readonly sendLoop?: SendLoop
    } = {},
  ) => {
    const driveApi = aDriveApi()
    const rendered = render(
      inASession(
        <MemoryRouter initialEntries={[`/clip/${A_YOUTUBE_CLIP.id}`]}>
          <Routes>
            <Route
              path="/clip/:clipId"
              element={
                <Player
                  clip={A_YOUTUBE_CLIP}
                  driveApi={driveApi}
                  mountYouTube={youtube.mount}
                  shapeYouTube={shapeYouTube}
                  demo={demo}
                  seed={seed}
                  sendLoop={sendLoop}
                />
              }
            />
          </Routes>
        </MemoryRouter>,
      ),
    )

    return { ...rendered, youtube, driveApi }
  }

  /* Mounted, then told YouTube is ready, the order the IFrame API keeps. */
  const readyYouTube = async (youtube = aYouTube()) => {
    const rendered = renderYouTube(youtube)

    await waitFor(() => {
      expect(youtube.mount).toHaveBeenCalled()
    })
    act(() => {
      youtube.ready()
    })
    await screen.findByRole('slider', { name: 'Loop end' })

    return rendered
  }

  const tapLayer = (container: HTMLElement) =>
    container.querySelector('[data-tap-layer]')

  const transportButton = (label: 'PLAY' | 'PAUSE') =>
    within(screen.getByRole('toolbar', { name: 'Transport' })).getByRole('button', {
      name: label,
    })

  it('plays the video from YouTube, fetching nothing from Drive', async () => {
    const { container, youtube, driveApi } = renderYouTube()

    await waitFor(() => {
      expect(youtube.videoId()).toBe(A_VIDEO)
    })
    expect(container.querySelector('video')).toBeNull()
    expect(driveApi.download).not.toHaveBeenCalled()
  })

  /* #102. Every showcase video is YouTube's, so this is where a visitor meets
     the first loop opening by itself. */
  it('opens a showcase video on its first loop, playing', async () => {
    const youtube = aYouTube()
    renderYouTube(youtube, undefined, {
      demo: true,
      seed: {
        ...NO_LOOPS,
        clips: { [A_YOUTUBE_CLIP.id]: [getLoop({ name: 'Paseala', a: 30, b: 38 })] },
      },
    })

    await waitFor(() => {
      expect(youtube.mount).toHaveBeenCalled()
    })
    act(() => {
      youtube.ready()
    })

    await waitFor(() => {
      expect(youtube.player.playVideo).toHaveBeenCalled()
    })
    expect(youtube.player.seekTo).toHaveBeenCalledWith(30, true)
  })

  /* #90. A Short is 9:16, and YouTube fits it inside whatever frame it is
     given: a 16:9 frame plays it as a strip with black either side, which on a
     phone is a third of the screen's width. Its shape arrives after the frame
     is up, and the frame changes shape around YouTube rather than YouTube being
     mounted again (BR-08). */
  it('gives a Short a portrait frame, without mounting YouTube a second time', async () => {
    const youtube = aYouTube()
    const shapeYouTube = vi.fn(async (): Promise<VideoShape> => 'portrait')
    renderYouTube(youtube, shapeYouTube)

    await waitFor(() => {
      expect(youtube.host()).toHaveClass('aspect-[9/16]')
    })
    expect(shapeYouTube).toHaveBeenCalledWith(A_VIDEO)
    expect(youtube.mount).toHaveBeenCalledTimes(1)
  })

  it('keeps any other video in a 16:9 frame', async () => {
    const youtube = aYouTube()
    renderYouTube(youtube)

    await waitFor(() => {
      expect(youtube.mount).toHaveBeenCalled()
    })

    expect(youtube.host()).toHaveClass('aspect-video')
  })

  /* #98. YouTube's report of where a paused video is trails a seek, and the
     surface counts it caught up once it is within a third of a second — wider
     than an arrow-key step. Stepping from the report would land every step
     where the last one did; each builds on the last instead. */
  it('adds arrow-key steps up although YouTube is slow to report them', async () => {
    const youtube = aYouTube(aYouTubePlayer({ getCurrentTime: vi.fn(() => 5) }))
    await readyYouTube(youtube)

    for (let step = 0; step < 3; step++) {
      fireEvent.keyDown(window, { key: 'ArrowRight', code: 'ArrowRight' })
      fireEvent.keyUp(window, { key: 'ArrowRight', code: 'ArrowRight' })
      await act(async () => {
        await new Promise((landed) => setTimeout(landed, 0))
      })
    }

    expect(youtube.player.seekTo).toHaveBeenLastCalledWith(
      expect.closeTo(5.3),
      true,
    )
  })

  /* #116. Each step is a seek YouTube takes its time to show, so a held key
     repeats every 250ms there rather than every 50ms. */
  it('repeats a held arrow-key scrub more slowly than a clip', async () => {
    const youtube = aYouTube(aYouTubePlayer({ getCurrentTime: vi.fn(() => 5) }))
    await readyYouTube(youtube)
    vi.useFakeTimers()
    const readout = () => screen.getByRole('status', { name: 'Readout' })

    fireEvent.keyDown(window, { key: 'ArrowRight', code: 'ArrowRight' })
    act(() => {
      vi.advanceTimersByTime(300 + 250 - 1)
    })
    expect(readout()).toHaveTextContent('0:05.1')

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(readout()).toHaveTextContent('0:05.2')

    fireEvent.keyUp(window, { key: 'ArrowRight', code: 'ArrowRight' })
  })

  it('lays the loop over the whole video once YouTube knows its length', async () => {
    await readyYouTube()

    expect(boundary('Loop start')).toHaveAttribute('aria-valuenow', '0')
    expect(boundary('Loop end')).toHaveAttribute('aria-valuenow', '712')
  })

  /* A cued video can report no length until it has been played once, which
     would leave the loops and the controls hidden behind YouTube's own play
     button. The entry's stored length stands in until YouTube gives one. */
  it('is ready to loop before the first play when the entry knows its length', async () => {
    const youtube = aYouTube(aYouTubePlayer({ getDuration: vi.fn(() => 0) }))
    render(
      inASession(
        <MemoryRouter initialEntries={[`/clip/${A_YOUTUBE_CLIP.id}`]}>
          <Routes>
            <Route
              path="/clip/:clipId"
              element={
                <Player
                  clip={{ ...A_YOUTUBE_CLIP, seconds: 345.86 }}
                  mountYouTube={youtube.mount}
                />
              }
            />
          </Routes>
        </MemoryRouter>,
      ),
    )

    await waitFor(() => {
      expect(youtube.mount).toHaveBeenCalled()
    })
    act(() => {
      youtube.ready()
    })

    expect(await screen.findByRole('slider', { name: 'Loop end' })).toHaveAttribute(
      'aria-valuenow',
      '345.86',
    )
  })

  it('plays it from the transport', async () => {
    const youtube = aYouTube()
    await readyYouTube(youtube)

    await userEvent.click(transportButton('PLAY'))

    expect(youtube.player.playVideo).toHaveBeenCalled()
  })

  it('offers pause while YouTube is playing', async () => {
    const youtube = aYouTube()
    await readyYouTube(youtube)

    act(() => {
      youtube.state(PLAYING)
    })

    expect(transportButton('PAUSE')).toBeInTheDocument()
  })

  it('sets the speed on YouTube', async () => {
    const youtube = aYouTube()
    await readyYouTube(youtube)

    await userEvent.click(screen.getByRole('button', { name: 'Slower' }))

    expect(youtube.player.setPlaybackRate).toHaveBeenLastCalledWith(0.95)
  })

  /* YouTube will not go below 0.25, and a speed control that showed 0.1 while
     the video played at 0.25 would be lying. */
  it('says so when YouTube will not go as slow as asked', async () => {
    const youtube = aYouTube()
    await readyYouTube(youtube)

    act(() => {
      youtube.rate(0.25)
    })
    await userEvent.click(screen.getByRole('button', { name: 'Much slower' }))

    expect(screen.getByRole('status', { name: 'YouTube speed' })).toHaveTextContent(
      'YouTube plays this at 0.25x',
    )
  })

  it('says nothing about the speed while YouTube plays what was asked', async () => {
    const youtube = aYouTube()
    await readyYouTube(youtube)

    act(() => {
      youtube.rate(1)
    })

    expect(screen.queryByRole('status', { name: 'YouTube speed' })).toBeNull()
  })

  it('says it cannot be played when YouTube refuses it', async () => {
    const youtube = aYouTube()
    renderYouTube(youtube)

    await waitFor(() => {
      expect(youtube.mount).toHaveBeenCalled()
    })
    act(() => {
      youtube.error(150)
    })

    expect(await screen.findByRole('alert')).toHaveTextContent('This clip couldn’t be played.')
  })

  /* The first play goes through YouTube's own button, because iOS may insist
     that playback starts with a tap inside the iframe. */
  it('leaves the first tap to YouTube', async () => {
    const { container } = await readyYouTube()

    expect(tapLayer(container)).toBeNull()
  })

  /* After it, taps on the video are the player's, and the keyboard focus stays
     on the page, where the shortcuts listen. */
  it('takes the taps on the video once it has started', async () => {
    const player = aYouTubePlayer({ getPlayerState: vi.fn(() => PLAYING) })
    const youtube = aYouTube(player)
    const { container } = await readyYouTube(youtube)

    act(() => {
      youtube.state(PLAYING)
    })
    await userEvent.click(tapLayer(container) as HTMLElement)

    expect(player.pauseVideo).toHaveBeenCalled()
  })

  /* #105, #116. While the count holds the video at A, YouTube can say it is
     still buffering the seek there, which reads as playing. The count is
     what decides: the transport offers PLAY, and space plays on at once, as
     PLAY does. */
  it('plays on at once from the count, though YouTube says it is buffering', async () => {
    aWindow({ wide: true })
    const youtube = aYouTube(
      aYouTubePlayer({ getPlayerState: vi.fn(() => BUFFERING) }),
    )
    renderYouTube(youtube)
    await waitFor(() => {
      expect(youtube.mount).toHaveBeenCalled()
    })
    act(() => {
      youtube.ready()
    })
    await screen.findByRole('button', { name: 'PLAY' })

    act(() => {
      youtube.state(ENDED)
    })
    act(() => {
      youtube.state(BUFFERING)
    })

    expect(screen.getByRole('timer', { name: 'Countdown' })).toBeInTheDocument()
    expect(transportButton('PLAY')).toBeInTheDocument()

    press('Space')

    expect(youtube.player.playVideo).toHaveBeenCalled()
    expect(youtube.player.pauseVideo).not.toHaveBeenCalled()
    expect(screen.queryByRole('timer', { name: 'Countdown' })).not.toBeInTheDocument()
  })

  /* #123. A YouTube entry cannot be cut, so a loop of one goes as a link that
     opens the video at A. */
  describe('sending a saved loop of it', () => {
    const aTurn = getLoop({ id: 'the-turn', name: 'The turn', a: 58.4, b: 75 })

    const sendingFrom = async ({ wide = false } = {}) => {
      aWindow({ wide })
      const sendLoop = aSender()
      const youtube = aYouTube()
      renderYouTube(youtube, undefined, {
        seed: { ...NO_LOOPS, clips: { [A_YOUTUBE_CLIP.id]: [aTurn] } },
        sendLoop,
      })

      await waitFor(() => {
        expect(youtube.mount).toHaveBeenCalled()
      })
      act(() => {
        youtube.ready()
      })

      return sendLoop
    }

    it('copies a link that opens the video at A, on a wide screen', async () => {
      const sendLoop = await sendingFrom({ wide: true })

      fireEvent.click(await screen.findByRole('button', { name: 'Copy a link to The turn' }))

      await waitFor(() => {
        expect(sendLoop.link).toHaveBeenCalledWith(
          'https://youtu.be/EuT94T544Mg?t=58',
          'Paseala – The turn',
          false,
        )
      })
      expect(sendLoop.cut).not.toHaveBeenCalled()
      expect(
        await screen.findByRole('button', { name: 'The turn sent' }),
      ).toBeInTheDocument()
    })

    it('shares the link from a phone', async () => {
      const sendLoop = await sendingFrom()

      fireEvent.click(await screen.findByRole('button', { name: 'Share a link to The turn' }))

      await waitFor(() => {
        expect(sendLoop.link).toHaveBeenCalledWith(
          'https://youtu.be/EuT94T544Mg?t=58',
          'Paseala – The turn',
          true,
        )
      })
    })
  })

  it('comes back round to A when the video runs out mid-loop', async () => {
    const youtube = aYouTube()
    await readyYouTube(youtube)

    act(() => {
      youtube.state(ENDED)
    })

    expect(youtube.player.seekTo).toHaveBeenCalledWith(0, true)
    expect(youtube.player.playVideo).toHaveBeenCalled()
  })
})

/* #127. A loop's note, over the clip at its top left corner while that loop
   is open — C, as picked at the mockup gate. Desktop first, like the other
   player experiments: on a phone it is neither shown nor written yet. */
const aNotedLoop = getLoop({
  id: 'noted',
  name: 'chasse',
  a: 3,
  b: 7,
  note: 'watch footwork',
})

const anUnnotedLoop = getLoop({ id: 'plain', name: 'the turn', a: 7, b: 11 })

const aNoteOverTheClip = () => screen.queryByRole('note', { name: /^Note on/ })

describe('the note over the clip', () => {
  it('shows the open loop’s note, under its name', async () => {
    aWindow({ wide: true })
    aReadyClip({ seconds: 12, ...withSections(aNotedLoop, anUnnotedLoop) })

    await userEvent.click(savedLoop('chasse'))

    expect(
      screen.getByRole('note', { name: 'Note on chasse' }),
    ).toHaveTextContent(/^chasse\s*watch footwork$/)
  })

  it('shows none while no loop is open', () => {
    aWindow({ wide: true })
    aReadyClip({ seconds: 12, ...withSections(aNotedLoop) })

    expect(aNoteOverTheClip()).toBeNull()
  })

  it('shows none for an open loop with no note', async () => {
    aWindow({ wide: true })
    aReadyClip({ seconds: 12, ...withSections(aNotedLoop, anUnnotedLoop) })

    await userEvent.click(savedLoop('chasse'))
    await userEvent.click(savedLoop('the turn'))

    expect(aNoteOverTheClip()).toBeNull()
  })

  it('is not shown in the isolated view', async () => {
    aWindow({ wide: true })
    aReadyClip({ seconds: 12, ...withSections(aNotedLoop) })

    await userEvent.click(savedLoop('chasse'))
    await userEvent.click(
      screen.getByRole('button', { name: 'Isolate the video' }),
    )

    expect(aNoteOverTheClip()).toBeNull()
  })

  it('is not shown on a narrower screen', async () => {
    aReadyClip({ seconds: 12, ...withSections(aNotedLoop) })

    await userEvent.click(savedLoop('chasse'))

    expect(aNoteOverTheClip()).toBeNull()
  })

  it('is not shown with Try new UI off', async () => {
    aWindow({ wide: true })
    aReadyClip({ seconds: 12, ...withSections(aNotedLoop) })

    await userEvent.click(screen.getByRole('button', { name: 'Try new UI' }))
    await userEvent.click(savedLoop('chasse'))

    expect(aNoteOverTheClip()).toBeNull()
  })
})

const theNoteOn = (name: string) =>
  screen.getByRole('note', { name: `Note on ${name}` })

const noteDialog = (name: string) =>
  screen.getByRole('dialog', { name: `Note on ${name}` })

const noteBox = (name: string) =>
  within(noteDialog(name)).getByRole('textbox', { name: 'Note' })

const inTheDialog = (name: string, control: 'Save' | 'Cancel') =>
  within(noteDialog(name)).getByRole('button', { name: control })

const rowOf = (name: string) => {
  const row = savedLoop(name).closest('li')

  if (!row) throw new Error(`No row for ${name}`)

  return row
}

/* #127. Written from the loop's own row: a button third from the right opens
   a small window holding its note, and Save writes it. */
describe('writing a loop’s note', () => {
  it('is a button third from the right in the loop’s row, on a wide screen', () => {
    aWindow({ wide: true })
    aReadyClip({ seconds: 12, ...withSections(aNotedLoop) })

    expect(
      within(rowOf('chasse'))
        .getAllByRole('button')
        .slice(-3)
        .map((control) => control.getAttribute('aria-label')),
    ).toEqual(['Edit the note on chasse', 'Download chasse', 'Remove chasse'])
  })

  it('offers to add one to a loop that has none', () => {
    aWindow({ wide: true })
    aReadyClip({ seconds: 12, ...withSections(anUnnotedLoop) })

    expect(
      panel().getByRole('button', { name: 'Add a note to the turn' }),
    ).toBeInTheDocument()
  })

  it('is not offered on a narrower screen', () => {
    aReadyClip({ seconds: 12, ...withSections(aNotedLoop) })

    expect(panel().queryByRole('button', { name: /note/ })).toBeNull()
  })

  it('opens a window holding the note the loop has', async () => {
    aWindow({ wide: true })
    aReadyClip({ seconds: 12, ...withSections(aNotedLoop) })

    await userEvent.click(panel().getByRole('button', { name: 'Edit the note on chasse' }))

    expect(noteBox('chasse')).toHaveValue('watch footwork')
  })

  it('writes the note typed, shown over the clip once the loop is open', async () => {
    aWindow({ wide: true })
    aReadyClip({ seconds: 12, ...withSections(anUnnotedLoop) })

    await userEvent.click(panel().getByRole('button', { name: 'Add a note to the turn' }))
    await userEvent.type(noteBox('the turn'), 'spot the mirror')
    await userEvent.click(inTheDialog('the turn', 'Save'))

    expect(screen.queryByRole('dialog')).toBeNull()

    await userEvent.click(savedLoop('the turn'))

    expect(theNoteOn('the turn')).toHaveTextContent('spot the mirror')
  })

  it('changes the note over the clip at once, for the loop that is open', async () => {
    aWindow({ wide: true })
    aReadyClip({ seconds: 12, ...withSections(aNotedLoop) })

    await userEvent.click(savedLoop('chasse'))
    await userEvent.click(panel().getByRole('button', { name: 'Edit the note on chasse' }))
    await userEvent.type(noteBox('chasse'), ', small steps')
    await userEvent.click(inTheDialog('chasse', 'Save'))

    expect(theNoteOn('chasse')).toHaveTextContent('watch footwork, small steps')
  })

  it('saves with Enter', async () => {
    aWindow({ wide: true })
    aReadyClip({ seconds: 12, ...withSections(aNotedLoop) })

    await userEvent.click(savedLoop('chasse'))
    await userEvent.click(panel().getByRole('button', { name: 'Edit the note on chasse' }))
    await userEvent.clear(noteBox('chasse'))
    await userEvent.type(noteBox('chasse'), 'spot the mirror{Enter}')

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(theNoteOn('chasse')).toHaveTextContent('spot the mirror')
  })

  it('takes the note off when it is emptied and saved', async () => {
    aWindow({ wide: true })
    aReadyClip({ seconds: 12, ...withSections(aNotedLoop) })

    await userEvent.click(savedLoop('chasse'))
    await userEvent.click(panel().getByRole('button', { name: 'Edit the note on chasse' }))
    await userEvent.clear(noteBox('chasse'))
    await userEvent.click(inTheDialog('chasse', 'Save'))

    expect(aNoteOverTheClip()).toBeNull()
    expect(
      panel().getByRole('button', { name: 'Add a note to chasse' }),
    ).toBeInTheDocument()
  })

  it('leaves the note as it was on Cancel', async () => {
    aWindow({ wide: true })
    aReadyClip({ seconds: 12, ...withSections(aNotedLoop) })

    await userEvent.click(panel().getByRole('button', { name: 'Edit the note on chasse' }))
    await userEvent.type(noteBox('chasse'), ', small steps')
    await userEvent.click(inTheDialog('chasse', 'Cancel'))

    expect(screen.queryByRole('dialog')).toBeNull()

    await userEvent.click(panel().getByRole('button', { name: 'Edit the note on chasse' }))

    expect(noteBox('chasse')).toHaveValue('watch footwork')
  })

  it('leaves the note as it was on Escape', async () => {
    aWindow({ wide: true })
    aReadyClip({ seconds: 12, ...withSections(aNotedLoop) })

    await userEvent.click(panel().getByRole('button', { name: 'Edit the note on chasse' }))
    await userEvent.type(noteBox('chasse'), ', small steps{Escape}')

    expect(screen.queryByRole('dialog')).toBeNull()

    await userEvent.click(savedLoop('chasse'))

    expect(theNoteOn('chasse')).toHaveTextContent(/^chasse\s*watch footwork$/)
  })

  /* The keys the player answers to are letters a note is made of */
  it('keeps what is typed in it from the player’s keys', async () => {
    aWindow({ wide: true })
    aReadyClip({ seconds: 12, ...withSections(aNotedLoop) })

    await userEvent.click(panel().getByRole('button', { name: 'Edit the note on chasse' }))
    await userEvent.type(noteBox('chasse'), ' fast feet, slow arms')

    expect(
      screen.getByRole('button', { name: 'Isolate the video' }),
    ).toBeInTheDocument()
    expect(savedEntries()).toEqual(['chasse0:03 - 0:07 · 1x'])
  })

  /* Only the note goes into Drive: a loop being changed in the player stays
     as it was stored, and stays unsaved */
  it('writes only the note, not the loop in the player', async () => {
    aWindow({ wide: true })
    aReadyClip({ seconds: 12, ...withSections(aNotedLoop) })

    await userEvent.click(savedLoop('chasse'))
    await userEvent.click(screen.getByRole('button', { name: 'Much slower' }))
    await userEvent.click(panel().getByRole('button', { name: 'Edit the note on chasse' }))
    await userEvent.type(noteBox('chasse'), ', small steps')
    await userEvent.click(inTheDialog('chasse', 'Save'))

    expect(savedEntries()).toEqual(['chasse0:03 - 0:07 · 1x'])
    expect(panel().getByText('unsaved')).toBeInTheDocument()
  })

  it('stays on a loop that is updated', async () => {
    aWindow({ wide: true })
    aReadyClip({ seconds: 12, ...withSections(aNotedLoop) })

    await userEvent.click(savedLoop('chasse'))
    await userEvent.click(screen.getByRole('button', { name: 'Much slower' }))
    await userEvent.click(updateControl())
    await userEvent.click(savedLoop('chasse'))

    expect(theNoteOn('chasse')).toHaveTextContent('watch footwork')
  })

  /* A phone neither shows nor writes a note yet, but it can still correct a
     loop that has one, and that must not cost the loop its note. */
  it('stays on a loop updated on a phone', async () => {
    const browserWindow = aWindow({ wide: false })
    aReadyClip({ seconds: 12, ...withSections(aNotedLoop) })

    await userEvent.click(savedLoop('chasse'))
    fireEvent.keyDown(boundary('Loop end'), { key: 'ArrowLeft' })
    await userEvent.click(updateControl())
    act(() => {
      browserWindow.resize({ wide: true })
    })
    await userEvent.click(savedLoop('chasse'))

    expect(theNoteOn('chasse')).toHaveTextContent('watch footwork')
  })
})
