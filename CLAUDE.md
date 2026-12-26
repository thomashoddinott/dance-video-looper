# CLAUDE.md

Instructions for Claude Code sessions in this repo. Keep this file thin.

## What this is

A personal dance-practice tool: load a short video clip, set an A/B loop over the
few seconds you're learning, slow it down, and save the loops worth coming back
to. Static React site, **no backend of any kind**, hosted on GitHub Pages, with
Google Drive as the storage layer so clips *and their saved loop points* sync
between laptop and phone.

Mirroring was considered and cut — don't reintroduce it without asking.

Built as a portfolio piece — the process artefacts matter as much as the app.

## Layout

```
app/               the product — React + Vite, TDD, the thing being built
mockup/            throwaway UI mockup — vibe-coded, loads a local file
docs/use-cases/    UC-XX — what a screen is for, derived from the mockup by walkthrough
docs/user-stories/ US-XX-YY — one story per visible component, cut from the mockup
.github/workflows/ CI — see below
.claude/skills/    Claude Code skills and agents (.claude/agents/), from the public snapshot
```

## Process

Artefacts are produced in this order, and the order matters:

**mockup → use case → user stories → code**

- The **mockup comes first** and is vibe-coded.
- A **use case is derived from the mockup by walkthrough** — Thomas opens the live
  page and narrates; you integrate section by section. Never derive one by reading
  mockup code alone, and never silently rewrite a use case to match the mockup.
- **User stories are component-driven**, cut from the mockup: a skeleton story
  first, then one story per visible component, each anchored to `file:line-range`.
- Then code, TDD throughout.

Not every screen is mocked up first. A screen that only turns out to be needed
during development gets a **mockup gate pass** on its own ticket instead: build
it, then retrofit the mockup to match, so the mockup stays a true reference for
the use case rather than a stale one. Don't block work waiting for a mockup that
was never drawn — flag it and carry on.

The existing artefacts under `docs/` are the format. Follow them; don't invent a
new one. Artefacts are written in **English**.

## Language

The app's words are defined in `GLOSSARY.md`: a trial of domain-driven design's
ubiquitous language. Read it before planning or reviewing a feature, writing a ticket,
use case or story, or naming anything in the interface or the code. Use its words. When
a new concept has no word there, or a word does not fit, ask Thomas and update the
glossary in the same PR.

## Dev Cycle Flow

Every ticket carries a checkable Definition of Done — the acceptance criteria the
work gets reviewed against. No ticket starts without one.

Given a ticket, always follow this cycle:

1. **Ticket** — view the issue, assign it, and move its card to **In progress**.
2. **Worktree + branch** — immediately create a Claude Code worktree with a feature
   branch off `main`, **before any planning or coding**. All development happens
   inside it.
3. **Plan** — agree the approach before writing code, and confirm the issue carries
   acceptance criteria, writing them with Thomas if they're missing.
4. **Mockup reference** — if the ticket touches UI, find the matching page in
   `mockup/src/` and use it as the visual reference throughout. Don't copy its code;
   the result should just look the same.
5. **TDD loop** — RED-GREEN-REFACTOR on the branch. Once implementation is
   green-lit, run every plan step to completion without pausing for commit
   approval. One logical commit per step, codebase green.
6. **PR** — targeting `main`.
7. **Cleanup** — confirm with Thomas before deleting the worktree, and only once the
   branch is pushed and the PR exists.
8. **Review** — in a **new session**, so the review starts from the PR rather than
   from the conversation that wrote it. The review drives the feature in the real
   app before reading a line of it, and stops for a human decision at each finding.

Then the PR lands, the ticket closes, and the worktree is tidied away.

**Worktrees:** use Claude Code worktrees (`.claude/worktrees`), not plain
`git worktree`. They're the default workspace for all ticket-based development.

## CI

GitHub Actions on GitHub-hosted runners, in `.github/workflows/ci.yml`. Every PR into
`main`, and every push to `main`, runs lint, typecheck, the test suite and the build
for `app/`, each as its own step. A push to `main` then deploys — see **Deploying**.
`mockup/` is throwaway and is not checked.

