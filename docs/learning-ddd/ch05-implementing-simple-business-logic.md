# Chapter 5 — Implementing Simple Business Logic

*Learning Domain-Driven Design*, Vladik Khononov (O'Reilly, 2021). Part II opener
and Chapter 5, PDF pages 87–100. Margin notes: the reader's annotations,
paraphrased.

### Business logic is the reason software exists; how to implement it depends on the subdomain

- Part I: what and why. Part II: how. Chapters 5–7: business logic patterns.
  Chapter 8: architecture. Chapter 9: communication between components.
- A fast database and a good interface are worth nothing if the software is not
  useful to the business.
- Subdomains differ in complexity, so the patterns differ. Chapter 5: two patterns
  for simple logic.

### Transaction script: one procedure per public operation, all or nothing

- A system's public interface = a set of business transactions its consumers can
  run.
- Each operation is a plain procedural script. It may call the database directly
  or through a thin layer.
- The one requirement: transactional behaviour. An operation succeeds or fails; it
  never leaves the data invalid.
- On failure: roll back, or run a compensating action.

### Transaction script is the easiest pattern to get wrong

- Many production data-corruption bugs trace back to broken transactional
  behaviour.
- No overarching transaction: two updates, a failure between them, half the change
  lands. Fix: one database transaction around both.
- Distributed transaction: a database write, then a message published to a bus.
  The two cannot share a transaction. Fixes come later: CQRS (Chapter 8), outbox
  (Chapter 9).
- Implicit distributed transaction: the caller is the second participant. The
  operation succeeds, the reply is lost, the caller retries, the effect happens
  twice (a visit counter goes up by 2).
- Fixes for the retry: make the operation idempotent (same result however many
  times it runs), or use optimistic concurrency (write only if the value is still
  the one read).

### When to use transaction script: supporting subdomains, never core

- Fits simple procedural logic: ETL (extract, transform, load).
- Fits supporting subdomains, adapters to generic subdomains, and anticorruption
  layers (Chapter 9).
- Advantage: simplicity, few abstractions, low overhead.
- Drawback: as logic grows, it is duplicated across operations, and the copies
  drift apart. Never for core subdomains.
- Sometimes called an antipattern. Still the foundation of every later pattern:
  each keeps a procedure per operation with all-or-nothing behaviour. Margin note:
  unclear on first read.

### Active record: simple logic over complex data structures

- An object wraps a database row, holds the data access (CRUD), and may hold
  simple logic.
- For data with relationships (one-to-many, many-to-many), where plain scripts
  would repeat the mapping code everywhere.
- Business logic still sits in transaction scripts; they manipulate active records
  instead of the database.
- Data and behaviour stay separate: public getters and setters, state changed from
  outside.
- Same fit as transaction script: supporting subdomains, generic integrations,
  model transformations.
- Also called the anemic domain model antipattern. The author: a tool, fine for
  simple logic. A heavier pattern on simple logic adds accidental complexity.
- The pattern, not the Active Record framework.

### Be pragmatic: consistency is a business decision

- Consistency guarantees can be relaxed, especially at high scale.
- Test: is one bad record in a million a showstopper for the business? IoT example:
  billions of events a day, 0.001% duplicated or lost.
- Cutting corners is acceptable once the risks and business impact are assessed.
- Summary: transaction script for simple, ETL-like operations; active record when
  simple logic meets complex data. Margin note: case-study candidate for the app.
