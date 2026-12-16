# MunchRecall structure

The app registers one Study tool in `src/app.js`. The HTML bundle includes the study modules and styles, so file URLs work offline. Only opening the tool mounts its interface. The host owns navigation and downloads. The study module owns the active deck.

| Module | Responsibility |
| --- | --- |
| `engine.js` | Parse pairs, compare answers, shuffle indices and validate the versioned JSON format. No DOM dependencies. |
| `storage.js` and `review.js` | Commit grades and changed cards atomically, reject stale tabs, and schedule local calendar reviews. |
| `recovery.js` | Validate a private checkpoint containing the current set, unsent answer and drafts. Exclude other sets and database identifiers. |
| `session.js` | Start a full round or retry, score attempts, apply edits and build exports. |
| `study.js` | Mount and dispose the editor, overview, library and results. Guard against delayed file reads from old screens. |
| `practice.js` and `dom.js` | Render one question, reveal its answer, and handle keyboard shortcuts and grading. Render user input with text nodes. |
| `capture.js`, `audio.js`, `print.js` | Handle optional image, local speech and printing APIs independently. Clean up when the interaction ends. |

## Browser library

IndexedDB version 2 reuses version 1 card and progress keys for the first migrated set. New sets have independent IDs, including sets with identical titles. The library contains summaries for search and grouping. Only the active set loads its card images. Switching waits for pending writes, then selects a set in a revision-checked transaction. Deleting one set removes its cards and progress without changing other entries. Class names are optional. An unavailable store leaves a temporary library for the current tab.

The Quizlet tab uses `import.js` to split raw exported text with the selected separators. It preserves a literal first card named Term / Definition. The ordinary paste and file readers still accept quoted CSV.

## State

A version 1 file has format `munchkit-study`, a title, optional subject and reviewOn fields, cards, an optional round and optional firstMisses. Each card has front and back strings with optional inline images. A round stores mode, direction, ordered card indices and a prefix of boolean grades. Draft answers never enter the backup. A saved round resumes from the first ungraded card.

A full round uses all indices exactly once. Completing it records the missed indices. A retry uses only the most recent misses. It preserves the original list until the user starts over or changes the cards. For example, after 31 correct out of 40 and six corrections, the counters read 31/40, 6 and 3. The missed-set export still contains nine cards.

A separate version 1 `munchkit-recovery` file preserves unfinished work. It is available only when autosave cannot commit. Treat this file as private. Restoring it validates cards, grade history and draft images through the same path as browser data and allocates a fresh local ID. If tabs conflict, **Keep as new set** also loads the latest directory and writes a new entry. A further concurrent change cancels the write and leaves the newer record intact.

## Release checks

1. Run `npm run build` then `npm test` at the repository root. Commit the generated `docs/index.html` with source changes.
2. In Chrome and WebKit, open the study link and test a narrow phone layout and desktop keyboard navigation. Try a 500-card list. The card editor should show at most ten rows, and a quiz should mount one question at a time.
3. Save a partial round. After autosave finishes, reopen the tab and resume. Check the same question using a separate JSON backup. Complete a retry and compare both exported decks. Check grades after a written self-correction.
4. Crop and attach separate question and solution pictures. Check the answer stays hidden until reveal. Print to PDF and verify a new page for the answer key.
5. Save a clean HTML copy. Disconnect the network, reopen that copy and load the saved deck. Confirm switching tools cancels active speech. Absence of a local voice must leave the quiz usable.
6. Open a browser profile with a version 1 set. Check migration, then start another class, type a partial written answer and switch sets. Reopen the browser and resume each. Delete one and verify that the other survives. Test custom Quizlet separators and a draft after reload.
7. Run `npm run test:browser`. An isolated two-tab test checks stale writes, a local copy, private recovery, ordinary JSON privacy and the standalone HTML. Also check an incomplete Quizlet draft and an unfinished card with storage unavailable.
