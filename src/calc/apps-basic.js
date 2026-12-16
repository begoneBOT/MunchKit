import { compile, formatNumber } from "./math.js";
const fail = (message) => {
  throw Error(message);
};
export function programName(value) {
  const name = value.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9]{0,7}$/.test(name))
    fail("Use 1–8 letters or digits, starting with a letter.");
  return name;
}
const letter = (s) =>
  /^[A-Z]$/i.test(s) ? s.toLowerCase() : fail("Use a single variable A to Z.");
const string = (s) =>
  /^"(?:[^"]|"")*"$/.test(s) ? s.slice(1, -1).replaceAll('""', '"') : null;
function splitArgs(s) {
  let depth = 0,
    quote = false,
    last = 0;
  const args = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"') quote = !quote;
    if (quote) continue;
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (!depth && c === ",") {
      args.push(s.slice(last, i).trim());
      last = i + 1;
    }
  }
  if (depth || quote) fail("Check parentheses and quotation marks.");
  args.push(s.slice(last).trim());
  if (args.length > 26 || args.some((x) => !x)) fail("Check the arguments.");
  return args;
}
function decode(line) {
  let m;
  const lowered = line.toLowerCase();
  if (["then", "else", "end", "stop", "return", "clrhome"].includes(lowered))
    return { op: lowered };
  if ((m = line.match(/^if\s+(.+?)(\s+then)?$/i)))
    return { op: "if", test: m[1], block: !!m[2] };
  if ((m = line.match(/^(while|repeat)\s+(.+)$/i)))
    return { op: m[1].toLowerCase(), test: m[2] };
  if ((m = line.match(/^for\s*\((.+)\)$/i))) {
    const parts = splitArgs(m[1]);
    if (parts.length < 3 || parts.length > 4)
      fail("Use For(I, start, stop, step).");
    return {
      op: "for",
      variable: letter(parts[0]),
      from: parts[1],
      to: parts[2],
      step: parts[3] || "1",
    };
  }
  if ((m = line.match(/^input\s+(.+)$/i))) {
    const parts = splitArgs(m[1]);
    const label = parts.length === 2 ? string(parts[0]) : "";
    if (label === null || parts.length > 2)
      fail('Use Input "Label",A or Input A.');
    return { op: "input", label, vars: [letter(parts.at(-1))] };
  }
  if ((m = line.match(/^prompt\s+(.+)$/i)))
    return { op: "input", vars: splitArgs(m[1]).map(letter) };
  if ((m = line.match(/^disp\s+(.+)$/i)))
    return { op: "disp", values: splitArgs(m[1]) };
  if ((m = line.match(/^output\s*\((.+)\)$/i))) {
    const args = splitArgs(m[1]);
    if (args.length !== 3) fail("Use Output(row, column, value).");
    return { op: "output", args };
  }
  if ((m = line.match(/^(.+?)(?:→|->)\s*([a-z])$/i)))
    return { op: "store", variable: letter(m[2]), expr: m[1] };
  if ((m = line.match(/^([a-z])\s*=\s*(.+)$/i)))
    return { op: "store", variable: letter(m[1]), expr: m[2] };
  fail("Unknown instruction. See the supported commands.");
}

