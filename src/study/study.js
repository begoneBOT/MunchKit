import { importPanel } from "./import.js";
import { packRecovery } from "./recovery.js";
import {
  describe,
  openStore,
  writer,
  unavailable,
  conflict,
} from "./storage.js";
import { reviewLabel } from "./review.js";
import { attachImage } from "./capture.js";
import { printPractice } from "./print.js";
import { parsePairs, packDeck } from "./engine.js";
import { mountQuestion } from "./practice.js";
import {
  answer,
  deckOf,
  done,
  edited,
  loadStudyFile,
  modes,
  playable,
  reviewFirst,
  retryCSV,
  retryFile,
  sample,
  score,
  start,
} from "./session.js";
import { el, field, row } from "./dom.js";

// The active set belongs to this browser. HTML exports always use a clean copy.
let loading,
  persist,
  showStatus,
  statusText = "",
  warning = false;
function waitForSave(event) {
  event.preventDefault();
  event.returnValue = true;
}
function status(message, error = false) {
  if (message === "Saving…")
    window.addEventListener("beforeunload", waitForSave);
  else window.removeEventListener("beforeunload", waitForSave);
  statusText = message;
  warning = error;
  showStatus?.();
}
let settings = {},
  active,
  subject = "",
  database,
  refreshList,
  changing;
const temporary = new Map(),
  directory = new Map();
let lastWrite = Promise.resolve();
function newId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(3))).join("-");
}
function snapshotOf(id) {
  return { id, deck, draft, paste, prefs, subject, settings };
}
function checkpoint() {
  active ||= newId();
  const snapshot = snapshotOf(active);
  const previous = directory.get(active);
  if (deck || draft || paste) directory.set(active, describe(active, snapshot));
  else directory.delete(active);
  // An older library revision cannot become current by retrying each keypress.
  // Leave the recovery buttons stable while the user finishes typing.
  if (persist && statusText === conflict) showStatus?.();
  else if (persist) {
    const next = persist(snapshot);
    lastWrite = Promise.all([lastWrite, next]).then(() => {});
  } else if (directory.has(active)) temporary.set(active, snapshot);
  else temporary.delete(active);
  if (!persist) showStatus?.();
  const current = directory.get(active);
  if (
    !previous ||
    !current ||
    Object.keys(current).some((k) => previous[k] !== current[k])
  )
    refreshList?.();
}
function loadState({ id, state }) {
  active = id;
  deck = state.deck;
  draft = state.draft;
  paste = state.paste || "";
  settings = state.settings || {};
  panel = paste && settings.quizlet ? "quizlet" : "paste";
  subject = state.subject || "";
  prefs = state.prefs || { mode: "flip", shuffle: false, reverse: false };
  if (database)
    status(
      deck || draft || paste
        ? "Saved in this browser"
        : "Autosave ready in this browser",
    );
}
function useDatabase(db) {
  database?.close();
  database = db;
  directory.clear();
  for (const [id, item] of db.library) directory.set(id, item);
  persist = writer(db.write, status);
}
function restore() {
  if (loading) return loading;
  try {
    if (!globalThis.indexedDB) throw Error();
  } catch {
    status(unavailable, true);
    return;
  }
  return (loading = openStore()
    .then((db) => {
      useDatabase(db);
      loadState(db.initial);
    })
    .catch(() => status(unavailable, true)));
}
let deck,
  paste = "",
  draft,
  panel = "paste";
