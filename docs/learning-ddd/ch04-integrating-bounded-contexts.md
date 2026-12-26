# Chapter 4 — Integrating Bounded Contexts

*Learning Domain-Driven Design*, Vladik Khononov (O'Reilly, 2021). Chapter 4, PDF
pages 75–86. Margin notes: the reader's annotations, paraphrased.

### Bounded contexts evolve independently but must work together. Where they touch: a contract

- A system is made of parts that interact, so contexts always have touchpoints.
- Two contexts, two languages. The contract has to settle which one is used.
- The right pattern depends on how the teams work together, not on the technology.
- Margin note: these names are all important glossary.

  | Pattern | In one line | Teams |
  |---|---|---|
  | Partnership | Tell each other, adapt together | Cooperate |
  | Shared kernel | Share one small piece of model | Cooperate |
  | Conformist | Consumer accepts the supplier's model | Supplier has the power |
  | Anticorruption layer | Consumer translates the supplier's model | Supplier has the power |
  | Open-host service | Supplier publishes a model made for consumers | Consumer has the power |
  | Separate ways | Do not integrate; duplicate | Do not cooperate |

### Partnership: two teams adapt to each other as they go

- One team announces an API change; the other adapts. No drama.
- Neither side dictates the language of the contract.
- Needs: good communication, commitment, frequent syncs, continuous integration.
- Poor fit for teams in different places.

### Shared kernel: one small model, owned by several contexts

- Example: a company's own user-permissions model, used and changed by every context.
- A change to its code reaches every context at once. Margin note: sounds tricky.
- Every change must run the integration tests of every context that uses it.
- Keep it small: ideally only contracts and the data passed between contexts.
- Use only when duplicating costs more than coordinating. The more the model changes,
  the more duplicating costs, so it suits core subdomains.
- Breaks the rule "one context, one team". An exception, to be justified:
  - Teams that cannot manage a partnership: geography, politics.
  - Modernising a legacy system bit by bit. Temporary.
  - One team that owns several contexts and wants the contract explicit.

### Customer–supplier: the supplier is upstream, the consumer downstream, and one of them has the power

- Each can succeed without the other, so one side usually dictates the contract.
- Conformist: take it or leave it, and the consumer takes it.
  - Typical supplier: an external provider, or a team with political weight.
  - Fine when the model is an industry standard, or good enough.
- Anticorruption layer: the consumer translates the supplier's model into its own.
  - When the consumer is a core subdomain.
  - When the supplier's model is messy or inconvenient. Conform to a mess and become
    one. Typical: legacy systems.
  - When the supplier's contract changes often. Only the translation has to change.
- Open-host service: the reverse. The supplier translates, to protect its consumers.
  - Its public model is the "published language", separate from its internal model.
  - Can publish several versions at once, so consumers migrate gradually.

#### Case study

> [!TIP]
> - Upstream: Google Drive, YouTube, Google sign-in. Downstream: the app, with no power
>   over any of them.
> - Pattern: anticorruption layer (ACL), one per supplier.
>
> ```mermaid
> flowchart LR
>   app(["Dance app<br/>clips, loops, groups"])
>   app -- "ACL: driveClips.ts" --> drive(["Google Drive (OHS, v3)<br/>files"])
>   app -- "ACL: youtubeSurface.ts" --> yt(["YouTube<br/>player, video ids"])
>   app -- "ACL: gisTokenSource.ts" --> gis(["Google sign-in<br/>tokens"])
> ```
>
> - Drive: a file (`appProperties`, `createdTime`) → a clip (style, group, day added).
> - YouTube: its player → the same controls as a video file. The player screen drives
>   both the same way.
> - Sign-in: Google's response → signed in, or a reason why not.
> - A supplier's change still breaks the layer. The gain: it breaks in one place, not
>   across the app.
> - Drive also protects its consumers: a versioned public API (`v3`), an open-host
>   service.
> - Leak: a clip carries `driveId` and Drive's checksum. Accepted: needed to find the
>   file and to check the cached copy.

### Separate ways: duplicating is cheaper than working together

- Teams cannot communicate or agree: size, politics.
- Generic and easy to add locally. Example: a logging framework.
- Models so different that translating costs more than duplicating.
- Never for a core subdomain.

### Context map: a drawing of the contexts and how they integrate

- Margin note: worth keeping.

  ![Context map: Marketing, CRM and the contexts they integrate with](ch04-context-map.png)

  *Figure 4-8, Learning Domain-Driven Design, V. Khononov (O'Reilly, 2021).*

- Reading it:
  - `U` / `D`: upstream (supplier) / downstream (consumer).
  - `ACL`: anticorruption layer, on the side that translates. CRM protects itself from
    the ads publisher and the legacy system.
  - `OHS`: open-host service, on the supplier. SQS publishes a model for its consumers.
  - Red overlap: shared kernel, between the legacy system and Billing.
- Shows three things: the overall design, how the teams communicate, and
  organisational problems. If every consumer of one team builds an anticorruption
  layer, look at that team.
- Start it with the project. Each team keeps its own links up to date.
- Can be kept as code with Context Mapper. Margin note: try it at work.
- Limit: two contexts can be linked by more than one pattern at once.

### Exercise

- [ ] Try [Context Mapper](https://contextmapper.org/): write the app's context map from
  the case study as code, and generate the diagram.
- [ ] Then do the same for a work project. Keep it out of this repo, which is public.
