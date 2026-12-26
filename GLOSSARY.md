# Glossary

The app's ubiquitous language: one meaning per word, one word per meaning. The words
are the dancer's, not the programmer's. The same words go in the interface, the code,
the tests, the tickets and the docs.

Experimental, from *Learning Domain-Driven Design* (`docs/learning-ddd/`, chapters 2
and 3). One glossary for the whole app: one domain expert, one language, one bounded
context.

## People

| Term | Meaning | Not |
|---|---|---|
| **Dancer** | Who the app is for. Signed in, with clips of their own. | user |
| **Visitor** | Somebody signed out, looking at the showcase. | guest, user |

## Music and dance

| Term | Meaning | Not |
|---|---|---|
| **Count** | One beat, as a dancer says it: 1 to 8. | |
| **8 count** | Eight counts, starting on a 1. What the Loop Finder cuts a clip into. | bar (a musician's word, and 4 beats in 4/4) |
| **Figure** | A recognisable piece of a dance (*figura*). Not a thing in the app: it cannot tell whether joined 8 counts make one. | |
| **Routine** | A whole choreography, made of figures. Not a thing in the app. | |
| **Style** | What a clip is danced to: salsa or bachata. A clip may have none. | |

## Clips

| Term | Meaning | Not |
|---|---|---|
| **Clip** | A video in the app: the dancer's own file, or a YouTube video. | |
| **Clips** | The screen that holds every clip. | library, gallery |
| **Group** | A loose label the dancer files clips under: a class, a channel, a practice partner. A clip is in one or none. Only ever clips, never 8 counts. | |
| **Showcase** | The clips and loops a visitor sees, shipped with the site. | demo |

## Loops

| Term | Meaning | Not |
|---|---|---|
| **Loop** | A stretch of a clip to repeat, from A to B. One 8 count, several joined, or framed by hand. | group (of 8 counts) |
| **A**, **B** | Where a loop starts and ends. | |
| **Saved loop** | A loop kept with its clip: a name, A, B, a speed, perhaps a note. | |
| **Note** | What the dancer keeps forgetting on a loop, shown while it plays. | |
| **Chain** | Saved loops ticked to play as one, from the earliest start to the last end. Not saved. | |

## Loop Finder

| Term | Meaning | Not |
|---|---|---|
| **Loop Finder** | Cuts a whole clip into loops from one 8 count found by hand. | |
| **First 1** | Where the first 8 count starts. Anything before it is not an 8 count. | |
| **Join**, **split** | Make neighbouring 8 counts one loop, or separate them again. | |
| **Wiggle** | How far a loop reaches past its 8 counts, half before and half after. | |
| **Lead-in**, **run-on** | The reach before the first 1 of a loop; the reach after its last 8. | |

## Not renamed yet

- `app/src` still says *library* for the clips screen and what it holds.
- `app/src` still says *demo* for the showcase.
- The Loop Finder still says *bar* for an 8 count, and *group* for joined ones.
