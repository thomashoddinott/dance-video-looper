# docs/learning-ddd

Notes from *Learning Domain-Driven Design* (Khononov), one file per chapter. Each
chapter is applied to this app, treated as a product, in a case study. The process
for a chapter is the `digest-ddd-book` skill.

## Style

- Telegraphic and declarative. One fact per bullet. Fragments are fine.
- No editorialising, no flourish, no framing phrases.
- Margin notes: Thomas's PDF annotations, paraphrased plainly as "Margin note: …".

## Chapter file

- H1: chapter title, then a source line.
- H3 per summary point, six maximum. The point's facts as bullets beneath it.
- H4 "Case study" under an H3 only where the point applies to the app. Where it
  does not apply, nothing is written.
- The case study's body is a `diff` code block with every line prefixed `+ `, so
  GitHub shades it green. Markdown does not render inside it: bullets stay as
  `- `, nested bullets and wrapped lines are indented, and a diagram goes in as
  plain lines.
- A case study is worked through in the CLI first: questions to Thomas, one at a
  time, back and forth. It goes into the markdown only after that.
- Diagrams: images inserted into the markdown.

## Book

- PDF and extracted annotations: `book/`, gitignored.
- Extract a chapter's annotations: `uv run docs/learning-ddd/annotations.py <chapter>`.
