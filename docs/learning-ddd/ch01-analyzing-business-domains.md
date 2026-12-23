# Chapter 1 — Analyzing Business Domains

*Learning Domain-Driven Design*, Vladik Khononov (O'Reilly, 2021). Foreword to end
of Chapter 1, PDF pages 15–46. Margin notes: the reader's annotations, paraphrased.

### DDD starts from the business problem, not the code

- Goal: tackle complexity, reach clarity.
- About 70% of software projects miss time, budget or requirements ("software
  crisis"). Common cause in the research: communication. Margin note: confirmed.
- Layered architecture splits the technology. It does not define the business
  logic.
- Two parts: strategic design (what and why, Part I), tactical design (how, in
  code).
- Margin note: AI writes the code; the aim is to make it write well.

### Business domain: a company's main area of activity; subdomain: a fine-grained area of activity within it

- Business domain = the service provided to clients. FedEx: courier delivery.
- A company can have several (Amazon: retail, cloud) and can change them (Nokia).
- Subdomains depend on each other. Starbucks: coffee, plus real estate, hiring,
  finance.
- Three types: core, generic, supporting. Classified by business value, not
  technology.

#### Case study

> [!TIP]
> - Clients: dancers learning routines. Today: partner dancers (salsa, bachata).
> - Business domain: getting dancers from a lesson video back to practising.
>   Memorising is the dancer's work; the app removes the friction before it.
> - Possible second business domain: Brazilian Jiu-Jitsu solo drills. An addition
>   (Amazon), not a shift (Nokia).
>   - Clients: martial artists drilling solo at home.
>   - Service: a randomised, timed drill session; a short clip previews each drill.
>   - Reused: clip storage, YouTube links, playback, sign-in, the clip library.
>   - New core: the randomised, timed session. Not reused: the 8-count Loop Finder.
>   - Looping: core in dance, supporting in drills. Type set by business strategy,
>     not by the code.
> - Activities the business domain depends on:
>   - Outside the app: recording the lesson; space, time, discipline; a partner for
>     partner routines. Acknowledged, excluded.
>   - In the app: getting the clip in on the day; finding it days later; replaying
>     it until the routine comes back; cutting and saving a loop; drilling the loop.
>   - Implicit: clip storage, sign-in, the same clips on laptop and phone.

### Core subdomain: the source of competitive advantage. Complex, volatile, built in-house

- What the company does differently: inventions, optimisations, know-how. Uber:
  matching riders heading the same way. Google: search ranking.
- Not necessarily software. Jewellery maker: core = jewellery design, online
  shop = generic.
- Complex by necessity: a simple solution is easy to copy.
- Changes most often. Never finished.
- Not bought, not outsourced. Staffed with the most skilled people. Margin note: AI.

#### Case study

> [!TIP]
> - Competitors: the phone's video player (long lesson video, played end to end);
>   LoopTube (loops YouTube only).
> - Not core: slow-down and speed-up (competitors have it); storage (Google Drive's
>   15 GB free tier, generic).
> - Remaining candidates: setting a loop (A/B, keys, Loop Finder); the gallery; loop
>   organisation.
> - Complexity: low. An agent could reproduce any feature in minutes.
> - Know-how: the 8-count Loop Finder. Tempo averaged over tapped 8-counts; 1–2 beats
>   of setup padding before a figure. Rules from dancing, not from code.
> - Volatility: player 24 PRs, showcase/demo 14, gallery 10. Most-changed file:
>   PlayerScreen.tsx (29 commits). New ideas land on the player.
> - Side-business test: fails. No feature sells on its own today.
> - Result: no strong software core. Thin core: the Loop Finder's dance know-how.
>   Direction: player features that cut practice friction.
> - With AI writing code, the barrier to copying moves from code complexity to
>   domain knowledge.
> - Valuable, not core: the gallery (a still jogs memory); the showcase (serves
>   visitors, not dancers; more PRs than the gallery).
> - Storage blocks other clients: Drive works only for the owner (#112). Origin of
>   the app: 5 GB iCloud, large MOV files, clips cut down, full routines lost.

### Generic: complex, solved. Supporting: simple, obvious. Neither gives a competitive advantage

- Generic: the same in every company (authentication, encryption, accounting).
  Bought, or adopted as open source. Margin note: Odoo.
- Generic: "known unknowns". Changes through patches and new products.
- Supporting: CRUD and ETL. Logic is input validation and data reshaping.
- Supporting: no product to buy, so built in-house, cheaply (rapid-development
  framework, junior staff, outsourcing). Margin note: AI.
- Core = interesting problems. Generic = solved problems. Supporting = obvious
  problems.

#### Case study

> [!TIP]
> - Generic, adopted: Google Drive (storage), Google Identity Services (sign-in),
>   YouTube player, GitHub Pages and Actions; React, React Router; Mediabunny
>   (compression, loop MP4s, thumbnails); the browser's video element and IndexedDB.
> - Mediabunny compresses each upload (854 px, 1.4 Mbps). With Drive, it solves the
>   origin problem: large MOV files.
> - Supporting, built: the A/B looper and speed control (LoopTube has them; simple
>   to build); the gallery (search, styles, groups, ordering, rename, thumbnails);
>   loop sync (loops.json in Drive, local cache); the showcase; loop notes; sending
>   a loop.
> - Grey area: loop sync. Off-the-shelf sync exists; no backend and drive.file rule
>   it out. Constraints count as cost → supporting.
> - Same problem, different type: sync is generic with a backend, supporting
>   without one.
> - Review: the Loop Finder gets closer review than the gallery.
> - Staffing, updated for AI: an agent is the best available programmer. Scarce
>   resource: domain understanding. Domain experts on the most delicate parts.
>   Code review still catches unmaintainable code.

### Subdomain boundaries: found by analysis, coarse to fine, ending at coherent sets of use cases

- Not supplied by the business: a CEO has no list. Margin note: depends on how the
  question is asked.
- Start: departments. Then distil. Customer service → help desk, telephony
  (generic); shift scheduling (supporting); case routing (core).
- Stop: use cases sharing one actor, the same entities, related data (example:
  credit-card payment). Distil core fully; generic and supporting less.
- Core vs supporting: sellable as a side business → core. Complex rules and
  invariants → core; CRUD → supporting.
- Supporting vs generic: cheaper to build than to integrate → supporting.
- Business functions with no software: acknowledged, excluded.

#### Case study

> [!TIP]
> - Coarse start: two screens, gallery and player. Distilled:
>
>   ```
>   Gallery
>   ├── clip library: search, styles, groups, ordering, rename   supporting
>   ├── thumbnails                                               supporting
>   └── storage, sign-in                                         generic
>   Player
>   ├── Loop Finder                                              core
>   ├── A/B looper, speed                                        supporting
>   ├── loop notes, sending a loop                               supporting
>   └── playback                                                 generic
>   Loop sync                                                    supporting
>   Showcase                                                     supporting
>   ```
>
> - Stop rule: same actor, same things, same data → one subdomain. Device and place
>   do not count.
> - Setting and practising a loop: one subdomain. Same dancer, same clip and loops.
>   90% at home on the desktop; 10% outside on the phone. Matches UC-01.
> - Loop Finder: own data (tapped counts, tempo, bars), used only inside it. Output:
>   ordinary loops. Separate subdomain; core, so distilled fully.
> - Showcase: different actor (a signed-out visitor), own data (chosen videos and
>   loops, shipped with the site). Separate subdomain.
> - Storage, sign-in: generic. Not distilled further.

### Analysis order: business domain → core → generic → supporting → design decisions. Knowledge source: domain experts

- The worked examples use these four headings (margin note). Gigmaster: ticket
  sales; core: recommendations, anonymisation, mobile app. BusVNext: public
  transport; core: routing, analysis, app UX, fleet management.
- Decisions by type: core in-house, advanced techniques. Generic off the shelf.
  Supporting outsourced.
- Domain experts: the people who write the requirements, or the end users. Not
  analysts, not engineers.

#### Case study

> [!TIP]
> - Domain expert: the owner. Writes the requirements; is the end user. Self-taught.
> - Expert knowledge in the code: an 8-count is two moves of 4 beats (salsa: forward,
>   back; bachata: left, right). The Loop Finder cuts clips into bars on this rule.
> - Vocabulary (count, beat, move, phrasing): a ubiquitous language, Chapter 2.
> - Design decisions, book defaults:
>   - Core (Loop Finder): in-house, closer review (already in place, section 4).
>   - Generic: adopt before building. Open spikes in generic territory: #19 (frame
>     stepping, fps), #27 (scrubbing on the phone).
>   - Supporting: cheapest workable solution. Showcase: 14 PRs, more than the
>     gallery.
> - Decision: no new action. Hobby project.
