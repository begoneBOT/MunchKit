# MunchKit research · Can students retry what they missed tomorrow?

December 14, 2026 · Research notes · **Proposal only**

**Recommendation** · Investigate the gap between finishing a practice test and starting the next one. Students report limits on practice and difficulty switching tools. We still need to learn whether keeping only the missed questions is hard enough to justify a new tool.

## Evidence

| What happened | What it tells us |
| --- | --- |
| [A trainee with extensive notes](https://www.reddit.com/r/studytips/comments/1tln0dg/quizlet_replacement/) couldn't afford an upgrade after hitting practice limits. | [Quizlet's guide](https://help.quizlet.com/hc/en-us/articles/360030841732-Studying-on-Quizlet) lists limited free Learn rounds and one standard Test attempt per set. [Invited class members](https://help.quizlet.com/hc/en-us/articles/360030986971-Studying-with-Learn) can get free access on class sets. Ordinary flashcards remain available. |
| [A vocabulary learner](https://www.reddit.com/r/quizlet/comments/1u28gfz/i_wish_learn_s_write_mode_wasnt_so_buried/) found that getting a difficult word right once ended practice too early. Finding Write mode helped. | Some problems come from settings being hard to find. Ask students to demonstrate their current routine before proposing a replacement. |
| [A learner trying to switch](https://www.reddit.com/r/studying/comments/1vmylnc/quizlet_alternatives/) wanted to keep existing sets and found Anki intimidating. | [Quizlet allows creators to export their own terms and definitions](https://help.quizlet.com/hc/en-us/articles/360034345672-Exporting-your-sets). Assume no access to restricted decks or past scores. Import friction could be the bigger problem. |
| [A student working from PDFs](https://www.reddit.com/r/6thForm/comments/1nf7vzo) asked how to collect difficult questions and their answers digitally. [Other students](https://www.reddit.com/r/alevel/comments/1x8dj8b/do_you_guys_actually_track_your_mistakes_when/) described correction books or simply retrying questions. | Keeping mistakes for later appears in another study setting. Exam papers and vocabulary decks are different tasks. Test them separately. |

These are individual public accounts. They cannot establish how common the problem is or justify a subscription.

## What already works for free

- Quizlet lets learners [star hard terms manually](https://help.quizlet.com/hc/en-us/articles/360031172312-Studying-most-missed-terms-with-stars). Its [Progress feature](https://help.quizlet.com/hc/en-us/articles/360048803491-Using-Progress-for-targeted-studying) groups terms by answer history across activities and is included in Plus. Someone who remembers to star each miss may already have a workable solution.
- [Anki Custom Study](https://docs.ankiweb.net/filtered-decks.html) can show cards rated Again within a chosen number of days. Try this first with an existing Anki user. A time window may combine multiple sessions.
- [Knowt](https://knowt.com/learn-mode) advertises unlimited Learn rounds and flashcard imports.
- [OpenQuiz](https://github.com/ndunl075/OpenQuiz/blob/main/ARCHITECTURE.md) documents offline study, typed corrections and library backups. [Quizet](https://github.com/wietyy/quizet) puts misses into the next round.
- These are documentation findings. The unresolved question is how easily students can carry yesterday's misses into another session or tool. No hands-on comparison or student interviews have been conducted.

## GitHub issue draft · Discovery 01

**Title** · Can a student start tomorrow's practice with only yesterday's misses for free?

**Proposed home** · [MunchKit](https://github.com/begoneBOT/MunchKit) already handles CSV files and works offline. This is an early proposal and has no release date.

**Test before building**

1. Ask five students who recently used self-made sets to show their last study session. Ask what happened after their first pass, what they paid for, and what they did the next day. Avoid suggesting an export first.
2. Use 20 sample pairs and four deliberate misses in their current free workflow and one alternative, such as Anki Custom Study or OpenQuiz. Ask them to recover those four after closing and reopening, without telling them to star cards in advance. Repeat with the relevant setting explained. Time setup separately from retries. Record any manual copying, account requirement, limit or lost progress.
3. If the obstacle is getting their own material out, investigate that first. If a free tool makes the task easy, recommend it. Advance the retry idea only if at least three of five have experienced the problem recently and still struggle with the free comparison. This is a proposed screening rule for a small pilot.

**Smallest candidate if validated** · MunchRecall inside MunchKit. Paste two columns, answer from memory, check the expected answer and correct any mistaken grading. Automatically queue first-pass misses. Retry freely and save the original misses as a two-column CSV for tomorrow. Keep all processing on the device.

**Example acceptance check** · A student answers 31 of 40 correctly on the first pass and fixes six during retries. The result still shows 31 first-pass correct, six recovered and three outstanding. Reopening the exported file offline gives exactly the original nine misses. No account, upload, paid round, AI generation or deck scraping.

## Other problems to revisit one at a time

| Priority | Barrier and free alternative | Open question |
| --- | --- | --- |
| 2 · Past exam papers | [A student working through papers](https://www.reddit.com/r/Olevels/comments/1w60z3a/i_love_goodnotes_but_the_3notebook_limit/) hit a notebook cap. [Goodnotes](https://www.goodnotes.com/pricing) lists three files and 5 MB per import on Free. [Xournal++](https://xournalpp.github.io/) supports free PDF annotation. | Would saving question numbers and matching answer pages for a clean retry solve more than another pen tool? |
| 3 · Long lectures | [A learner](https://www.reddit.com/r/productivity/comments/1nl4pnv/best_free_ai_app_for_transcribing_audio/) needed longer transcripts. [TurboScribe](https://turboscribe.ai/pricing) limits free files to 30 minutes. [Buzz](https://github.com/chidiwilliams/buzz) offers offline transcription on desktop. | Is the real barrier installation, device speed, or live captions? A caption viewer alone would leave transcription unsolved. |