let prefs = { mode: "flip", shuffle: false, reverse: false };
export function mountStudy(host, download) {
  const workspace = el(host, "div", "", "study-space");
  const rail = el(workspace, "aside", "", "set-rail");
  const main = el(workspace, "div", "", "study-main");
  const newButton = btn(rail, "New set", () => switchTo(null), "primary");
  const find = el(rail, "input");
  find.type = "search";
  find.placeholder = "Find sets or classes";
  find.setAttribute("aria-label", find.placeholder);
  const entries = el(rail, "div", "", "set-list");
  const choices = el(main, "datalist");
  choices.id = "class-names";
  function redraw() {
    const query = find.value.toLowerCase().trim();
    const classes = new Map();
    const names = new Set();
    for (const item of directory.values()) {
      if (item.subject) names.add(item.subject);
      const label = item.subject || "Unfiled";
      if (!(label + " " + item.title).toLowerCase().includes(query)) continue;
      if (!classes.has(label)) classes.set(label, []);
      classes.get(label).push(item);
    }
    choices.replaceChildren();
    for (const name of names) el(choices, "option", name).value = name;
    entries.replaceChildren();
    newButton.disabled = !directory.has(active);
    if (!classes.size)
      el(
        entries,
        "p",
        query
          ? "No matching sets."
          : "Your sets will appear here, grouped by class.",
      );
    for (const [label, items] of [...classes].sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      el(entries, "h4", label);
      for (const item of items) {
        const b = btn(entries, "", () => switchTo(item.id), "set-link");
        b.setAttribute("aria-current", String(item.id === active));
        el(b, "b", item.title);
        const details = item.draft
          ? "Draft"
          : item.total
            ? item.graded + " / " + item.total + " answered"
            : item.size + (item.size === 1 ? " card" : " cards");
        el(b, "small", details);
        if (item.reviewOn) el(b, "small", reviewLabel(item.reviewOn), "due");
      }
    }
  }
  find.oninput = redraw;
  refreshList = redraw;
  async function switchTo(id) {
    if (changing) return;
    if (
      pictures.some((x) => x.busy()) ||
      root.querySelector(".picture-crop:not([hidden])")
    )
      throw Error("Finish the image change before switching.");
    if (id && active === id) {
      ready();
      return;
    }
    workspace.inert = true;
    window.addEventListener("beforeunload", guardSwitch);
    function guardSwitch(event) {
      waitForSave(event);
    }
    changing = (async () => {
      await lastWrite;
      if (database && warning)
        throw Error(
          "Protect your changes with the recovery options above before reloading.",
        );
      const target = database
        ? await database.select(id)
        : { id, state: temporary.get(id) || {} };
      loadState(target);
    })();
    try {
      await changing;
      find.value = "";
      ready();
    } catch (error) {
      if (error.message === conflict) status(conflict, true);
      throw error;
    } finally {
      window.removeEventListener("beforeunload", guardSwitch);
      workspace.inert = false;
      changing = null;
    }
  }
  const root = el(main, "section", "", "recall");
  root.setAttribute("aria-label", "Study set");
  const indicator = el(root, "small", "", "sr-save");
  indicator.setAttribute("role", "status");
  const recovery = el(root, "div", "", "sr-recovery");
  const explanation = el(recovery, "p");
  const actions = row(recovery);
  const keep = btn(actions, "Keep as new set", keepSeparate, "primary");
  const local = btn(actions, "Download private recovery", () => {
    download("MunchRecall-private.json", packRecovery(snapshotOf(active)));
    announce(
      "Keep this file private. After reloading, use Open file in a new set to restore unfinished work.",
    );
  });
  showStatus = () => {
    indicator.textContent = statusText;
    indicator.classList.toggle("warning", warning);
    const hasWork = !!(deck || draft || paste);
    recovery.hidden = !warning;
    keep.hidden = !hasWork || statusText !== conflict;
    local.hidden = !hasWork;
    actions.hidden = !hasWork;
    explanation.textContent = hasWork
      ? (keep.hidden
          ? ""
          : "Keep a separate copy in this browser or download a file before reloading. ") +
        "Private recovery includes this set’s drafts, images and unfinished answers. Keep the file private."
      : statusText === conflict
        ? "Reload this page to see the latest saved sets."
        : "Download a recovery file before leaving once you add work.";
  };
  const dialog = host.closest("dialog");
  let pictures = [],
    releaseQuestion,
    screen = 0,
    disposed = false;
  const note = el(main, "div", "", "sr-note");
  note.setAttribute("role", "status");
  const announce = (message = "", error = false) => {
    note.textContent = message;
    note.classList.toggle("warning", error);
    if (error) note.scrollIntoView?.({ block: "nearest" });
  };
  async function keepSeparate() {
    if (changing) return;
    if (
      pictures.some((x) => x.busy()) ||
      root.querySelector(".picture-crop:not([hidden])")
    )
      throw Error("Finish the image change before saving a copy.");
    const guard = (event) => waitForSave(event);
    window.addEventListener("beforeunload", guard);
    workspace.inert = true;
    changing = (async () => {
      await lastWrite;
      if (!warning || statusText !== conflict || !(deck || draft || paste))
        return false;
      // Read the latest revision and save under a fresh ID. A racing write
      // still aborts the transaction. Never retry against the original key.
      const fresh = await openStore();
      try {
        const id = newId();
        if (fresh.library.has(id)) throw Error("Try saving the copy again.");
        const snapshot = snapshotOf(id);
        if (deck)
          snapshot.deck = {
            ...deck,
            title: (deck.title.trim() || "Study set").slice(0, 113) + " (copy)",
          };
        await fresh.write(snapshot);
        useDatabase(fresh);
        active = id;
        deck = snapshot.deck;
        status("Saved in this browser");
        return true;
      } catch (error) {
        fresh.close();
        throw error;
      }
    })();
    try {
      const copied = await changing;
      if (copied && !disposed) {
        find.value = "";
        ready();
        if (deck?.round && !done(deck) && !draft) question();
        announce(
          "Saved a separate copy. The newer version is still in your library.",
        );
      }
    } catch {
      throw Error(
        "Could not save a separate copy. Download private recovery before reloading.",
      );
    } finally {
      changing = null;
      window.removeEventListener("beforeunload", guard);
      workspace.inert = false;
    }
  }
  function clear() {
    pictures.forEach((x) => x.dispose());
    pictures = [];
    releaseQuestion?.();
    releaseQuestion = undefined;
    screen++;
  }
  function reset() {
    clear();
    root.replaceChildren(indicator, recovery);
    showStatus();
    announce();
    dialog.scrollTop = 0;
  }
  function focus(node) {
    if (!node.matches("input,textarea,button")) node.tabIndex = -1;
    node.focus({ preventScroll: true });
  }
  function btn(parent, label, fn, cls = "secondary") {
    const b = el(parent, "button", label, cls);
    b.type = "button";
    b.onclick = async () => {
      if (disposed || !b.isConnected || b.disabled) return;
      const before = screen;
      announce();
      try {
        const run = fn();
        if (run?.then) {
          b.disabled = true;
          try {
            await run;
          } finally {
            b.disabled = false;
          }
        }
      } catch (e) {
        if (!disposed && before === screen)
          announce(e.message || "Try again.", true);
      }
    };
    return b;
  }
  function heading(title, caption) {
    const box = el(root, "div");
    const h = el(box, "h3", title);
    if (caption) el(box, "p", caption);
    focus(h);
  }
  function toolbar(label, fn) {
    const bar = row(root, "sr-between");
    btn(bar, "‹ " + label, fn, "sr-link");
    if (deck) btn(bar, "Save set", () => save(deck), "sr-link");
    return bar;
  }
  function save(data) {
    download(
      data === deck ? "MunchRecall.json" : "MunchRecall-missed.json",
      new Blob([packDeck({ ...data, subject })], { type: "application/json" }),
    );
    announce("Study file prepared. Open the JSON file here to continue.");
  }
  function print(indices, reverse = prefs.reverse) {
    return printPractice({
      title: deck.title,
      cards: deck.cards,
      indices,
      reverse,
    });
  }
  function enter(data) {
    subject = data.subject || "";
    deck = data;
    paste = "";
    draft = null;
    panel = "paste";
    settings = {};
    prefs = {
      mode: deck.round?.mode || "flip",
      reverse: deck.round?.reverse || false,
      shuffle: false,
    };
    checkpoint();
    if (deck.round) return done(deck) ? results() : question();
    overview();
  }
  function home() {
    reset();
    const intro = row(root, "sr-intro");
    const text = el(intro, "div");
    el(text, "h3", "Build a study set");
    el(
      text,
      "p",
      "Study both sides, test yourself and retry the ones you miss.",
    );
    btn(
      intro,
      "Try 6 cards",
      () => {
        if (
          !paste ||
          window.confirm("Replace your pasted draft with the example?")
        )
          enter(deckOf(sample.slice(), "Computer science · Basics"));
      },
      "sr-sample",
    );
    const menu = row(root, "sr-switch sr-import");
    for (const [id, name] of [
      ["paste", "Paste list"],
      ["quizlet", "Quizlet"],
      ["card", "Add card"],
      ["file", "Open file"],
    ]) {
      const b = btn(
        menu,
        name,
        () => {
          if (id === "card") return editor(0);
          panel = id;
          home();
          focus(root.querySelector("textarea,input"));
        },
        "sr-tab",
      );
      b.setAttribute("aria-pressed", String(panel === id));
    }
    if (panel === "quizlet") {
      importPanel(root, {
        text: paste,
        settings,
        btn,
        update: (text) => {
          paste = text;
          settings.quizlet = true;
          checkpoint();
        },
        create: (cards) => enter(deckOf(cards, "Imported set")),
      });
    } else if (panel === "paste") {
      const box = field(
        root,
        "Questions and answers",
        "area",
        paste,
        8 * 1024 ** 2,
      );
      box.placeholder = "Capital of Japan :: Tokyo\nLargest ocean :: Pacific";
      box.rows = 5;
      box.spellcheck = false;
      const discard = btn(
        root,
        "Clear draft",
        () => {
          if (!window.confirm("Delete the pasted list from this browser?"))
            return;
          paste = box.value = "";
          discard.hidden = true;
          checkpoint();
          focus(box);
        },
        "sr-link",
      );
      discard.hidden = !paste;
      box.oninput = () => {
        discard.hidden = !box.value;
        paste = box.value;
        settings.quizlet = false;
        checkpoint();
      };
      el(
        root,
        "p",
        "One pair per line. Separate sides with :: or paste two columns from a spreadsheet or your own Quizlet export.",
      );
      btn(
        root,
        "Create set",
        () => enter(deckOf(parsePairs(box.value))),
        "primary",
      );
    } else {
      const picker = el(
        el(root, "label", "Open a saved set or two-column list"),
        "input",
      );
      picker.type = "file";
      picker.accept = ".json,.csv,.tsv,.txt";
      picker.onchange = async () => {
        const f = picker.files[0];
        if (!f) return;
        const before = screen;
        picker.disabled = true;
        announce("Reading file…");
        try {
          const next = await loadStudyFile(f);
          if (disposed || screen !== before) return;
          if (next.recovery) {
            // Open a private backup as a new entry. Existing drafts keep their IDs.
            await lastWrite;
            if (disposed || screen !== before) return;
            if (database && warning)
              throw Error(
                "Protect your changes and reload before restoring a recovery file.",
              );
            loadState({ id: null, state: next.recovery });
            checkpoint();
            ready();
            if (deck?.round && !done(deck) && !draft) question();
            announce("Restored into a separate set.");
          } else if (
            !paste ||
            window.confirm("Replace your pasted draft with this file?")
          )
            enter(next);
        } catch (e) {
          if (!disposed && screen === before) announce(e.message, true);
        } finally {
          picker.disabled = false;
          picker.value = "";
        }
      };
      el(
        root,
        "p",
        "Open a MunchRecall study or recovery JSON file. Use CSV, TSV or TXT for a new list.",
      );
    }
    el(
      root,
      "small",
      "Up to 500 cards. Sets and drafts autosave in this browser. Delete your sets before leaving a shared computer.",
      "sr-help",
    );
  }
  function editor(index) {
    reset();
    const replacing = !!deck?.cards[index];
    draft ??= { index, card: { front: "", back: "", ...deck?.cards[index] } };
    const card = draft.card;
    heading(
      replacing ? "Edit card" : "Add a card",
      "Type or paste a screenshot into each side. Use Append image for a question or solution that spans two pages.",
    );
    for (const [side, label] of [
      ["front", "Question"],
      ["back", "Answer"],
    ]) {
      const wrap = el(root, "div", "", "sr-entry");
      const input = field(wrap, label, "area", card[side]);
      input.rows = 2;
      input.oninput = () => {
        card[side] = input.value;
        checkpoint();
      };
      pictures.push(
        attachImage(el(wrap, "div"), {
          label,
          input,
          value: card[side + "Image"],
          onChange: (v) => {
            card[side + "Image"] = v;
            checkpoint();
          },
        }),
      );
    }
    const bar = row(root);
    const apply = (again) => {
      if (root.querySelector(".picture-crop:not([hidden])"))
        throw Error("Apply or cancel the crop before saving.");
      if (pictures.some((x) => x.busy()))
        throw Error("Wait for the image to finish.");
      for (const side of ["front", "back"]) {
        card[side] = card[side].trim();
        if (!card[side] && !card[side + "Image"])
          throw Error("Add text or a picture on both sides.");
      }
      if (
        !deck &&
        paste &&
        !window.confirm("Replace your pasted draft with this card?")
      )
        return;
      deck = edited(deck || deckOf([]), index, card);
      draft = null;
      paste = "";
      checkpoint();
      if (again) editor(deck.cards.length);
      else overview();
    };
    btn(bar, "Save card", () => apply(false), "primary");
    if (!replacing && index < 499)
      btn(bar, "Save & add another", () => apply(true));
    btn(
      bar,
      "Cancel",
      () => {
        draft = null;
        checkpoint();
        deck ? overview() : home();
      },
      "sr-link",
    );
    if (replacing)
      btn(
        bar,
        "Remove card",
        () => {
          if (!window.confirm("Remove this card?")) return;
          draft = null;
          deck = deck.cards.length === 1 ? null : edited(deck, index, null);
          if (!deck) subject = "";
          checkpoint();
          deck ? overview() : home();
        },
        "sr-danger",
      );
  }
  function overview() {
    reset();
    const bar = row(root, "sr-between");
    el(
      bar,
      "span",
      deck.cards.length + (deck.cards.length === 1 ? " card" : " cards"),
      "sr-kicker",
    );
    btn(
      bar,
      "Delete set",
      () => {
        if (
          !window.confirm(
            "Delete this set and its scores from this browser? Download a backup first if needed.",
          )
        )
          return;
        deck = null;
        draft = null;
        paste = "";
        subject = "";
        panel = "paste";
        checkpoint();
        home();
      },
      "sr-danger",
    );
    const names = row(root, "sr-titles");
    const title = field(names, "Set name", "text", deck.title, 120);
    title.oninput = () => {
      deck.title = title.value;
      checkpoint();
    };
    const course = field(names, "Class", "text", subject, 80);
    course.placeholder = "Type or choose a class";
    course.setAttribute("list", "class-names");
    course.oninput = () => {
      subject = course.value;
      checkpoint();
    };
    if (deck.round) {
      const go = row(root, "sr-panel sr-between");
      el(
        go,
        "strong",
        done(deck)
          ? "Round complete"
          : deck.round.answers.length +
              " of " +
              deck.round.order.length +
              " answered",
      );
      btn(
        go,
        done(deck) ? "Results" : "Resume",
        () => (done(deck) ? results() : question()),
        "primary",
      );
    }
    if (done(deck) && deck.reviewOn) {
      const review = row(root, "sr-panel sr-between");
      el(
        review,
        "strong",
        reviewLabel(deck.reviewOn) +
          " · " +
          deck.firstMisses.length +
          " missed on the first try",
      );
      btn(review, "Review first misses", beginReview, "sr-link");
    }
    const box = el(root, "div", "", "sr-modes");
    const switcher = row(box, "sr-switch");
    const help = el(box, "p");
    const pickers = new Map();
    for (const [key, name] of Object.entries(modes)) {
      pickers.set(
        key,
        btn(
          switcher,
          name,
          () => {
            prefs.mode = key;
            refresh();
            checkpoint();
          },
          "sr-tab",
        ),
      );
    }
    function refresh() {
      const enabled = playable(deck.cards, prefs.reverse);
      if (!enabled[prefs.mode]) prefs.mode = "flip";
      for (const [key, b] of pickers) {
        b.disabled = !enabled[key];
        b.setAttribute("aria-pressed", String(key === prefs.mode));
      }
      help.textContent = !enabled.write
        ? "Picture answers use self-graded flashcards."
        : !enabled.choice
          ? "Multiple choice needs two different answers."
          : {
              flip: "Reveal each answer and grade yourself.",
              write: "Type from memory, then check your answer.",
              choice: "Pick an answer from up to four options.",
            }[prefs.mode];
    }
    refresh();
    const options = row(root, "sr-checks");
    for (const [key, name] of [
      ["shuffle", "Shuffle"],
      ["reverse", "Swap sides"],
    ]) {
      const check = field(options, name, "checkbox", prefs[key]);
      check.onchange = () => {
        prefs[key] = check.checked;
        refresh();
        checkpoint();
      };
    }
    btn(
      root,
      deck.round ? "Start new round" : "Start studying",
      () => {
        if (
          deck.round &&
          !window.confirm(
            "Start over with all cards? This will replace the current score.",
          )
        )
          return;
        start(deck, prefs);
        checkpoint();
        question();
      },
      "primary",
    );
    const files = row(root, "sr-actions");
    btn(files, "Save set", () => save(deck));
    btn(files, "Print practice test", () => print([...deck.cards.keys()]));
    btn(files, "Edit cards", () => library());
    if (deck.cards.length < 500)
      btn(files, "+ Add card", () => change(deck.cards.length), "sr-link");
    el(
      root,
      "small",
      "Save set includes cards and graded progress. Unsubmitted answers stay in this browser. New set keeps your other sets.",
      "sr-help",
    );
    focus(bar.firstElementChild);
  }
  function change(index) {
    if (
      deck.round &&
      !window.confirm(
        "Editing a set resets scores when you save the change. Continue?",
      )
    )
      return;
    editor(index);
  }
  function library(page = 0) {
    reset();
    toolbar("Study set", overview);
    heading("Edit cards", deck.cards.length + " in this set");
    const list = el(root, "div", "", "sr-list");
    deck.cards.slice(page * 10, page * 10 + 10).forEach((card, i) => {
      const n = page * 10 + i;
      const b = btn(list, "", () => change(n), "sr-line");
      el(b, "span", String(n + 1));
      el(b, "b", card.front || "Question image");
      el(b, "span", "Edit");
    });
    const actions = row(root);
    if (page > 0) btn(actions, "Previous", () => library(page - 1));
    if (deck.cards.length > (page + 1) * 10)
      btn(actions, "Next 10", () => library(page + 1));
    if (deck.cards.length < 500)
      btn(actions, "+ Add card", () => change(deck.cards.length), "sr-link");
  }
  function question() {
    reset();
    toolbar("Study set", overview);
    releaseQuestion = mountQuestion(root, deck, {
      btn,
      focus,
      announce,
      onDraft: checkpoint,
      advance(correct) {
        answer(deck, correct);
        checkpoint();
        if (done(deck)) results();
        else question();
      },
    });
  }
  function beginReview() {
    reviewFirst(deck);
    checkpoint();
    question();
  }
  function results() {
    reset();
    toolbar("Study set", overview);
    const { first, recovered, remaining } = score(deck);
    const total = deck.cards.length;
    heading(remaining.length ? "Round complete" : "All caught up", deck.title);
    const stats = el(root, "div", "", "sr-stats");
    for (const [value, name] of [
      [first + " / " + total, "First try"],
      [recovered, "Recovered"],
      [remaining.length, "Still missed"],
    ]) {
      const block = el(stats, "div");
      el(block, "b", String(value));
      el(block, "span", name);
    }
    if (remaining.length) {
      btn(
        root,
        "Retry " + remaining.length + " missed",
        () => {
          start(
            deck,
            {
              mode: deck.round.mode,
              reverse: deck.round.reverse,
              shuffle: prefs.shuffle,
            },
            true,
          );
          checkpoint();
          question();
        },
        "primary",
      );
      btn(root, "Print remaining questions", () =>
        print(remaining, deck.round.reverse),
      );
    } else btn(root, "Study again", overview, "primary");
    if (deck.firstMisses.length) {
      const block = el(root, "div", "", "sr-modes");
      el(
        block,
        "b",
        (reviewLabel(deck.reviewOn) || "First-round misses") +
          " · " +
          deck.firstMisses.length,
      );
      el(
        block,
        "p",
        "Review the original mistakes, including any you corrected. Your first score stays the same.",
      );
      const bar = row(block);
      btn(bar, "Review first misses", beginReview);
      btn(bar, "Save missed set", () => save(retryFile(deck)));
      if (
        !deck.firstMisses.some(
          (i) => deck.cards[i].frontImage || deck.cards[i].backImage,
        )
      ) {
        btn(bar, "Download missed CSV", () =>
          download(
            "MunchRecall-missed.csv",
            new Blob([retryCSV(deck)], { type: "text/csv;charset=utf-8" }),
          ),
        );
      }
    }
  }
  function ready() {
    if (disposed) return;
    showStatus();
    redraw();
    if (draft) editor(draft.index);
    else if (deck) overview();
    else home();
  }
  const init = changing ? changing.catch(() => {}) : restore();
  if (init) {
    indicator.textContent = "Checking for saved work…";
    init.then(ready);
  } else ready();
  return () => {
    disposed = true;
    showStatus = undefined;
    refreshList = undefined;
    clear();
  };
}
