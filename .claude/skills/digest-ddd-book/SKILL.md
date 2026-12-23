---
name: digest-ddd-book
description: Work through one chapter of Learning Domain-Driven Design (Khononov) - pull Thomas's highlights and comments out of the PDF, write the chapter's six-point notes, run a case study that applies each point to this app through questions in the CLI, and open one PR for the chapter. Use when he types /digest-ddd-book, or says "next chapter of the DDD book", "digest chapter N", "let's do the DDD notes".
---

# Digest a chapter of the DDD book

One chapter per run, one PR per chapter, no ticket. Chapter 1 (#134) is the worked
example: `docs/learning-ddd/ch01-analyzing-business-domains.md`.

## First

1. Ask which chapter. Nothing else until he answers.
2. Read `docs/learning-ddd/CLAUDE.md`: the style and the chapter-file layout. It
   governs every line written into the notes.
3. Read the Chapter 1 file for format and depth.

## Steps

1. **Worktree.** `EnterWorktree` named `ddd-chNN`. No ticket: he does not want one
   per chapter.
2. **Link the book.** The PDF lives only in the main checkout, at
   `docs/learning-ddd/book/learning-domain-driven-design.pdf`, gitignored. From the
   worktree root:

   ```
   ln -s /Users/thomas/Desktop/dance-video-looper/docs/learning-ddd/book docs/learning-ddd/book
   ```

   `.gitignore` names `docs/learning-ddd/book` with no trailing slash, so the link
   is ignored too. `git status` must not list it. The PDF is never committed: the
   repo is public. If it is missing, stop and ask.
3. **Extract the annotations.** `uv run docs/learning-ddd/annotations.py N` writes
   `book/chNN-annotations.md`. Its header gives the PDF page range. Highlights mark
   what he found important; comments are his own words.
4. **Read the chapter**, all of it, not only the highlights:

   ```
   pdftotext -layout -f <first> -l <last> docs/learning-ddd/book/learning-domain-driven-design.pdf -
   ```

5. **Write the notes**, `docs/learning-ddd/chNN-<slug>.md`: six H3 points at most,
   bullets under each. Weight the points by his highlights. His comments become
   margin notes, paraphrased plainly. Nothing that quotes the book at length: the
   notes are tracked and public. Open with `open -a Typora <file>` and stop for his
   review.
6. **Case studies**, one H3 at a time, in order. See below.
7. **PR**, once he says the chapter is done. See below.

## Running a case study

The aim is that he learns the chapter by applying it, not that the analysis gets
done.

- Ask; don't answer. One question at a time, in the CLI. Each question names the
  book's own example for the idea, so he can reason by analogy.
- Respond to each answer against the book: where it fits, where it doesn't, why.
  When he reaches for a term, give it.
- Check answers against the repo: git history, the code, open tickets,
  `docs/use-cases/`. Chapter 1 counted PRs per area of the app to test "core
  changes most often".
- A question that fails twice: give the answer and the reasoning, then ask whether
  it makes sense. No third rephrasing.
- His corrections about how he uses the app win. Drop whatever was built on the
  wrong fact.
- A point that does not apply to the app: skip it, write nothing.
- When a point is talked through, show the draft case study in the CLI exactly as
  it will go in: the green `diff` block from `docs/learning-ddd/CLAUDE.md`, every
  line prefixed `+ `. Write it into the file only on his yes, then reopen it in
  Typora.
- Anything he puts off the record stays out of the file.

## The PR

- Commits: one per logical step (the notes; the case studies). Subject `DDD chapter
  N: <what changed>`, a prose body, and the model trailer the `commit` skill sets.
- `gh pr create` into `main`. Title `DDD chapter N: <chapter title>`. No ticket line;
  say in the body that the chapter has no ticket by choice. Body: the six points as
  one line each, and what the case studies found.
- CI checks only `app/`, so it says nothing about the notes.
- Landing and cleanup: the `merge` skill, when he says so.
