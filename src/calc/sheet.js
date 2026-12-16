import { el } from "../study/dom.js";
import { fmt, listNames } from "./data-stats.js";
import { aggregate, decimalRound, trigValue } from "./numbers.js";

const columns = "ABCDEF",
  height = 40,
  limit = 160;
const address = (row, col) => columns[col] + (row + 1);
const rowOf = (addr) => Number(addr.slice(1)) - 1;
const colOf = (addr) => columns.indexOf(addr[0]);
const valid = (addr) => /^[A-F](?:[1-9]|[1-3]\d|40)$/.test(addr);
const numeric = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
const reference = /^[A-Z]+\d+$/;
const normalize = (s) =>
  s.replace(/[−–]/g, "-").replace(/×/g, "*").replace(/÷/g, "/");
function fail(code, message) {
  throw Object.assign(Error(message), { code });
}
function number(v) {
  if (v === null) return 0;
  if (typeof v === "string") fail("#VALUE!", "Arithmetic requires a number.");
  if (!Number.isFinite(v))
    fail("#NUM!", "Result outside the real-number range.");
  return v;
}
function checked(addr) {
  if (!valid(addr)) fail("#REF!", "Use references within A1:F40.");
  return addr;
}
function evaluateFunction(name, args, degrees) {
  const values = args.filter(Number.isFinite);
  switch (name) {
    case "COUNT":
      return values.length;
    case "SUM":
      return values.length ? aggregate(values) : 0;
    case "AVERAGE":
    case "MEAN":
      if (values.length) return aggregate(values, true);
      break;
    case "MIN":
      return values.length ? Math.min(...values) : 0;
    case "MAX":
      return values.length ? Math.max(...values) : 0;
    case "PRODUCT":
      return values.length ? values.reduce((a, b) => a * b, 1) : 0;
    case "MEDIAN": {
      values.sort((a, b) => a - b);
      const i = values.length >> 1;
      if (i)
        return values.length % 2
          ? values[i]
          : values[i - 1] / 2 + values[i] / 2;
      if (values.length) return values[0];
      break;
    }
    default: {
      if (name === "ROUND" && args.length === 2)
        return decimalRound(number(args[0]), number(args[1]));
      if (args.length !== 1)
        fail("#ARGS!", "Check the number of function arguments.");
      const v = number(args[0]);
      switch (name) {
        case "ROUND":
          return decimalRound(v);
        case "SQRT":
          return Math.sqrt(v);
        case "ABS":
          return Math.abs(v);
        case "SIN":
          return trigValue(v, false, degrees);
        case "COS":
          return trigValue(v, true, degrees);
        case "LN":
          return Math.log(v);
        case "LOG":
          return Math.log10(v);
        default:
          fail("#NAME?", "Unknown function " + name + ".");
      }
    }
  }
  fail("#DIV/0!", "No numeric cells in the range.");
}

// Numeric spreadsheet grammar. Ranges may only occur as function arguments.
// Resolve references through a memoized visitor, never as executable source.
function tokenize(text) {
  const tokens =
    normalize(text)
      .toUpperCase()
      .match(/(?:\d+\.?\d*|\.\d+)(?:E[+-]?\d+)?|[A-Z]+\d*|\S/g) || [];
  const stream = [];
  for (let i = 0; i < tokens.length; i++) {
    if (reference.test(tokens[i]) && tokens[i + 1] === ":") {
      const a = checked(tokens[i]),
        b = checked(tokens[i + 2]),
        range = [];
      for (
        let r = Math.min(rowOf(a), rowOf(b));
        r <= Math.max(rowOf(a), rowOf(b));
        r++
      )
        for (
          let c = Math.min(colOf(a), colOf(b));
          c <= Math.max(colOf(a), colOf(b));
          c++
        )
          range.push(address(r, c));
      stream.push(range);
      i += 2;
    } else stream.push(tokens[i]);
  }
  return stream;
}
function literal(text) {
  const n = number(Number(text));
  if (n === 0 && /[1-9]/.test(text.split(/e/i)[0]))
    fail("#NUM!", "Number too small to represent.");
  return n;
}
function formula(tokens, get, degrees) {
  let i = 0;
  const eat = (t) => tokens[i] === t && ++i;
  function syntax() {
    fail("#ERROR!", "Check the formula syntax.");
  }
  function atom() {
    if (eat("(")) {
      const value = expression();
      if (!eat(")")) syntax();
      return value;
    }
    const t = tokens[i++];
    if (!t) syntax();
    if (Array.isArray(t)) syntax();
    if (numeric.test(t)) return literal(t);
    if (reference.test(t)) return get(checked(t));
    if (t === "PI" && tokens[i] !== "(") return Math.PI;
    if (!/^[A-Z]+$/.test(t) || !eat("(")) syntax();
    const args = [];
    if (!eat(")")) {
      do {
        if (Array.isArray(tokens[i])) {
          for (const ref of tokens[i++]) args.push(get(ref));
        } else args.push(expression());
      } while (eat(","));
      if (!eat(")")) syntax();
    }
    if (t === "PI" && !args.length) return Math.PI;
    return number(evaluateFunction(t, args, degrees));
  }
  function exponent() {
    if (eat("-")) return -number(exponent());
    if (eat("+")) return number(exponent());
    let v = atom();
    while (eat("%")) v = number(v) / 100;
    if (eat("^")) v = number(number(v) ** number(exponent()));
    return v;
  }
  function product() {
    let value = exponent();
    while (tokens[i] === "*" || tokens[i] === "/") {
      const op = tokens[i++],
        b = number(exponent());
      if (op === "/" && b === 0) fail("#DIV/0!", "Division by zero.");
      value = number(op === "*" ? number(value) * b : number(value) / b);
    }
    return value;
  }
  function expression() {
    let value = product();
    while (tokens[i] === "+" || tokens[i] === "-") {
      const op = tokens[i++],
        b = number(product());
      value = number(number(value) + (op === "+" ? b : -b));
    }
    return value;
  }
  const result = expression();
  if (i !== tokens.length) syntax();
  return result ?? 0;
}

