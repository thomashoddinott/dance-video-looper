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
