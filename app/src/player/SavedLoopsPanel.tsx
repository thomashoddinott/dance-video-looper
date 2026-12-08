import { useState } from 'react'

import type { SavedLoop } from '../loops/loop'
import { inStartOrder } from './chain'
import { NoteButton, NoteDialog } from './NoteDialog'
import type { Loop } from './playback'
import { nextLoopName, summarise } from './savedLoops'
import { type Sending, SendLoopButton } from './SendLoopButton'

const SAVE_BUTTON =
  'rounded-lg bg-control px-4 py-2.5 text-sm font-semibold text-ink/90 transition hover:bg-control-hi active:scale-95 disabled:pointer-events-none disabled:opacity-40'

/* Deliberately not a second button beside the first. Two of them would put "make
   another one" under the thumb at exactly the moment it is the wrong answer, and
   the whole of #30 is that correcting the open loop is the common move. It sits
   on the line that already says what the write would do, in the weight of a link
   rather than a control. */
const AS_NEW_BUTTON =
  'font-medium text-accent transition hover:underline disabled:pointer-events-none disabled:opacity-40'

/* The last of the five regions US-01-05 reserved, and where a clip's four seconds
   stop being framed and start being kept (UC-01 steps 17–22).

   `loop` is null on a clip that has not decoded, and its absence is what gates the
   interior — the same shape `ShortcutHint` uses, and for the same reason: the
   region is drawn whether or not there is anything to put in it, because the five
   are hidden and given back rather than built and torn down (BR-08). The heading
   therefore stands alone on a clip that will not play, where there is no loop to
   keep and a Save button would be the dead control US-01-07 refused to draw.

   Told the name rather than keeping one, as `SpeedStepper` is told the rate. The
   `s` shortcut is bound at the window and has to save under whatever the field is
   showing, which it cannot read from in here — the mockup reaches back through a
   ref, and a single owner costs less than a second copy.

   Named `…Panel` rather than after the thing it lists, because `SavedLoops.tsx`
   and `savedLoops.ts` are the same path on a case-insensitive filesystem: the
   import resolved to the pure module and React was handed an undefined component
   with no hint as to why. */
