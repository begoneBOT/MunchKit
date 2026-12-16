import { notation, closeGroups } from "./notation.js";
import { el, row } from "../study/dom.js";
import { evaluate, showValue, dms } from "./formula.js";
import { fraction } from "./numbers.js";
import { historyCSV } from "./session.js";

export function mountHome(host, ctx) {
  const { state: s, button, download, open, focus, message } = ctx;
  const main = el(host, "div", "", "calc-home");
  const title = row(main, "calc-tape-tools");
  const label = el(title, "strong", "History");
  const save = button(title, "Save CSV", () => {
    download(
      "MunchCalc-history.csv",
      new Blob([historyCSV(s.history)], { type: "text/csv;charset=utf-8" }),
    );
  });
  const clear = button(title, "Clear history", () => {
    s.history = [];
    pos = 0;
    draw();
    message("History cleared. Ans is still available.");
  });
  const history = el(main, "div", "", "calc-history");
  history.setAttribute("aria-label", "Calculation history");
  const editor = el(main, "div", "", "calc-entry");
  const entry = el(editor, "input");
  entry.type = "text";
  entry.maxLength = 256;
  entry.autocomplete = "off";
  entry.spellcheck = false;
  entry.setAttribute("aria-label", "Expression");
  entry.placeholder = "Enter an expression";
  entry.value = s.input;
  const preview = el(editor, "div", "", "calc-preview");
  preview.setAttribute("aria-hidden", "true");
  const output = el(editor, "output", "", "calc-answer");
  function typeset() {
    const atEnd =
      history.scrollHeight - history.scrollTop - history.clientHeight <= 2;
    preview.replaceChildren();
    if (s.notation !== "Classic" && !answered) {
      const math = notation(entry.value);
      if (math) preview.append(math);
    }
    if (atEnd) history.scrollTop = history.scrollHeight;
  }

  output.setAttribute("aria-label", "Answer");
  const foot = row(main, "calc-fast");
  button(foot, "a⁄b", () => convert("Fraction")).title = "Show as a fraction";
  button(foot, "0.00", () => convert("Normal")).title = "Show as a decimal";
  button(foot, "π", () => ctx.insert("π"));
  button(foot, "√", () => ctx.insert("√("));
  button(foot, "!", () => ctx.insert("!"));
  button(foot, "%", () => ctx.insert("%"));
  button(foot, "Ans", () => ctx.insert("Ans"));
  button(foot, "Solve", () => open("Solver"));
  let pos = s.history.length,
    draft = s.input,
    answered = !!s.result && s.result.degrees === s.degrees,
    last = s.result?.value;
  function editing() {
    delete s.result;
    answered = false;
    output.textContent = "";
    typeset();
  }
  function choose(input, select = true) {
    entry.value = s.input = input;
    editing();
    message();
    focus(entry, select);
    if (!select) entry.setSelectionRange(input.length, input.length);
  }
  function draw() {
    const count = s.history.length;
    history.replaceChildren();
    label.textContent = count ? "History · " + count : "Try an example";
    save.hidden = clear.hidden = !count;
    if (!count) {
      const samples = [
        ["Scientific", "sin(π/6)", "sin(30)"],
        ["Fraction", "3/4 + 1/8"],
        ["Derivative", "nDeriv(x²,x,3)"],
        ["Probability", "nCr(10,3)"],
      ];
      const examples = el(history, "div", "", "calc-examples");
      for (const [title, expression, degree] of samples) {
        const text = s.degrees && degree ? degree : expression;
        const item = button(
          examples,
          "",
          () => {
            choose(text, false);
            run();
          },
          "calc-example",
        );
        el(item, "span", title);
        el(item, "b", text);
      }
      return;
    }
    for (const record of s.history) {
      const item = button(
        history,
        "",
        () => {
          pos = s.history.indexOf(record);
          choose(record.input);
        },
        "calc-record",
      );
      const formula = el(item, "span", "", "calc-written");
      const math = s.notation !== "Classic" && notation(record.input);
      if (math) formula.append(math);
      else formula.textContent = record.input;
      el(item, "small", record.angle);
      el(
        item,
        "b",
        record.text.length > 180
          ? record.text.slice(0, 180) + "…"
          : record.text,
      );
      item.title = "Use this expression";
    }
    history.scrollTop = history.scrollHeight;
  }
  entry.oninput = () => {
    s.input = entry.value;
    pos = s.history.length;
    draft = entry.value;
    editing();
    message();
  };
  function print(value, style) {
    if (style === "DMS") return dms(value);
    if (style === "Mixed") {
      const exact = fraction(value);
      if (!exact) throw Error("No simple fraction found.");
      if (!exact.includes("/")) return exact;
      const [num, den] = exact.split("/").map(Number);
      const whole = Math.floor(Math.abs(num) / den);
      if (!whole) return exact;
      return (
        (num < 0 ? "−" : "") + whole + " " + (Math.abs(num) % den) + "/" + den
      );
    }
    return showValue(value, style ? { ...s, style, places: -1 } : s);
  }
  function run(style) {
    const original = entry.value.trim() || s.history.at(-1)?.input;
    const input = original && closeGroups(original);
    if (!input) throw Error("Enter an expression or choose an example.");
    const value = evaluate(input, s);
    entry.value = s.input = input;
    preview.replaceChildren();
    s.result = { value, degrees: s.degrees };
    last = value;
    answered = true;
    const text = print(value, style);
    output.textContent = text;
    const record = { input, text, angle: s.degrees ? "DEG" : "RAD" };
    s.history.push(record);
    if (s.history.length > 75) s.history.shift();
    pos = s.history.length;
    draft = "";
    message(original !== input ? "Added the closing parentheses." : "");
    draw();
    focus(entry);
    entry.setSelectionRange(entry.value.length, entry.value.length);
    output.scrollTop = 0;
  }
  function convert(style) {
    if (answered || !entry.value.trim()) {
      output.textContent = print(answered ? last : s.ans, style);
      message();
    } else run(style);
  }
  function recall(dir) {
    if (!s.history.length) {
      message("No earlier entries in this tab.");
      return;
    }
    if (pos === s.history.length && !answered) draft = entry.value;
    pos = Math.min(s.history.length, Math.max(0, pos + dir));
    choose(s.history[pos]?.input ?? draft, false);
  }
  function prepare(text) {
    if (!answered || text === "DEL" || text === "Backspace") return;
    if (
      entry.selectionStart !== entry.selectionEnd ||
      entry.selectionStart !== entry.value.length
    ) {
      editing();
      return;
    }
    const start = /^(?:[+\-−×÷*/^²³⁻!%→°<>=≠≤≥])/.test(text) ? "Ans" : "";
    choose(start, false);
  }
  function refresh() {
    if (s.result && s.result.degrees !== s.degrees) editing();
    if (answered) output.textContent = showValue(last, s);
    typeset();
    draw();
  }
  draw();
  typeset();
  if (answered) output.textContent = showValue(last, s);
  focus(entry);
  if (entry.value)
    entry.setSelectionRange(entry.value.length, entry.value.length);
  return {
    entry,
    run,
    calculate(expression) {
      choose(expression, false);
      run();
    },
    prepare,
    accept(value) {
      answered = true;
      last = value;
      typeset();
      output.textContent = showValue(value, s);
    },
    convert,
    refresh,
    press(key) {
      if (key === "Enter") {
        run();
        return true;
      }
      if (key === "Up" || key === "Entry" || key === "Down") {
        recall(key === "Down" ? 1 : -1);
        return true;
      }
      return false;
    },
  };
}