export function evaluateSheet(cells, degrees = false) {
  const values = {},
    errors = {},
    pending = new Set();
  function get(addr) {
    if (Object.hasOwn(values, addr)) return values[addr];
    if (Object.hasOwn(errors, addr)) throw errors[addr];
    if (pending.has(addr))
      fail("#CYCLE!", "Circular reference through " + addr + ".");
    pending.add(addr);
    try {
      const text = String(cells[addr] ?? "").trim();
      if (text.length > limit)
        fail("#LIMIT!", "Use up to 160 characters per cell.");
      if (!text) return (values[addr] = null);
      if (text.startsWith("=")) {
        const tokens = tokenize(text.slice(1));
        // Visit dependencies before evaluating arithmetic. A chain of formulas
        // then needs one stack frame per cell, independent of expression depth.
        for (const token of tokens) {
          if (Array.isArray(token)) {
            for (const ref of token) get(ref);
          } else if (reference.test(token)) get(checked(token));
        }
        return (values[addr] = formula(tokens, get, degrees));
      }
      if (text.startsWith("'")) return (values[addr] = text.slice(1));
      const n = normalize(text);
      return (values[addr] = numeric.test(n) ? literal(n) : text);
    } catch (e) {
      errors[addr] = e.code
        ? e
        : Object.assign(Error("Simplify the formula."), { code: "#ERROR!" });
      throw errors[addr];
    } finally {
      pending.delete(addr);
    }
  }
  for (const addr of Object.keys(cells)) {
    checked(addr);
    try {
      get(addr);
    } catch {
      /* Keep independent cells usable while a formula is incomplete. */
    }
  }
  return { values, errors };
}

