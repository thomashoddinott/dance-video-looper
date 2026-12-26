# Chapter 3 — Managing Domain Complexity

*Learning Domain-Driven Design*, Vladik Khononov (O'Reilly, 2021). Chapter 3, PDF
pages 59–74. Margin notes: the reader's annotations, paraphrased.

### Experts in one company can use the same word for different things

- Telemarketing company, the word "lead":
  - Marketing: an event. Somebody showed interest and left contact details.
  - Sales: a long-running process. The whole life of a sale.
- Neither is wrong. Each fits its department's work.
- People tell them apart from context. Code cannot.
- One shared model fails either way: too complex for marketing, or too simple for
  sales.
- Usual fix 1: one model for the whole company, drawn as a giant entity relationship
  diagram. Suitable for everything, effective for nothing. Margin note: looks
  familiar.
- Usual fix 2: prefixes, "marketing lead" and "sales lead". Easy to pick the wrong
  one, and nobody says them aloud, so the code drifts from the language.

### Bounded context: the boundary inside which each word has one meaning

- DDD's fix: split the language into smaller ones. Each applies inside its own
  explicit boundary, its bounded context.
- Margin note: Figure 3-3 was not clear. In plain words:

  ```
  Before: one language                After: two bounded contexts

  ┌──────────────────────────┐        ┌─ Marketing ────┐  ┌─ Sales ────────┐
  │ lead = an event?         │        │ lead =         │  │ lead =         │
  │ lead = a sales process?  │   →    │ an event       │  │ a sales process│
  └──────────────────────────┘        └────────────────┘  └────────────────┘
      two meanings: conflict              one meaning in each: no conflict
  ```

- The word stays "lead" in both. The boundary says which meaning applies.
- Margin note, the point to know 100%:
  - Experts' models conflict → split the language into bounded contexts.
  - Inside one context: a word has one meaning.
  - Across contexts: the same word can have different meanings.
- Refines Chapter 2: "ubiquitous" means everywhere inside the bounded context, not
  everywhere in the company.
- A model needs a boundary. Without one it grows into a copy of the real world.

#### Case study

> [!TIP]
> - Same word, two meanings: "group" = clips filed together (Clips screen), or
>   8 counts joined together (Loop Finder code).
> - Looks like "lead". Is not:
>   - "Lead": marketing and sales both say it. Two real languages → two bounded
>     contexts.
>   - "Group" for joined 8 counts: only the code said it. The dancer did not know the
>     word was there.
> - Test: do people use the word both ways, or only the code?
>   - People → draw a boundary.
>   - Only the code → rename.
> - Result: renamed
>   ([PR #142](https://github.com/thomashoddinott/dance-video-looper/pull/142)). Joined
>   8 counts are a loop. "Group" is only for clips, a deliberately loose label: a
>   class, a channel, a practice partner.
> - The app: one domain expert, one language, one bounded context. One
>   [`GLOSSARY.md`](../../GLOSSARY.md) for all of it.

### Size: as big as is useful, no rule

- Consistency of the language sets the widest possible boundary. Smaller is a choice.
- Wide: harder to keep the language consistent.
- Small: more integration work between contexts.
- Reasons to split further: a new team, a separate release cycle, separate scaling.
- Do not split use cases that work on the same data. Every change would then touch
  several contexts and need them deployed together.

### Subdomains are discovered; bounded contexts are designed

- Subdomain: part of the business. Set by business strategy, found by analysis.
- Bounded context: part of the solution. Drawn by the engineers.
- The same business can be cut in several ways:
  - One context for everything. Can work for a small system.
  - One context per conflicting language.
  - One context per subdomain.
- One-to-one is reasonable, not required. One subdomain can have several models, each
  for a different problem.

### A bounded context is also a physical boundary and an ownership boundary

- Physical: its own service or project, built, versioned and released independently.
  Can use its own technology.
- Several subdomains inside one context: separated logically, by modules or packages.
- Ownership: one context, one team. Never two teams on one context.
- One team can own several contexts.
- Good fences make good neighbours: teams agree explicitly how their contexts connect,
  instead of assuming.

### Bounded contexts exist in real life

- Semantic domain: an area of meaning and the words used in it. "Port" and "monitor"
  differ between hardware and software.
- Tomato: a fruit in botany; a vegetable in cooking; a vegetable for US import tax,
  by an 1893 Supreme Court decision.
- Newton and Einstein: contradictory models of gravity, each useful in its context.
- Fridge: a piece of cardboard cut to its base checks whether it fits through the
  door; a tape measure checks the height. Two simple models beat one complex one.
