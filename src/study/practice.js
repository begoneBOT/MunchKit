import { matches, choices } from "./engine.js";
import { el, face, field, row } from "./dom.js";
import { attachReader } from "./audio.js";

// Each question owns only its active controls and tears them down as a unit.
export function mountQuestion(
  root,
  deck,
  { btn, focus, announce, advance, onDraft },
) {
  const dialog = root.closest("dialog");
  let hotkey;
  const round = deck.round,
    n = round.answers.length,
    index = round.order[n],
    card = deck.cards[index];
  const a = round.reverse ? "back" : "front",
    b = round.reverse ? "front" : "back";

  const top = row(root, "sr-between");
  el(top, "b", deck.title || "Study set", "sr-name");
  el(top, "span", n + 1 + " / " + round.order.length, "sr-counter");
  const track = el(root, "progress");
  track.max = round.order.length;
  track.value = n;
  track.setAttribute("aria-label", "Cards completed");
  const content = el(root, "div", "", "sr-exercise");
  const prompt = face(content, card, a, round.reverse ? "Answer" : "Question");
  focus(prompt);

  // Only the visible side can be read aloud. The answer is never mounted early.
  let stopReader;
  function reader(side, parent) {
    stopReader?.();
    if (!card[side]) return;
    const listen = el(parent, "button", "Listen", "sr-listen");
    listen.type = "button";
    const cleanup = attachReader(listen, card[side], (message) =>
      announce(message, true),
    );
    stopReader = () => {
      cleanup();
      listen.remove();
      stopReader = undefined;
    };
  }
  reader(a, prompt);
  const controls = el(content, "div", "", "sr-controls");
  function reveal(guess, correct) {
    controls.remove();
    hotkey = null;

    if (correct !== undefined) {
      const result = el(content, "div", "", correct ? "sr-good" : "sr-bad");
      el(result, "b", correct ? "Correct" : "Review this one");
      el(result, "div", guess || "No answer");
      result.setAttribute("role", "status");
    }
    const solution = face(
      content,
      card,
      b,
      round.reverse ? "Question" : "Answer",
    );
    reader(b, solution);
    const bar = row(content, "sr-answers");
    if (correct === undefined) {
      const miss = btn(bar, "Missed it", () => advance(false));
      const got = btn(bar, "Got it", () => advance(true), "primary");
      hotkey = { ArrowLeft: miss, ArrowRight: got };
      el(content, "small", "← Missed it     ·     Got it →", "sr-help sr-keys");
    } else {
      if (round.mode === "write")
        btn(bar, correct ? "Mark missed" : "Count as correct", () =>
          advance(!correct),
        );
      const next = btn(
        bar,
        n + 1 === round.order.length ? "See results" : "Next card",
        () => advance(correct),
        "primary",
      );
      hotkey = { Enter: next };
    }
    focus(solution);
    solution.scrollIntoView?.({ block: "nearest" });
  }
  if (round.mode === "flip") {
    const flip = btn(controls, "Show answer", () => reveal(), "primary");
    hotkey = { " ": flip };
    el(controls, "small", "Press Space to reveal", "sr-help sr-keys");
  } else if (round.mode === "write") {
    const input = field(
      controls,
      "Your answer",
      "text",
      round.pendingAnswer || "",
    );
    input.oninput = () => {
      round.pendingAnswer = input.value;
      onDraft();
    };
    input.spellcheck = false;
    input.autocapitalize = "off";
    input.setAttribute("autocorrect", "off");
    const submit = btn(
      controls,
      "Check answer",
      () => reveal(input.value, matches(input.value, card[b])),
      "primary",
    );
    input.onkeydown = (e) => {
      if (e.key === "Enter" && !e.isComposing && !e.repeat) {
        e.preventDefault();
        submit.click();
      }
    };
    if (window.matchMedia?.("(pointer:fine)").matches) focus(input);
  } else {
    const group = el(controls, "div", "", "sr-choices");
    hotkey = {};
    choices(deck.cards, index, round.reverse).forEach((option, i) => {
      const button = btn(
        group,
        "",
        () => reveal(option, option === card[b]),
        "sr-pick",
      );
      el(button, "span", String(i + 1));
      el(button, "div", option);
      hotkey[String(i + 1)] = button;
    });
  }
  function keys(e) {
    if (
      !hotkey ||
      e.defaultPrevented ||
      e.isComposing ||
      e.repeat ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey ||
      e.target.closest?.("input, textarea, select, button")
    )
      return;
    if (Object.hasOwn(hotkey, e.key)) {
      e.preventDefault();
      hotkey[e.key].click();
    }
  }
  dialog.addEventListener("keydown", keys);
  return () => {
    stopReader?.();
    dialog.removeEventListener("keydown", keys);
  };
}
