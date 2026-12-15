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
  retryCSV,
  retryFile,
  sample,
  score,
  start,
} from "./session.js";
import { el, field, row } from "./dom.js";

// Keep one study set in this tab. Save/restore is explicit so an exported
// MunchKit HTML file never carries study material or student answers.
let deck,
  paste = "",
  draft,
  panel = "paste";
let prefs = { mode: "flip", shuffle: false, reverse: false };
export function mountStudy(host, download) {
  const root = el(host, "section", "", "recall");
  root.setAttribute("aria-label", "Study set");
  const dialog = host.closest("dialog");
  let pictures = [],
    releaseQuestion,
    screen = 0,
    disposed = false;
  const note = el(host, "div", "", "sr-note");
  note.setAttribute("role", "status");
  const announce = (message = "", error = false) => {
    note.textContent = message;
    note.classList.toggle("warning", error);
    if (error) note.scrollIntoView?.({ block: "nearest" });
  };
  function clear() {
    pictures.forEach((x) => x.dispose());
    pictures = [];
    releaseQuestion?.();
    releaseQuestion = undefined;
    screen++;
  }
  function reset() {
    clear();
    root.replaceChildren();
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
      new Blob([packDeck(data)], { type: "application/json" }),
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
    deck = data;
    paste = "";
    draft = null;
    panel = "paste";
    prefs = {
      mode: deck.round?.mode || "flip",
      reverse: deck.round?.reverse || false,
      shuffle: false,
    };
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
      () => enter(deckOf(sample.slice(), "Computer science · Basics")),
      "sr-sample",
    );
    const menu = row(root, "sr-switch");
    for (const [id, name] of [
      ["paste", "Paste list"],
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
    if (panel === "paste") {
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
      box.oninput = () => (paste = box.value);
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
          if (!disposed && screen === before) enter(next);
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
        "Use MunchRecall JSON to restore progress and pictures, or CSV, TSV or TXT to start a new set.",
      );
    }
    el(
      root,
      "small",
      "Up to 500 cards. Save a set before reloading or leaving this tab.",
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
      "Type or attach a screenshot on each side. For a PDF, take a screenshot of the question and crop it here.",
    );
    for (const [side, label] of [
      ["front", "Question"],
      ["back", "Answer"],
    ]) {
      const wrap = el(root, "div", "", "sr-entry");
      const input = field(wrap, label, "area", card[side]);
      input.rows = 2;
      input.oninput = () => (card[side] = input.value);
      pictures.push(
        attachImage(el(wrap, "div"), {
          label,
          value: card[side + "Image"],
          onChange: (v) => (card[side + "Image"] = v),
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
      deck = edited(deck || deckOf([]), index, card);
      draft = null;
      paste = "";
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
      "New set",
      () => {
        if (
          !window.confirm(
            "Clear this set and its scores? Save a set first if you want to keep it.",
          )
        )
          return;
        deck = null;
        panel = "paste";
        paste = "";
        home();
      },
      "sr-link",
    );
    const title = field(root, "Set name", "text", deck.title, 120);
    title.oninput = () => (deck.title = title.value);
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
      "Save a JSON file to keep cards and scores after reload. Print includes a separate answer key.",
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
      advance(correct) {
        answer(deck, correct);
        if (done(deck)) results();
        else question();
      },
    });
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
      el(block, "b", "First-round misses · " + deck.firstMisses.length);
      el(
        block,
        "p",
        "Keep the original mistakes for tomorrow, including any you corrected.",
      );
      const bar = row(block);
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
  if (draft) editor(draft.index);
  else if (deck) overview();
  else home();
  return () => {
    disposed = true;
    clear();
  };
}