export function SavedLoopsPanel({
  column,
  loop,
  speed,
  halfSet,
  saved,
  chain,
  name,
  editing,
  unwritten,
  writing,
  notice,
  onNameChange,
  onNote,
  onSave,
  onSaveAsNew,
  onRecall,
  onRemove,
  onChain,
  sending,
  onSend,
}: {
  /* #81, #86. In the column beside the clip rather than in the card under the
     transport: a card itself then, taking the height the controls above it
     leave, its field staying put while the list scrolls, so a clip with forty
     loops never moves the player. */
  readonly column: boolean
  readonly loop: Loop | null
  readonly speed: number
  readonly halfSet: boolean
  readonly saved: readonly SavedLoop[]
  /* Which loops are ticked into the run being played (#28). Ids rather than the
     loops themselves, because what is ticked has to survive the list changing
     underneath it — a save, a removal, or the other device's copy arriving. */
  readonly chain: readonly string[]
  readonly name: string
  /* The entry a save writes over, or null for a new one (#30). Handed down
     rather than worked out here: the screen has to know it anyway — the `s` key
     is bound at the window and saves through the same two routes — and a second
     answer derived in here could only ever disagree with it. */
  readonly editing: SavedLoop | null
  /* Whether that entry and the player have parted company. Its own prop rather
     than something recomputed per row, because it is a fact about one entry and
     the screen already holds every part of the comparison. */
  readonly unwritten: boolean
  /* Whether a change is on its way to Drive. US-01-15 writes first and lists
     second, so there is a moment — about two hundred milliseconds — when the
     dancer has pressed Save and the list has not moved. Saying so is what
     stops it being pressed a second time, which would save the same section
     again under the next offered name. */
  readonly writing: boolean
  /* What went wrong with the last write, or null. It sits here rather than
     with the screen's other notices because this is where the dancer is
     looking when it happens, and because a loop that was not saved is the
     worst thing this app can fail to say. */
  readonly notice: string | null
  readonly onNameChange: (name: string) => void
  /* #127. Writes a loop's note, from the window its row opens, and answers
     whether Drive took it. */
  readonly onNote: (entry: SavedLoop, note: string) => Promise<boolean>
  readonly onSave: () => void
  readonly onSaveAsNew: () => void
  readonly onRecall: (entry: SavedLoop) => void
  readonly onRemove: (id: string) => void
  readonly onChain: (id: string) => void
  /* #123. Each loop sends itself to a friend: what that does here, and where
     each one's send has got to. */
  readonly sending: Sending
  readonly onSend: (entry: SavedLoop) => void
}) {
  /* #127. Whose note is open for writing, by id and looked up, so a loop
     removed while it is open closes the window rather than writing to nothing. */
  const [notingId, setNotingId] = useState<string | null>(null)
  const noting = saved.find((entry) => entry.id === notingId) ?? null

  return (
    <section
      aria-label="Saved loops"
      className={
        column
          ? 'flex min-h-0 flex-1 flex-col rounded-2xl bg-panel p-6'
          : 'mt-6 rounded-xl bg-shell/60 p-4'
      }
    >
      <h2 className="text-xs font-bold tracking-widest text-ink/50">
        SAVED LOOPS
      </h2>

      {loop && (
        <>
          <div className="mt-2 flex gap-2">
            {/* BR-10: naming is optional, so the field says what the loop would
                be called if nothing is typed. A placeholder rather than a
                pre-filled value, because a value would have to be cleared
                before a name could be typed over it. */}
            {/* Enter finishes the name, because BR-05 will not let `s` do it:
                with the caret here, `s` is a letter the dancer is typing. Handled
                on the field rather than at the window, so it is the ordinary
                behaviour of a focused text box and no new gate is added to the
                global handler — and it calls the same `onSave`, so BR-04's guard
                stays single across all three routes.

                Guarded on `repeat` for the reason space is: a held key repeats
                at the operating system's rate, and each repeat would save
                another copy under the next offered name. */}
            <input
              value={name}
              onChange={(event) => onNameChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.repeat) return

                onSave()
              }}
              /* What an empty field would keep, which since #30 is one of two
                 things: the name the open loop already has, or the next number
                 going. Clearing the box is not a request to rename `chasse` to
                 `Loop 4`. */
              placeholder={editing ? editing.name : nextLoopName(saved)}
              aria-label="Loop name"
              className="min-w-0 flex-1 rounded-lg bg-ink/10 px-3 py-2.5 text-sm text-ink outline-none placeholder:text-ink/40"
            />
            {/* Held while a write is in flight as well as while the loop is
                half-set (BR-04). Both are the same claim — there is nothing
                to save right now — and routing them through one `disabled`
                keeps the button and the `s` key agreeing, which is what BR-04
                means by the guard being single. */}
            {/* One control saying which of the two writes it would make, rather
                than two controls to choose between (#30). Lit while there is
                something unwritten under it, because that is the moment it is
                worth pressing — and flat again the instant it has been, which
                is the only confirmation a write that changes nothing on screen
                can give. */}
            <button
              type="button"
              onClick={onSave}
              disabled={halfSet || writing}
              className={
                editing && unwritten
                  ? `${SAVE_BUTTON} bg-gradient-to-br from-accent to-accent-2 text-on-accent hover:bg-control-hi`
                  : SAVE_BUTTON
              }
            >
              {editing ? 'Update' : 'Save'}
            </button>
          </div>

          {/* A preview of the entry a Save would add, in the same words it will
              read in once it is there — so what was framed is confirmed before
              it joins the list rather than after.

              Half-set, there is nothing to preview: B is still parked at the end
              of the clip, so the honest line is the one naming what is missing
              rather than a pair of times nobody chose (BR-04). */}
          {/* Naming the entry by the name it is **stored** under, not by what
              the field is showing — the field may already be holding the new
              name, and "updates chasse" is the fact that stops chasse going by
              accident (#30). */}
          <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2 text-xs tabular-nums text-ink/40">
            <span className={halfSet ? 'tracking-wide' : undefined}>
              {halfSet
                ? 'set B to finish the loop'
                : editing
                  ? `updates ${editing.name} to ${summarise({ ...loop, speed })}`
                  : `saves ${summarise({ ...loop, speed })}`}
            </span>
            {/* Only where there is something to be an alternative *to*. On a
                clip with nothing open, Save already adds one and a second
                control saying so would be the same action twice.

                It stays put and greys while the loop is half-set, rather than
                leaving with the line beside it: it reads the same guard the
                button does (BR-04), and a control that vanishes on a press of
                space is a worse answer to "why can I not save" than one that
                is visibly refusing. */}
            {editing && (
              <button
                type="button"
                onClick={onSaveAsNew}
                disabled={halfSet || writing}
                className={AS_NEW_BUTTON}
              >
                Save as new
              </button>
            )}
          </p>

          {/* An alert rather than a quiet line, because it is the one thing on
              this screen the dancer must not miss: the loop they think they
              kept is not kept. It sits above the list so it reads against the
              gap where the entry would have been. */}
          {notice !== null && (
            <p
              role="alert"
              className="mt-2 rounded-lg bg-ink/10 px-3 py-2 text-xs text-ink/80"
            >
              {notice}
            </p>
          )}

          {/* Listed the way the clip runs rather than the way they were saved
              (#28). Loops arrive in save order — `withLoop` appends — so a
              section framed last sits below sections that come after it in the
              clip, and a run of ticked rows would read as rows with something
              unrelated between them. The ordering is `chain`'s to state, because
              it is the ordering the chain rests on. */}
          {/* In the column, the one part of the panel that scrolls. Padded out
              by the width of the open row's ring, which a scrolling box would
              otherwise clip. */}
          <ul
            className={`mt-3 flex flex-col gap-1.5 ${
              column ? '-mx-1 min-h-0 flex-1 overflow-y-auto px-1 py-1' : ''
            }`}
          >
            {inStartOrder(saved).map((entry) => (
              <li
                key={entry.id}
                className={`flex items-center gap-1 rounded-lg pr-1 ${
                  entry.id === editing?.id
                    ? 'bg-accent/25 ring-1 ring-accent/60'
                    : 'bg-control/50'
                }`}
              >
                {/* #28. No label and no hint: what the box does is visible the
                    moment a second one is ticked, and a column of explanatory
                    text beside every loop would cost more room than the feature
                    is worth on a phone.

                    Drawn only once there are two loops, because a box on a lone
                    loop is a control that cannot do anything — the dead control
                    US-01-07 refused to draw, in its smallest form.

                    The ring above is left to `isCurrent` alone. A run of two
                    marks no row, which is the truth: the player is on a span
                    that is no saved loop, and the ticks already say which ones
                    made it. */}
                {saved.length > 1 && (
                  <input
                    type="checkbox"
                    checked={chain.includes(entry.id)}
                    onChange={() => onChain(entry.id)}
                    aria-label={`Chain ${entry.name}`}
                    className="ml-3 h-4 w-4 shrink-0 accent-accent"
                  />
                )}
                {/* `aria-current` as well as the ring, so "you are here" is a
                    fact anything reading the page can have rather than a colour
                    only a sighted dancer can see. */}
                <button
                  type="button"
                  aria-current={entry.id === editing?.id}
                  onClick={() => onRecall(entry)}
                  className="min-w-0 flex-1 px-3 py-2 text-left"
                >
                  {/* On one line, cut off rather than wrapped: a loop's name is
                      a label to recognise at a glance, and a long one that wrapped
                      would push the summary beneath it out of line with its
                      neighbours. */}
                  <span className="block truncate text-sm font-medium">
                    {entry.name}
                  </span>
                  <span className="block text-xs tabular-nums text-ink/50">
                    {summarise(entry)}
                  </span>
                </button>
                {/* The entry saying that the loop on the sliders is no longer
                    the loop in Drive — which is what dropping the mark used to
                    say, said by the thing it is actually about (#30).

                    Outside the recall rather than inside it: the button's
                    accessible name is what the entry *is*, and a word about
                    unwritten changes appearing and disappearing inside it would
                    rename the control under anyone listening to it.

                    The stored times stay as they are beside it. They are what
                    the dancer stands to lose, and the pending ones are already
                    on the line above the list. */}
                {entry.id === editing?.id && unwritten && (
                  <span className="shrink-0 px-1 text-[11px] font-medium text-accent">
                    unsaved
                  </span>
                )}
                {/* #127. Third from the right, and in the column only, where
                    the note is shown over the clip. */}
                {column && (
                  <NoteButton
                    name={entry.name}
                    noted={entry.note !== undefined}
                    onOpen={() => setNotingId(entry.id)}
                  />
                )}
                {/* #123, as picked at the mockup gate: beside the ×, which
                    keeps the loop's own row as the one place that acts on it */}
                <SendLoopButton
                  name={entry.name}
                  sending={sending}
                  state={sending.state(entry.id)}
                  onSend={() => onSend(entry)}
                />
                {/* Its own target beside the recall, not a corner of it. The
                    dancer is reaching for these with a thumb, and a removal
                    reached by mistake costs the loop it took a minute to frame
                    — there is no undo behind it. */}
                <button
                  type="button"
                  aria-label={`Remove ${entry.name}`}
                  onClick={() => onRemove(entry.id)}
                  className="rounded px-2 py-1 text-lg leading-none text-ink/40 transition hover:text-ink"
                >
                  &times;
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {noting && (
        <NoteDialog
          name={noting.name}
          note={noting.note ?? ''}
          writing={writing}
          onSave={(note) => {
            void onNote(noting, note).then((written) => {
              if (written) setNotingId(null)
            })
          }}
          onClose={() => setNotingId(null)}
        />
      )}
    </section>
  )
}
