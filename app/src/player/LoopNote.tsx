/* #127. The open loop's note, over the clip at its top left corner — C, as
   picked at the mockup gate. In a colour of its own, under the name of the
   loop it belongs to, so it reads as that loop's rather than the clip's.

   A `note` to anything reading the page, because that is what it is: an aside
   to the clip it sits on. It takes no pointer, so a tap landing on it still
   reaches the clip underneath, which is how the clip is played and paused. */
export function LoopNote({
  name,
  note,
}: {
  readonly name: string
  readonly note: string
}) {
  return (
    <div
      role="note"
      aria-label={`Note on ${name}`}
      className="pointer-events-none absolute left-3 top-3 z-10 w-56 rounded-lg bg-note/90 px-4 py-3 text-ink shadow-md ring-1 ring-ink/10 backdrop-blur"
    >
      <p className="text-[10px] font-bold uppercase tracking-widest text-ink/50">
        {name}
      </p>
      <p className="mt-1 text-sm leading-snug">{note}</p>
    </div>
  )
}
