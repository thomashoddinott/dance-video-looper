import { useState } from 'react'
import { createPortal } from 'react-dom'

/* #127. The control in a saved loop's row that writes its note, third from the
   right, beside the send. A speech bubble, with lines in it once there is a
   note to read, so the row says which loops have one without a word. */
export function NoteButton({
  name,
  noted,
  onOpen,
}: {
  readonly name: string
  readonly noted: boolean
  readonly onOpen: () => void
}) {
  const label = noted ? `Edit the note on ${name}` : `Add a note to ${name}`

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-haspopup="dialog"
      onClick={onOpen}
      className={`shrink-0 rounded p-1.5 transition hover:text-ink ${
        noted ? 'text-ink/70' : 'text-ink/40'
      }`}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="h-5 w-5"
      >
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        {noted && (
          <>
            <path d="M7 8h10" />
            <path d="M7 12h6" />
          </>
        )}
      </svg>
    </button>
  )
}

/* #127. A small window over the page, holding one loop's note to write or
   change. Its own draft, so Cancel leaves the loop's note as it was; Save
   hands the draft up and the window stays open until Drive has taken it, so a
   failed write does not cost what was typed.

   On the body rather than in the panel, so it sits over everything and its
   Save is not a second Save inside Saved loops. Every key pressed in it stops
   here: the player's keys are bound at the window, and the letters a note is
   made of include most of them. */
export function NoteDialog({
  name,
  note,
  writing,
  onSave,
  onClose,
}: {
  readonly name: string
  readonly note: string
  readonly writing: boolean
  readonly onSave: (note: string) => void
  readonly onClose: () => void
}) {
  const [draft, setDraft] = useState(note)

  const save = () => {
    if (!writing) onSave(draft)
  }

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Note on ${name}`}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.key === 'Escape') onClose()
        }}
        className="w-full max-w-sm rounded-2xl bg-panel p-5 shadow-lg ring-1 ring-ink/10"
      >
        <p className="text-[10px] font-bold uppercase tracking-widest text-ink/50">
          {name}
        </p>
        {/* Enter saves, as it does from the name field. A note is a line to
            read at a glance over the clip, so it has no use for a second one. */}
        <textarea
          autoFocus
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.repeat) return

            event.preventDefault()
            save()
          }}
          rows={3}
          placeholder="Note"
          aria-label="Note"
          className="mt-2 w-full resize-none rounded-lg bg-note/60 px-3 py-2.5 text-sm text-ink outline-none placeholder:text-ink/40"
        />
        <div className="mt-3 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-sm font-semibold text-ink/60 transition hover:text-ink"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={save}
            disabled={writing}
            className="rounded-lg bg-gradient-to-br from-accent to-accent-2 px-4 py-2 text-sm font-semibold text-on-accent transition active:scale-95 disabled:pointer-events-none disabled:opacity-40"
          >
            Save
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
