import { el, row, field } from "../study/dom.js";
export const templates = {
  frac: ["n/d", ["Numerator", "Denominator"], ["3", "4"]],
  mixed: [
    "U n/d",
    ["Whole number", "Numerator", "Denominator"],
    ["2", "1", "3"],
  ],
  abs: ["Absolute value", ["Number or expression"], ["−7"]],
  nDeriv: ["Derivative", ["Expression", "Variable", "At"], ["x²", "x", "3"]],
  fnInt: [
    "Definite integral",
    ["Expression", "Variable", "Lower", "Upper"],
    ["x²", "x", "0", "3"],
  ],
  sum: [
    "Summation",
    ["Expression", "Variable", "First", "Last"],
    ["n²", "n", "1", "10"],
  ],
  logBase: ["Logarithm", ["Number", "Base"], ["8", "2"]],
  sqrt: ["Square root", ["Number or expression"], ["49"]],
  nPr: ["Permutations", ["Items", "Selections"], ["8", "3"]],
  nCr: ["Combinations", ["Items", "Selections"], ["8", "3"]],
  factorial: ["Factorial", ["Nonnegative integer"], ["5"]],
};
export function templateText(kind, inputs) {
  const values = inputs.map((value) => value.trim());
  if (!values.every(Boolean))
    throw Error("Fill every field to complete the expression.");
  const [a, b, c] = values;
  if (kind === "frac") {
    const group = (t) =>
      /^(?:[a-zπθ]|\d+(?:\.\d+)?)$/i.test(t) ? t : "(" + t + ")";
    return group(a) + "/" + group(b);
  }
  if (kind === "mixed") {
    const n = a.replace("−", "-");
    if (
      !/^[+-]?\d+$/.test(n) ||
      !Number.isSafeInteger(+n) ||
      !/^\d+$/.test(b) ||
      !/^\d+$/.test(c) ||
      !Number.isSafeInteger(+b) ||
      !Number.isSafeInteger(+c) ||
      +b >= +c
    )
      throw Error("Use a whole number and a proper fraction such as 2 1/3.");
    return (
      (n.startsWith("-") ? "−" : "") +
      "(" +
      Math.abs(+n) +
      "+" +
      b +
      "/" +
      c +
      ")"
    );
  }
  if (kind === "factorial") return "(" + a + ")!";
  return kind + "(" + values.join(",") + ")";
}
export function mountTemplate(host, ctx) {
  const { button, focus, insert, open, state, calculate } = ctx;
  const kind = state.template,
    [title, labels, examples] = templates[kind];
  const parent =
    kind === "frac" || kind === "mixed" ? "Fractions" : "Functions";
  const head = row(host);
  button(head, "‹ " + parent, () => open(parent));
  el(head, "strong", title);
  const boxes = el(host, "div", "", "cm-template");
  if (parent === "Fractions")
    boxes.classList.add(kind === "mixed" ? "cm-mixed" : "cm-frac");
  const inputs = labels.map((label, i) => {
    const box = field(
      boxes,
      label,
      "text",
      label === "Variable" ? examples[i] : "",
      label === "Variable" ? 1 : 128,
    );
    box.placeholder = examples[i];
    box.autocomplete = "off";
    box.spellcheck = false;
    box.oninput = preview;
    return box;
  });
  const result = el(host, "output", "", "cm-template-preview");
  function read() {
    return templateText(
      kind,
      inputs.map((input) => input.value),
    );
  }
  function preview() {
    try {
      result.textContent = read();
    } catch {
      result.textContent = "Example · " + templateText(kind, examples);
    }
  }
  const bar = row(host);
  button(bar, "Calculate now", () => calculate(read()), "calc-action");
  button(bar, "Insert", () =>
    insert(kind === "frac" ? "(" + read() + ")" : read()),
  );
  button(bar, "Use example", () => {
    inputs.forEach((box, i) => (box.value = examples[i]));
    preview();
    focus(inputs[0], true);
  });
  el(
    host,
    "p",
    "Enter advances to the next field. Enter on the last field calculates the result.",
  );
  preview();
  focus(inputs[0]);
  return {
    press: (key) => {
      const index = inputs.indexOf(document.activeElement);
      if (key !== "Enter") return false;
      if (index >= 0 && index < inputs.length - 1)
        focus(inputs[index + 1], true);
      else calculate(read());
      return true;
    },
  };
}