export function sheetCSV({ values, errors }) {
  if (Object.keys(errors).length)
    throw Error("Correct the highlighted formula errors before exporting.");
  const active = Object.keys(values).filter((key) => values[key] !== null);
  if (!active.length) throw Error("Enter at least one value.");
  const rows = Math.max(...active.map(rowOf)) + 1,
    cols = Math.max(...active.map(colOf)) + 1;
  function quote(v) {
    if (v == null) return "";
    if (typeof v === "number") return String(v);
    const s = /^[\s]*[=+\-@]/.test(v) ? "'" + v : v;
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return (
    Array.from({ length: rows }, (_, r) =>
      Array.from({ length: cols }, (_, c) => quote(values[address(r, c)])).join(
        ",",
      ),
    ).join("\r\n") + "\r\n"
  );
}

export function pasteCells(cells, text, row, col) {
  if (text.length > 50000) throw Error("Paste up to 50,000 characters.");
  const rows = text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
  const next = { ...cells };
  rows.forEach((line, i) =>
    line.split("\t").forEach((v, j) => {
      if (i + row >= height || j + col >= columns.length || v.length > limit)
        throw Error("Paste within A1:F40 and 160 characters per cell.");
      const cell = address(row + i, col + j);
      if (v.trim()) next[cell] = v;
      else delete next[cell];
    }),
  );
  return next;
}

export function mountSheet(host, ctx) {
  const { state, button } = ctx;
  const ui = (state.sheetUI ??= {
    cells: {},
    row: 0,
    col: 0,
    target: "L1",
    undo: [],
  });
  const root = el(host, "section", "", "calc-sheet");
  const bar = () => el(root, "div", "", "cs-row");
  const header = bar();
  el(header, "strong", "Spreadsheet");
  button(header, "‹ Apps", () => ctx.open("Apps"));
  const example = button(header, "Example", () =>
    replace(
      {
        A1: "Item",
        B1: "Qty",
        C1: "Price",
        D1: "Total",
        A2: "Paper",
        B2: "3",
        C2: "4.50",
        D2: "=B2*C2",
        A3: "Pens",
        B3: "2",
        C3: "2.25",
        D3: "=B3*C3",
        A4: "Sum",
        D4: "=SUM(D2:D3)",
      },
      3,
      3,
    ),
  );
  const undo = button(header, "Undo", () => {
    const prior = ui.undo.pop();
    if (!prior) return;
    Object.assign(ui, prior);
    select(ui.row, ui.col);
  });
  const reset = button(header, "Clear sheet", () => replace({}, 0, 0));
  const edit = bar();
  const current = el(edit, "strong", "", "cs-address");
  const box = el(edit, "input");
  box.type = "text";
  box.maxLength = limit;
  box.autocomplete = "off";
  box.spellcheck = false;
  box.placeholder = "Number, label or =SUM(B1:B3)";
  box.setAttribute("aria-label", "Formula or value");
  button(edit, "ƒx", () => {
    if (!box.value.trim().startsWith("=")) {
      box.value = "=" + box.value;
      change();
    }
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }).title = "Start a formula";
  const ans = button(edit, "→ Ans", () => {
    ctx.setAnswer(result.values[active()]);
    report("Saved " + active() + " in Ans.");
  });
  const message = el(root, "div", "", "cs-note");
  message.setAttribute("role", "status");
  const frame = el(root, "div", "", "cs-grid");
  const table = el(frame, "table");
  const top = el(el(table, "thead"), "tr");
  el(top, "th", "#");
  for (const letter of columns) el(top, "th", letter);
  const body = el(table, "tbody"),
    grid = {};
  const active = () => address(ui.row, ui.col);
  let result,
    editing = false;
  function report(text, error = false) {
    message.textContent = text;
    message.classList.toggle("cs-error", error);
  }
  for (let i = 0; i < height; i++) {
    const row = el(body, "tr");
    el(row, "th", String(i + 1));
    for (let j = 0; j < columns.length; j++) {
      const addr = address(i, j);
      const cell = button(el(row, "td"), "", () => select(i, j));
      cell.tabIndex = -1;
      cell.setAttribute("aria-label", addr);
      grid[addr] = cell;
    }
  }
  function snapshot() {
    ui.undo.push({ cells: { ...ui.cells }, row: ui.row, col: ui.col });
    if (ui.undo.length > 20) ui.undo.shift();
  }
  function replace(next, r, c) {
    snapshot();
    ui.cells = next;
    select(r, c);
  }
  function select(r, c, focus = true) {
    editing = false;
    ui.row = Math.max(0, Math.min(height - 1, r));
    ui.col = Math.max(0, Math.min(columns.length - 1, c));
    const addr = active();
    box.value = ui.cells[addr] ?? "";
    refresh();
    if (focus) {
      box.focus({ preventScroll: true });
      box.select();
      const cell = grid[addr],
        bounds = cell.getBoundingClientRect(),
        area = frame.getBoundingClientRect();
      if (bounds.top < area.top + 28)
        frame.scrollTop += bounds.top - area.top - 28;
      else if (bounds.bottom > area.bottom)
        frame.scrollTop += bounds.bottom - area.bottom + 2;
      if (bounds.left < area.left + 30)
        frame.scrollLeft += bounds.left - area.left - 30;
      else if (bounds.right > area.right)
        frame.scrollLeft += bounds.right - area.right + 2;
    }
  }
  function change() {
    if (!editing) {
      snapshot();
      editing = true;
    }
    if (box.value.trim()) ui.cells[active()] = box.value;
    else delete ui.cells[active()];
    refresh();
  }
  box.oninput = change;
  box.onpaste = (e) => {
    const data = e.clipboardData?.getData("text/plain");
    if (!data || !/[\n\r\t]/.test(data)) return;
    e.preventDefault();
    try {
      replace(pasteCells(ui.cells, data, ui.row, ui.col), ui.row, ui.col);
    } catch (err) {
      report(err.message, true);
    }
  };
  function refresh() {
    result = evaluateSheet(ui.cells, state.degrees ?? ctx.degrees);
    const key = active();
    current.textContent = key;
    for (const [addr, cell] of Object.entries(grid)) {
      const value = result.values[addr],
        err = result.errors[addr],
        text =
          err?.code ?? (typeof value === "number" ? fmt(value) : (value ?? ""));
      if (cell.textContent !== text) cell.textContent = text;
      cell.classList.toggle("cs-selected", key === addr);
      cell.classList.toggle("cs-fault", !!err);
      cell.classList.toggle("cs-text", typeof value === "string");
      const tip = addr + "  " + (err?.message ?? text);
      if (cell.title !== tip) cell.title = tip;
    }
    const err = result.errors[key];
    ans.disabled = !Number.isFinite(result.values[key]);
    undo.disabled = !ui.undo.length;
    reset.disabled = !Object.keys(ui.cells).length;
    example.hidden = !reset.disabled;
    report(
      err
        ? key + " · " + err.message
        : result.values[key] != null
          ? key + " = " + result.values[key]
          : "Enter moves down. Tab moves right. Paste spreadsheet rows into the formula bar.",
      !!err,
    );
    listLabel();
  }
  function advance(key) {
    switch (key) {
      case "Enter":
      case "Down":
        select(ui.row + 1, ui.col);
        break;
      case "Up":
        select(ui.row - 1, ui.col);
        break;
      case "Left":
        select(ui.row, ui.col - 1);
        break;
      case "Right":
        select(ui.row, ui.col + 1);
        break;
      default:
        return false;
    }
    return true;
  }
  box.onkeydown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (e.key === "Tab") {
      const next = ui.row * columns.length + ui.col + (e.shiftKey ? -1 : 1);
      if (next < 0 || next >= columns.length * height) return;
      e.preventDefault();
      select(Math.floor(next / columns.length), next % columns.length);
      return;
    }
    if (e.key === "Enter" && e.shiftKey) {
      e.preventDefault();
      advance("Up");
      return;
    }
    if (e.shiftKey) return;
    if (
      (e.key === "ArrowLeft" && box.selectionStart !== 0) ||
      (e.key === "ArrowRight" && box.selectionEnd !== box.value.length)
    )
      return;
    if (advance(e.key.replace(/^Arrow/, ""))) e.preventDefault();
  };
  const bottom = bar();
  const destination = el(el(bottom, "label", "List"), "select");
  destination.setAttribute("aria-label", "Destination list");
  listNames.forEach((name) => (el(destination, "option", name).value = name));
  destination.value = ui.target;
  destination.onchange = () => {
    ui.target = destination.value;
    listLabel();
  };
  const copy = button(bottom, "", () => {
    try {
      const column = columns[ui.col],
        values = [];
      for (let i = 1; i <= height; i++) {
        const key = column + i;
        if (result.errors[key])
          throw Error("Correct " + key + " before copying.");
        if (Number.isFinite(result.values[key]))
          values.push(result.values[key]);
      }
      if (!values.length) throw Error("Choose a column with numeric values.");
      ctx.setList(listNames.indexOf(ui.target), values);
      listLabel();
      report(
        "Copied " +
          values.length +
          (values.length === 1 ? " number to " : " numbers to ") +
          ui.target +
          ". Labels and blanks were skipped.",
      );
    } catch (err) {
      report(err.message, true);
    }
  });
  function listLabel() {
    const exists = state.lists[listNames.indexOf(ui.target)]?.length;
    copy.textContent =
      "Column " +
      columns[ui.col] +
      " → " +
      (exists ? "replace " : "") +
      ui.target;
  }
  button(bottom, "List editor", () => ctx.open("List"));
  button(bottom, "Export CSV", () => {
    try {
      ctx.download(
        "MunchCalc-sheet.csv",
        new Blob([sheetCSV(result)], { type: "text/csv;charset=utf-8" }),
      );
    } catch (err) {
      report(err.message, true);
    }
  });
  const help = el(root, "details", "", "cs-note");
  el(help, "summary", "Formulas and shortcuts");
  el(
    help,
    "div",
    "Use =A2*B2 or =AVERAGE(A1:B4). SUM, COUNT, MIN, MAX, MEDIAN and PRODUCT accept ranges. Try SQRT, ABS, SIN, COS, LOG, LN and ROUND. Arithmetic uses 0 for blanks. Range totals skip labels and blanks.",
  );
  el(
    help,
    "div",
    "A1:F40 · 160 characters per cell. Prefix a label with an apostrophe to keep numeric text. Tab and Shift + Tab change columns. Use Enter or Shift + Enter for rows. Exports keep calculated values. The sheet stays in this tab until reload.",
  );
  select(ui.row, ui.col);
  return { press: advance, refresh, dispose: () => root.remove() };
}
