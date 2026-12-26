# Chapter 2 — Discovering Domain Knowledge

*Learning Domain-Driven Design*, Vladik Khononov (O'Reilly, 2021). Chapter 2, PDF
pages 47–58. Margin notes: the reader's annotations, paraphrased.

### Software solves business problems; the developer's understanding is what ships

- Business problem, broad sense: optimising workflows, cutting manual labour,
  managing resources, supporting decisions, managing data. Not a riddle solved once.
- Exists at two levels: the business domain and each subdomain.
- Brandolini: what reaches production is the developers' understanding, or
  misunderstanding, not the experts' knowledge.
- Brandolini: software development is a learning process; working code is a side
  effect. Margin note: brilliant.
- Software has to mimic the domain experts' mental models. Without the reasoning
  behind a requirement, edge cases and missing concepts go unnoticed.
- Engineers do not become domain experts. They understand them and use their terms.

### Every translation between expert and code loses knowledge

- Usual flow: experts → mediators (analysts, product owners) → engineers.
- The chain (margin note: a nice diagram):

  ```
  domain knowledge → analysis model → software design model → source code
  ```

- Analysis model: describes the system's requirements, not the business domain
  behind them. Margin note: try an analysis model on the dance project.
- Effect: the game of Telephone. Wrong solution, or right solution to the wrong
  problem.
- Documents go out of date. The code is left to explain the domain to maintainers.

### Ubiquitous language: one language, shared by everyone, in the terms of the business

- Replaces the translations. Used by experts, engineers, product owners, designers.
- Margin note, before reading on: user stories have been an attempt at this.
- Business terms only. No technical jargon.
- Fits: "A campaign can be published only if at least one of its placements is
  active."
- Does not fit: the same rule stated as records in an active-placements table.
- Engineers who know only the technical version do not know why the rule exists.

### One term, one meaning; one meaning, one term

- Ambiguous term: "policy" = regulatory rule or insurance contract. Split into two
  explicit terms.
- People resolve ambiguity from context. Software does not.
- Synonyms: user, visitor, administrator, account. They usually hide different
  concepts: a visitor and an account behave differently.
- Each term is used in its own context.

#### Case study

> [!TIP]
> - Domain expert: the owner, a hobbyist dancer with basic music theory.
> - 8 count: the dancer's term. Teachers use it; a beginner learns it in class.
> - Synonym: the Loop Finder says "Find the 8 count", then names the results "Bar 1",
>   "Bar 2". One concept, two terms.
> - "Bar" is a musician's term, and wrong here: in 4/4 a bar is 4 beats, so an
>   8 count is two bars.
> - Ambiguous term: "group" = clips filed together, or 8 counts joined together. Two
>   functions in the code are both named `groupsOf`.
> - Vocabulary:
>   - 8 count: 8 beats, the unit the Loop Finder cuts a clip into.
>   - Loop: a stretch to repeat. One 8 count, several joined, or framed by hand.
>   - Group: clips filed together. Nothing else.
>   - Figure (*figura*): a recognisable piece of a dance. Not in the app: it cannot
>     tell whether joined 8 counts make a figure.
>   - Routine: the whole choreography, several figures.
> - Synonym: "demo" in the code, "showcase" in the notes. Keep showcase.
> - Result: "Bar 1" → "8 count 1"; "Bars 2–3" → "8 counts 2–3". Not renamed yet.

### A model is a simplification with a purpose; the language is a model of the business domain

- Emphasises some aspects, ignores others. Not a copy of the real world.
- Maps: a subway map cannot measure distance; a world map has no subway stops.
- Effective model: only the details its purpose needs. Too few or too many: a bad
  abstraction.
- Dijkstra: abstraction is a level at which one can be precise, not vague.
- Contents: entities, behaviour, cause and effect, invariants. Enough to build the
  system, not everything the expert knows.

### The language is cultivated continuously: by conversation first, tools second

- Only reliable check of understanding: talking to domain experts in their language.
- Used everywhere: requirements, tests, documentation, source code. Evolves with
  each new insight.
- Glossary: works for nouns. Does not capture behaviour (rules, assumptions,
  invariants).
- Behaviour: use cases, Gherkin tests (Given / When / Then). Experts can read them;
  they will not write them. Margin note: look into Gherkin specs alongside the user
  stories.
- To read (margin note): [Traditional vs Gherkin user stories](https://scotty-dubs.medium.com/traditional-vs-gherkin-user-stories-bebe4f65ef7a).
- Tools support the language. They do not replace using it.
- Much of the knowledge is tacit. Asking questions exposes gaps and conflicts in the
  experts' own understanding, so the model is co-created. Margin note: about half the
  time, the experts do not know or do not agree.
- Existing project: a language is already in use, possibly a technical one. Fix it
  first where it is easy to control: documentation and code.

#### Case study

> [!TIP]
> - Behaviour: the Loop Finder cuts a clip into loops. Ticket #121 carries a story; the
>   use case and `docs/user-stories/` do not mention it.
> - The same behaviour, written both ways, with the vocabulary from point 4:
>
> Gherkin:
>
> - **Scenario:** Cut a clip into loops from one 8 count
> - **Given** a clip that opens with a few seconds of walking on
> - **And** the dancer has marked the first 1 and found the 8 count
> - **When** the dancer confirms the 8 count
> - **Then** the clip is cut into 8 counts, from the first 1 to the end
> - **And** the walk-on is not part of any of them
> - **And** an 8 count cut short by the end of the clip is left out
>
> User story:
>
> As a dancer, I want to find the 8 count once and have the whole clip cut into loops,
> so that I can practise each 8 count without framing every loop by hand.
>
> - Every whole 8 count from the first 1 to the end becomes a loop.
> - Nothing before the first 1 becomes a loop.
> - An unfinished 8 count at the end is left out.
>
> Compared:
>
> - User story: who wants it and why. Gherkin: one concrete example of what happens.
> - The Gherkin has no "why". The story has no worked example.
> - Not rivals: a scenario can serve as a story's acceptance criterion. The stories in
>   `docs/user-stories/` already use Given / when / then for theirs.
> - Tried out: Loop Finder scenarios run by Cucumber, on an unmerged branch.
>   [PR #138](https://github.com/thomashoddinott/dance-video-looper/pull/138),
>   [pipeline run](https://github.com/thomashoddinott/dance-video-looper/actions/runs/51931204236),
>   [report](ch02-cucumber-report.html) (download it and open it in a browser).
> - The scenarios test the app's own functions, not copies:
>   [lines 6–7 of `loop_finder.steps.ts`](https://github.com/thomashoddinott/dance-video-looper/blob/a4ebe8ff5622051ed5e4aa264a4400e7b7eeec6e/app/features/steps/loop_finder.steps.ts#L6-L7)
>   import them from `loopFinder.ts`. The rest of that file connects each Gherkin line
>   to a function call.

My 2 cents, stories are easier to review. Gherkin seems like a PITA to hand over to a client **yet the integration with Cucumber could be a winning factor**

### Exercise

- [ ] Write `GLOSSARY.md` in the repo root: the app's ubiquitous language.
- [ ] Point `CLAUDE.md` at it: all naming goes through the glossary.
- [ ] Sweep the repo: complete the glossary, then rename code and docs to match.