**A PR is verified when `gh pr checks` is green**, and `main` will not take a merge
until the `Test` check has passed on a branch that is up to date with it. When `main`
has moved underneath a PR, `gh pr update-branch <number>` brings it level and the
check runs again. Nothing discovers checks on its own: a new check is a new step in
the workflow.

## Deploying

The pipeline deploys, and nothing else does. When a push to `main` passes `Test`, the
`Deploy` job publishes the build `Test` just checked to Pages — the same artifact, not
a rebuild. PRs never deploy, and there is no local deploy command. `main` never
carries built output — `dist/` is gitignored.

- The build reads the OAuth client ID from the repository variable
  `VITE_GOOGLE_CLIENT_ID` (`gh variable set`), not from `app/.env.local`. The run on
  `main` fails if it is unset, rather than publishing a site that cannot sign in.
- The base path is `/dance-video-looper/`, set in `app/vite.config.ts` for dev as well
  as build so the dev server exercises it too. `404.html` is a copy of `index.html`,
  emitted at build, so a reload on a route deeper than the root reaches the router
  instead of GitHub's 404.
- Sign-in on the deployed site needs its origin registered on the OAuth client, which
  is a Google Cloud Console step. Until it is done, sign-in fails in a way that looks
  like the dancer declining consent.

## Gotchas

- **Never let a module and a component differ only in case.** `savedLoops.ts` and
  `SavedLoops.tsx` are *the same path* on macOS, so `import { SavedLoops } from
  './SavedLoops'` silently resolved to the pure module and React was handed an
  `undefined` component — the error names neither file. The pair here is
  `savedLoops.ts` + `SavedLoopsPanel.tsx`. CI can't catch it: on its Linux runner the
  two are different paths, so the import resolves correctly and the check goes green.
  That is the trap — it breaks only on a Mac, and only at render.

## Constraints

- **No backend, no serverless function.** If something seems to need one, that's a
  finding — report it, don't build it.
- **The app never touches Instagram.** Every anonymous route to a reel's mp4 is
  closed, and a browser can't supply auth cross-origin. Clips are downloaded by
  hand with existing tools. This is settled — don't relitigate it.
- **Drive scope stays `drive.file`.** The broader scopes are restricted and would
  need a Google security assessment. Consequence: the app only sees files it
  created, so every clip must be uploaded through the app.
- **Cache-first.** A ~9MB clip takes ~7s to download before it plays. Cache clips
  and metadata locally; it also covers a studio with bad signal and absorbs the
  hourly token-renewal popup.

## Gitignored on purpose

- `*.mp4` — **no video is committed anywhere in this repo.** Clips live in Google
  Drive, which is what the storage layer is for, and any clip on hand locally is
  someone else's content, so it is not published here. Drop your own file into
  `app/public/` or `mockup/public/` to have something to play against. Don't
  commit one, and don't re-add a tracked sample.

  There used to be one exception, `app/src/demo/demo-clip.mp4` (#33): Thomas's own
  footage, which demo mode played. It went with demo mode (#77); visitors now land
  on a showcase of YouTube videos, of which nothing is hosted here. Git history
  still holds the file, as it holds anything once pushed. Any clip of his own
  published again would need the same care it had: strip the audio unless it is
  his own, and **strip the metadata** (`ffmpeg -map_metadata -1`), because a phone
  video carries GPS coordinates.

  **A clip in `public/` must never reach the live site.** Vite copies `public/`
  wholesale into `dist/`, so a build on this machine carries whatever clip is sitting
  there. Only the pipeline deploys, and it builds from a clean checkout where no clip
  exists — so a clip can only get out by being committed, and that is why this rule
  holds. Don't add a local deploy route back. Publishing someone else's video is the
  one mistake here that cannot be taken back.
- `PLAN.md` — scratch, lives and dies inside a worktree.
- `.claude/`, all but `skills/` and `agents/` — worktrees, local settings, commands
  and hooks. The skills and agents are tracked, and came in from the public snapshot
  `thomashoddinott/claude-code-skills-27092026`. No earlier version of them has been
  committed here, and none should be: the earlier set predates the redaction pass
  that produced the snapshot.

## Git

**Do not commit or push unless Thomas explicitly asks.**
