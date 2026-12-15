import { el, row } from "../study/dom.js";
import { compile, formatNumber as fmt } from "./math.js";
import { drawGraph, drawTable } from "./graph.js";

export function mountCalculator(host) {
  const root = el(host, "section", "", "calc");
  let example = true;
  let ans = 0,
    degrees = false,
    mode = "Calculate",
    second = false,
    active,
    answered = false;
  const view = { cx: 0, cy: 0, radius: 10, start: -4, step: 1 };
  function button(parent, label, fn, style = "") {
    const key = el(parent, "button", label, style);
    key.type = "button";
    key.onclick = fn;
    return key;
  }
  const bar = row(root);
  const modes = ["Calculate", "Y=", "Graph", "Table"];
  const tabs = modes.map((name) => button(bar, name, () => open(name)));
  const angle = button(
    bar,
    "RAD",
    () => {
      degrees = !degrees;
      angle.textContent = degrees ? "DEG" : "RAD";
      if (mode === "Calculate") {
        answered = false;
        result.textContent = "";
      }
      render();
    },
    "angle",
  );
  angle.title = "Switch between radians and degrees";
  const body = el(root, "div", "", "calc-body");
  const screen = el(body, "div", "", "calc-screen");
  const basic = el(screen, "div");
  const problem = entry(basic, "Expression", "e.g. 12 × sin(π / 6)");
  const result = el(basic, "output", "", "calc-answer");
  const history = el(basic, "div", "", "calc-history");
  const plots = el(screen, "div", "", "calc-plots");
  const curves = ["x^2 - 4", "", ""].map((text, i) => {
    const name = "Y" + (i + 1);
    const input = entry(
      plots,
      name,
      i === 1 ? "e.g. 2x + 1" : "Enter a function of x",
    );
    input.value = text;
    const ink = "var(--curve" + i + ")";
    input.parentElement.style.color = ink;
    return { input, name, ink };
  });
  const message = el(screen, "p", "", "calc-message");
  message.setAttribute("role", "status");
  const chart = el(screen, "div", "", "calc-chart");
  const pad = el(body, "div", "", "calc-pad");
  function entry(parent, label, placeholder) {
    const input = el(el(parent, "label", label), "input");
    input.type = "text";
    input.maxLength = 256;
    input.autocomplete = "off";
    input.spellcheck = false;
    input.placeholder = placeholder;
    input.onfocus = () => {
      active = input;
    };
    input.oninput = () => {
      if (input === curves[0].input) example = false;
      answered = false;
      result.textContent = "";
      render();
    };
    input.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        run();
      }
    };
    return input;
  }
  function open(name) {
    mode = name;
    tabs.forEach((tab, i) =>
      tab.setAttribute("aria-pressed", String(name === modes[i])),
    );
    basic.hidden = name !== "Calculate";
    plots.hidden = !basic.hidden;
    if (!basic.hidden) active = problem;
    else if (active === problem || !active) active = curves[0].input;
    active.focus({ preventScroll: true });
    if (active === curves[0].input && example) active.select();
    render();
  }
  function render() {
    message.textContent = "";
    chart.replaceChildren();
    if (mode === "Calculate") return;
    if (mode === "Y=") {
      el(
        chart,
        "p",
        "Enter up to three functions. Choose Graph to trace them or Table to compare values.",
      );
      return;
    }
    try {
      const series = curves
        .filter((c) => c.input.value.trim())
        .map(({ input, name, ink }) => {
          const text = input.value.trim();
          try {
            return { text, name, ink, fn: compile(text, { ans, degrees }) };
          } catch (err) {
            throw Error(name + " · " + err.message);
          }
        });
      if (!series.length) throw Error("Enter at least one function of x.");
      (mode === "Graph" ? drawGraph : drawTable)(chart, series, view, button);
    } catch (err) {
      message.textContent = err.message;
    }
  }
  function run() {
    if (mode !== "Calculate") {
      open(mode === "Table" ? "Table" : "Graph");
      return;
    }
    message.textContent = "";
    result.textContent = "";
    try {
      const formula = problem.value;
      const value = compile(formula, { ans, degrees, variable: false })();
      if (!Number.isFinite(value))
        throw Error("Undefined or outside the supported real-number range.");
      ans = value;
      answered = true;
      result.textContent = fmt(ans);
      const past = button(history, formula + " = " + fmt(value), () => {
        problem.value = formula;
        problem.focus();
        problem.select();
        answered = false;
        result.textContent = "";
        render();
      });
      history.prepend(past);
      if (history.children.length > 5) history.lastChild.remove();
    } catch (err) {
      message.textContent = err.message;
    }
  }
  const functions = [
    ["sin", "asin"],
    ["cos", "acos"],
    ["tan", "atan"],
    ["log", "10^"],
    ["ln", "exp"],
    ["√", "cbrt"],
  ];
  const shifted = [];
  function shift() {
    second = !second;
    modifier.setAttribute("aria-pressed", String(second));
    shifted.forEach((key, i) => (key.textContent = functions[i][+second]));
  }
  function press(label) {
    if (label === "Enter") {
      run();
      return;
    }
    if (
      (label === "x" || label === "x²") &&
      mode === "Calculate" &&
      !problem.value
    ) {
      open("Y=");
      if (label === "x²") label = "x^2";
    }
    const box = active;
    if (answered && box === problem && label !== "DEL") {
      box.value = ["+", "−", "×", "÷", "^", "x²", "!", "%"].includes(label)
        ? "ans"
        : "";
    }
    let a = box.selectionStart,
      b = box.selectionEnd;
    let text = label;
    if (label === "Clear") {
      a = 0;
      b = box.value.length;
      text = "";
    }
    if (label === "DEL") {
      if (a === b) a = Math.max(0, a - 1);
      text = "";
    }
    if (label === "(−)") text = "-";
    if (label === "Ans") text = "ans";
    if (label === "x²")
      text =
        box.selectionEnd - box.selectionStart === box.value.length &&
        box !== problem
          ? "x^2"
          : "²";
    if (box.value.length - (b - a) + text.length > 256) return;
    box.setRangeText(text, a, b, "end");
    box.focus({ preventScroll: true });
    box.oninput();
  }
  const modifier = button(pad, "2nd", shift, "alt");
  modifier.setAttribute("aria-pressed", "false");
  function key(label, cls) {
    button(pad, label, () => press(label), cls);
  }
  for (const k of ["x", "π", "DEL", "Clear"]) key(k, "alt");
  for (const [i, pair] of functions.entries()) {
    const key = button(
      pad,
      pair[0],
      () => {
        press(pair[+second] + "(");
        if (second) shift();
      },
      "fn",
    );
    shifted.push(key);
  }
  for (const k of [
    "x²",
    "^",
    "(",
    ")",
    "7",
    "8",
    "9",
    "÷",
    "abs(",
    "4",
    "5",
    "6",
    "×",
    "!",
    "1",
    "2",
    "3",
    "−",
    "%",
    "0",
    ".",
    "(−)",
    "+",
    "Ans",
  ])
    key(k, /^[0-9.]$/.test(k) ? "num" : "fn");
  key("Enter", "enter");
  el(
    body,
    "p",
    "Type or use the keypad. Press 2nd for inverse functions. Use ^ for powers and % for division by 100.",
    "calc-tips",
  );
  open(mode);
}
