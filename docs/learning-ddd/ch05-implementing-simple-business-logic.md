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

#### Case study

> [!TIP]
> - Business logic: thin. Most of the app is interface features.
> - Rules: a loop is at least 0.2 s and inside the clip; a new loop is "Loop N";
>   a save never overwrites another loop (#71); a deleted loop never returns from
>   another device; the Loop Finder's 8-count bars, tempo, setup padding.
> - Where: small modules apart from the screens (loopRange, savedLoops,
>   loopsChange, loopFinder).
> - Rules that matter most: the ones protecting the loops, the asset.

### Transaction script: one procedure per public operation, all or nothing

- A system's public interface = a set of business transactions its consumers can
  run.
- Each operation is a plain procedural script. It may call the database directly
  or through a thin layer.
- The one requirement: transactional behaviour. An operation succeeds or fails; it
  never leaves the data invalid.
- On failure: roll back, or run a compensating action.

#### Case study

> [!TIP]
> - Public operations that change data: rename a clip; set a style or group;
>   add, update or delete a loop; add a note; open a clip ("last opened");
>   upload a clip; delete a clip.
> - One write: rename (Drive file name); style, group (Drive file labels); loops,
>   notes, last opened (loops.json).
> - Several writes: upload (grid, Drive file, thumbnail); delete (local cache,
>   Drive file).
> - Upload failure: the tile is taken back off the grid. A compensating action,
>   not a rollback: the tile was already visible.
> - Delete: safe ordering. Local copy first, then Drive. A failure leaves the
>   clip in the library; cost: one re-download.
> - Rollback vs compensation: a rollback discards changes nobody saw; a
>   compensation is a new action undoing a visible one (bank: refund).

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

#### Case study

> [!TIP]
> - Case 1, no overarching transaction: the first loop save creates loops.json,
>   then writes into it. A failure between leaves an empty file. Handled: an empty
>   file reads as no loops.
> - Case 2, distributed: deleting a clip touches the local cache and Drive. No
>   shared transaction. Handled by safe ordering.
> - Case 3, implicit distributed: Drive saves a loop, the reply is lost, Save is
>   pressed again, the loop is saved twice. withLoop appends without checking the
>   id. Not handled. Fix: idempotent append (skip an id already in the file).
> - Optimistic concurrency: loops.json is re-checked for a newer version just
>   before each write. Drive has no conditional write, so a one-round-trip race
>   remains.
> - Test: one store, two writes → case 1. Two stores → case 2. One store, a
>   caller waiting on the reply → case 3.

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

#### Case study

> [!TIP]
> - Supporting parts as transaction scripts: saving a loop, upload, delete,
>   rename. Right fit.
> - Shell and rule: saving a loop = read loops.json, apply the change, check the
>   version, write (shell). withLoop, "append this loop" (rule).
> - Foundation: every pattern keeps one procedure per operation, all or nothing.
>   Later patterns move the rules into objects; the shell stays.
> - Not slow: low runtime overhead. The cost is maintenance: rules copied across
>   operations drift apart.
> - Core: the Loop Finder, plain functions over data (loopFinder.ts). Thin, so
>   "never for core" barely applies yet. If it grows (#107, extrapolating
>   8-counts): Chapter 6's domain model.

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

#### Case study

> [!TIP]
> - No active record: no database, no object that saves itself. Clips and loops
>   are plain data; separate functions write them to Drive.
> - The mapping problem exists (Drive file ↔ clip). Solved once, by a pair of
>   functions tested together (clipFromDriveFile, driveFileFor).
> - Elsewhere: Django models are active records. Each instance wraps a row and
>   saves itself; the logic sits in views or services.
>
>   ```python
>   from django.db import models
>
>   class Person(models.Model):
>       name = models.CharField(max_length=100)
>       email = models.EmailField()
>
>   person = Person(name="Ana", email="ana@example.com")
>   person.save()  # the object writes its own row
>   ```

### Be pragmatic: consistency is a business decision

- Consistency guarantees can be relaxed, especially at high scale.
- Test: is one bad record in a million a showstopper for the business? IoT example:
  billions of events a day, 0.001% duplicated or lost.
- Cutting corners is acceptable once the risks and business impact are assessed.
- Summary: transaction script for simple, ETL-like operations; active record when
  simple logic meets complex data. Margin note: case-study candidate for the app.

#### Case study

> [!TIP]
> - Accepted: the one-round-trip race on loops.json writes. One dancer, two
>   devices.
> - Accepted: a loop saved twice after a lost reply. Rare, visible, deleted in one
>   click.
> - Not accepted: one device's save wiping out another's (version check); a
>   deleted loop returning (merge rule). The loops are the asset.
> - The line: a bad record the dancer can see and fix is acceptable; a loop
>   silently lost or changed is not.
> - Scale: 0.001% = 1 in 100,000. Library: about 145 loops (September import).