export function parseProgram(source) {
  if (typeof source !== "string" || source.length > 8000)
    fail("Keep the program within 8,000 characters.");
  const code = [],
    stack = [];
  let line = 0;
  try {
    for (const raw of source.split(/\r?\n/)) {
      line++;
      const s = raw.trim().replace(/^:\s*/, "");
      if (!s || /^rem(?:\s|$)/i.test(s)) continue;
      if (code.length >= 160 || s.length > 300)
        fail("Use up to 160 commands and 300 characters per line.");
      code.push({ ...decode(s), line });
    }
    if (!code.length) fail("Enter a program first.");
    for (const [i, c] of code.entries()) {
      line = c.line;
      if (c.op === "if") {
        if (c.block || code[i + 1]?.op === "then") {
          c.block = true;
          stack.push(i);
        } else {
          if (
            ![
              "disp",
              "store",
              "stop",
              "return",
              "input",
              "output",
              "clrhome",
            ].includes(code[i + 1]?.op)
          )
            fail("Follow If with one command, or use Then and End.");
          c.skip = i + 2;
        }
      } else if (c.op === "then") {
        if (code[i - 1]?.op !== "if") fail("Then must follow If.");
      } else if (["for", "while", "repeat"].includes(c.op)) {
        stack.push(i);
      } else if (c.op === "else") {
        const top = code[stack.at(-1)];
        if (!top || top.op !== "if" || top.otherwise !== undefined)
          fail("Else requires an open If block.");
        top.otherwise = i;
        top.skip = i + 1;
      } else if (c.op === "end") {
        const at = stack.pop(),
          top = code[at];
        if (!top) fail("Unexpected End.");
        c.start = at;
        if (top.otherwise !== undefined) code[top.otherwise].skip = i + 1;
        else top.skip = i + 1;
      }
      if (stack.length > 12) fail("Use up to 12 nested blocks.");
    }
    if (stack.length) {
      line = code[stack.at(-1)].line;
      fail("Add the matching End.");
    }
  } catch (e) {
    throw Error("Line " + line + " · " + e.message);
  }
  return code;
}
function compare(s, calc) {
  const m = s.match(/^(.+?)\s*(<=|>=|<>|!=|==|≤|≥|≠|<|>|=)\s*(.+)$/);
  if (!m) return calc(s) !== 0;
  const a = calc(m[1]),
    b = calc(m[3]);
  switch (m[2]) {
    case "<":
      return a < b;
    case ">":
      return a > b;
    case "≤":
    case "<=":
      return a <= b;
    case "≥":
    case ">=":
      return a >= b;
    case "<>":
    case "!=":
    case "≠":
      return a !== b;
    default:
      return a === b;
  }
}
// All user expressions go through MunchCalc's bounded arithmetic grammar.
// Work with a snapshot and publish variables only on successful completion.
export function* execute(
  source,
  { variables = {}, degrees = false, ans = 0 } = {},
) {
  const code = parseProgram(source);
  const vars = { ...variables },
    lines = [],
    loops = new Map();
  const calc = (s) => {
    const v = compile(s, { variable: false, variables: vars, degrees, ans })();
    if (!Number.isFinite(v))
      fail("Undefined or outside the supported numeric range.");
    return v;
  };
  const show = (s) => {
    const literal = string(s);
    if (literal !== null) return literal;
    ans = calc(s);
    return formatNumber(ans);
  };
  let i = 0,
    steps = 0,
    inputs = 0;
  while (i < code.length) {
    const c = code[i],
      pos = i++;
    try {
      if (++steps > 5000) fail("Program stopped after 5,000 steps.");
      switch (c.op) {
        case "store":
          vars[c.variable] = ans = calc(c.expr);
          break;
        case "input":
          for (const name of c.vars) {
            if (++inputs > 64) fail("Use up to 64 inputs per run.");
            let error = "";
            for (;;) {
              const value = yield {
                name,
                label: c.label || name.toUpperCase(),
                lines: [...lines],
                error,
              };
              try {
                vars[name] = ans = calc(String(value));
                break;
              } catch (e) {
                error = e.message;
              }
            }
          }
          break;
        case "disp":
          lines.push(c.values.map(show).join(" "));
          if (lines.length > 120) fail("Output exceeds 120 lines.");
          break;
        case "output": {
          const [r, k, s] = c.args,
            row = calc(r),
            col = calc(k);
          if (
            !Number.isInteger(row) ||
            !Number.isInteger(col) ||
            row < 1 ||
            row > 120 ||
            col < 1 ||
            col > 80
          )
            fail("Output uses rows 1–120 and columns 1–80.");
          while (lines.length < row) lines.push("");
          const old = lines[row - 1].padEnd(col - 1),
            next = show(s);
          lines[row - 1] = (
            old.slice(0, col - 1) +
            next +
            old.slice(col - 1 + next.length)
          ).slice(0, 300);
          break;
        }
        case "clrhome":
          lines.length = 0;
          break;
        case "if":
        case "while":
          if (!compare(c.test, calc)) i = c.skip;
          break;
        case "else":
          i = c.skip;
          break;
        case "for": {
          const from = calc(c.from),
            to = calc(c.to),
            step = calc(c.step);
          if (![from, to, step].every(Number.isSafeInteger) || !step)
            fail("For needs integer bounds and a nonzero integer step.");
          if ((to - from) / step < 0) {
            i = c.skip;
            break;
          }
          if ((to - from) / step >= 5000) fail("For exceeds 5,000 iterations.");
          loops.set(pos, { value: from, to, step });
          vars[c.variable] = from;
          break;
        }
        case "end": {
          const start = code[c.start];
          if (start.op === "for") {
            const counter = loops.get(c.start),
              next = counter.value + counter.step;
            if (counter.step > 0 ? next <= counter.to : next >= counter.to) {
              vars[start.variable] = counter.value = next;
              i = c.start + 1;
            } else loops.delete(c.start);
          } else if (start.op === "while") i = c.start;
          else if (start.op === "repeat" && !compare(start.test, calc))
            i = c.start + 1;
          break;
        }
        case "stop":
        case "return":
          i = code.length;
          break;
      }
    } catch (e) {
      throw Error("Line " + c.line + " · " + e.message);
    }
  }
  return { variables: vars, ans, lines, steps };
}
