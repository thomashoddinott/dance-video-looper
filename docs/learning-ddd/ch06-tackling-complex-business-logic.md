# Chapter 6 — Tackling Complex Business Logic

*Learning Domain-Driven Design*, Vladik Khononov (O'Reilly, 2021). Chapter 6, PDF
pages 101–124. Margin notes: the reader's annotations, paraphrased. Examples:
everyday ones where the book's are code.

### Domain model: for complex logic, where rules must hold at all times

- Origin: Fowler named the pattern; Evans supplied its building blocks (value
  objects, aggregates, domain services). Margin note: highlighted.
- For complicated state changes and invariants: rules that must be true at every
  moment. Not CRUD.
- Book example: help desk tickets. Priorities, response deadlines, escalation,
  automatic reassignment and closing, all depending on each other.
- Everyday example: a bank account. The balance never goes below the overdraft
  limit, whoever withdraws and however.
- Data and behaviour together: the object holding the data enforces its rules.
- Plain objects: no database or framework code inside the model.
- Names follow the domain's language, so the code reads like the experts talk.

#### Case study

> [!TIP]
> - Closest to the ticket: the Loop Finder. Nothing else in the app.
> - About ten rules: first tap = the 1; each tap after ends an 8-count; length =
>   average of the taps; grid from the first 1 to the clip's end; a last 8-count
>   within 0.01 s of the end counts; joined 8-counts make one loop; each loop
>   reaches past itself by the wiggle (50%: in on 7 8, out on 1 2); never past
>   the clip; tempo = 8 × 60 ÷ length; names "8 counts 2–4".
> - Dependent: change the tapped length and the grid, every loop's A and B, the
>   reach and the tempo all change.
> - Unlike the ticket: no lifecycle. Everything is calculated from two taps;
>   nothing changes state over time.
> - Lifecycle example: an online order. Placed, paid, shipped, returned; no
>   shipping unpaid; no return after 30 days.
> - Shape: read-only values and plain functions, no database (loopFinder.ts).

### Value object: defined by its values, never changed, only replaced

- No id. Two objects with the same values are the same thing. Everyday examples:
  a colour (red is 255, 0, 0); a €10 note (any one will do); a date.
- Immutable. Changing a value gives a new value: red mixed with green is a new
  colour, yellow; red stays red.
- Validates itself when created, so an invalid one cannot exist. An email address
  value cannot hold "not-an-email".
- Holds the logic about its values: a height converts between cm and feet; an
  amount of money rounds correctly.
- Replaces primitive obsession: phone numbers, emails, country codes kept as plain
  strings, with the validation repeated wherever they are used.
- When: whenever possible. Money above all.

#### Case study

> [!TIP]
> - Value object: a loop's range, A to B. Two loops from 2.0 s to 4.0 s have the
>   same range. Entity: the saved loop. Same range, different ids: two loops.
> - Today: two plain numbers, a and b. The rule (A before B, at least 0.2 s,
>   inside the clip) is checked in three files.
> - Drift: the Loop Finder (#121) copied the rule inline. It keeps the 0.2 s
>   minimum, drops "inside the clip": a tap in the clip's last 0.2 s puts B past
>   the end.
> - As a value object: the range checks itself once, when created. No file can
>   make an invalid one; nothing to copy.
> - The weights know the technique; the first agent wrote "the one place a
>   boundary moves". A later ticket bypassed it. A convention lasts while it is
>   remembered; a value object is a guarantee.

### Entity and aggregate: an identity that lasts, and a boundary that guards consistency

- Entity: has an id that never changes, while its other data does. Two people
  named Dave are two people; a person who changes name is the same person.
- Entities are not used alone, only inside aggregates.
- Aggregate: a group of entities and values that must stay consistent together.
  Everyday example: an order and its lines. The total always matches the lines;
  no line is added after shipping.
- One way in: the aggregate root. Outsiders may read; only the root's commands
  ("add a line", "escalate") change anything.
- Saved all or nothing, one aggregate per transaction. Needing two in one
  transaction means the boundaries are wrong.
- A version number guards against two saves at once: a save goes through only
  if the version is still the one read.
- The code around it is a transaction script: load the aggregate, run one
  command, save it.
- The grouping follows the business rules, not the database. Margin note:
  highlighted.

#### Case study

> [!TIP]
> - Saved as one unit, with a version check: loops.json. It acts as the
>   aggregate.
> - Entities inside: each saved loop (an id that never changes). Values inside:
>   its range, speed, name, note.
> - Commands: append a loop, replace a loop, drop a loop, add a note, stamp "last
>   opened" (loopsChange.ts). Plain functions over data, not methods on an object.
>   The book: the ideas hold for functional code too.
> - Around it, a transaction script: load loops.json, apply one command, check the
>   version, write. The book's escalation example has the same four steps.
> - Version check: the book's agg_version. Drive cannot check and write in one
>   step, so a one-round-trip race remains (Chapter 5).
> - Unlike the book: one file holds every clip's loops, so every save rewrites all
>   of them. Boundary question: point 4.

### Aggregate boundary: small, holding only what a rule needs exactly up to date

- Test: would a rule go wrong if this data were a little out of date? Yes: inside
  the aggregate. No: outside, referenced by id.
- Book example: a ticket is reassigned if the agent has not read new messages in
  time. Read/unread must be exact, so messages are inside. The customer is
  outside.
- Eventual consistency: data that catches up after a delay. A pending payment in a
  banking app.
- Everyday example: an overdraft check needs the exact balance (inside); a monthly
  statement can lag a day (outside).
- Reference by id, plainly: a ticket stores the customer's number, not the
  customer. Like a phone number in a diary: editing the diary cannot change the
  friend. Each aggregate stays separately saved.
- Margin note: asked for a plain explanation of reference by id.
- Not database detail: which facts must agree at the same moment is a business
  question, answered with the domain experts. Margin note: read as database
  logic, link to DDD unclear.

#### Case study

> [!TIP]
> - Test: saving a loop on one clip needs no other clip's loops up to date. Each
>   clip's loops could be their own aggregate.
> - Today: one loops.json for every clip, one version check for the whole file. A
>   save on clip X can be refused because clip Y changed on the other device.
> - The code's own comment: a file per clip would narrow what a concurrent write
>   can damage. Open spike #44 asks the same question.
> - Reference by id: loops.json stores a clip's id, not the clip. Name, style and
>   group live on the clip's Drive file, saved on their own.
> - Decision: keep one file for now. One dancer, a small file, rare conflicts
>   (Chapter 5: be pragmatic). #44 stays deferred.

### Domain events and domain services

- Domain event: a message about something that happened, named in the past tense
  ("ticket escalated", "payment received"). Other parts of the system subscribe
  and react.
- Domain service: stateless logic that fits no single aggregate or value object,
  usually reading several. Book example: an agent's response deadline, from the
  ticket, the department's policy and the agent's shifts. Margin note:
  highlighted.
- A domain service may read several aggregates; it still changes at most one per
  transaction.
- "Service" here is unrelated to microservices: just an object holding logic.

#### Case study

> [!TIP]
> - Domain event: "clip added" → its tile appears in the gallery.
> - In the code: no event. The function that adds the clip draws the tile itself
>   (useLibrary.ts). The still is made later, the first time the clip is opened.
> - Enough here: one screen, few reactions; React redraws the gallery when the
>   library changes. Events pay off when the part that acts should not know who
>   reacts: across components or systems (Chapter 9).
> - Domain service: the Loop Finder's arithmetic. No state; reads the taps and
>   the clip's length; returns loops. Belongs to no single saved thing.

### Why it works: fewer free values, less complexity; core subdomains only

- Complexity = how hard a system is to predict and control.
- Degrees of freedom = the values needed to describe its state. Five independent
  values: five. Three of them calculated from the other two: two.
- Each enforced rule removes a degree of freedom. Value objects and aggregates
  enforce rules, so they make the system more predictable.
- No outside code can change their state, so the logic is not duplicated around
  them.
- Complex logic means a core subdomain: the domain model is for core.
  Supporting subdomains keep Chapter 5's patterns.

#### Case study

> [!TIP]
> - Loop Finder: two degrees of freedom. Where the first 1 is (the first tap); how
>   long an 8-count lasts (the average gap between taps).
> - Taps: 1 + n presses for n 8-counts, so n gaps. Input only: they reduce to the
>   two numbers.
> - Calculated, not free: the tempo (8 × 60 ÷ length), the grid of 8-counts, every
>   loop's A and B.
> - Choices on top: the wiggle, and which 8-counts are joined.
> - The #147 bug added a freedom the rule forbids: B past the clip's end. The fix
>   removes it.
> - Domain model for core only: the Loop Finder is the core, and the only
>   candidate (point 1).
