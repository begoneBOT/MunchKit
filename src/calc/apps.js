import { el } from "../study/dom.js";
import { compile, formatNumber as fmt } from "./math.js";
import { solveTVM, amortization, cashFlows } from "./apps-finance.js";
import { linearSystem, polynomial, units, convert } from "./apps-solvers.js";
import { execute, programName } from "./apps-basic.js";

const menu = [
  ["Finance", "Time value of money, amortization and cash flows"],
  ["Polynomial", "Find real and complex roots through degree 8"],
  ["Systems", "Solve 2 to 6 simultaneous linear equations"],
  ["Units", "Convert lengths, temperatures, speeds and more"],
  ["Prgm", "Write and run short calculation programs", "Programs"],
  ["Conics", "Plot a circle, ellipse, parabola or hyperbola"],
  [
    "Transform",
    "Move, stretch or reflect a parent function",
    "Transform graphs",
  ],
  [
    "Experiments",
    "Try coins, dice, cards and a spinner",
    "Probability simulation",
  ],
  ["Sheet", "Calculate with cells, ranges and formulas", "Spreadsheet"],
  ["Periodic", "Find elements and molar masses", "Periodic table"],
  ["Geometry", "Construct figures and measure angles"],
  ["Science", "Vectors, significant figures and constants", "Science tools"],
];
const shortcut = "1234567890AB";
const div = (host, cls) => el(host, "div", "", cls);
const row = (host) => div(host, "ca-row");
const help = (host, s) => el(host, "div", s, "ca-note");
const tvmLabels = {
  n: "N · periods",
  rate: "I% · annual",
  pv: "PV",
  pmt: "PMT",
  fv: "FV",
  py: "P/Y",
  cy: "C/Y",
};
const samples = () => [
  {
    name: "SUMTO",
    code: 'Input "Count",N\n0→S\nFor(I,1,N)\nS+I→S\nEnd\nDisp "TOTAL",S',
  },
  { name: "HYPOT", code: 'Prompt A,B\nsqrt(A²+B²)→C\nDisp "HYPOTENUSE",C' },
  {
    name: "SIGNS",
    code: 'Prompt X\nIf X<0\nThen\nDisp "NEGATIVE"\nElse\nDisp "ZERO OR POSITIVE"\nEnd',
  },
];
function initial() {
  return {
    finance: "TVM",
    target: "pmt",
    timing: "End",
    values: {
      n: "36",
      rate: "6",
      pv: "12000",
      pmt: "-365",
      fv: "0",
      py: "12",
      cy: "12",
    },
    flows: "-1000, 300, 400, 500",
    discount: "8",
    degree: 2,
    coefficients: { 2: ["1", "-3", "2"] },
    order: 2,
    systems: {
      2: [
        ["1", "1", "5"],
        ["2", "-1", "1"],
      ],
    },
    category: "Length",
    from: "ft",
    to: "m",
    quantity: "6",
    programs: samples(),
    program: 0,
  };
}
function select(parent, label, choices, value, onChange) {
  const field = el(el(parent, "label", label), "select");
  for (const [v, name] of Array.isArray(choices)
    ? choices.map((t) => [t, t])
    : Object.entries(choices)) {
    const o = el(field, "option", String(name));
    o.value = v;
  }
  field.value = value;
  field.onchange = () => onChange(field.value);
  return field;
}
export function mountApps(host, ctx) {
  const { state, button, download, open } = ctx;
  let answer = ctx.ans;
  function setAnswer(value) {
    ctx.setAnswer(value);
    answer = value;
  }
  const ui = (state.appUI ??= initial());
  const root = el(host, "section", "", "calc-apps");
  let current = ctx.mode,
    primary,
    runner,
    resume,
    programSource,
    out,
    message;
  function report(s = "", issue = false) {
    message.textContent = s;
    message.classList.toggle("ca-error", issue);
  }
  function safely(fn) {
    report();
    try {
      fn();
    } catch (e) {
      report(e.message, true);
    }
  }
  function action(parent, label, fn, cls = "") {
    return button(parent, label, () => safely(fn), cls);
  }
  function clear() {
    const target = root.querySelector("input:disabled[placeholder=Solve]");
    if (target) target.value = "";
    out.replaceChildren();
    report();
  }
  function calculate(parent, label, fn) {
    primary = () =>
      safely(() => {
        clear();
        fn();
      });
    button(parent, label, primary, "ca-go");
  }
  function scalar(s) {
    const v = compile(String(s), {
      ans: answer,
      degrees: ctx.degrees,
      variables: ctx.variables,
      variable: false,
    })();
    if (!Number.isFinite(v)) throw Error("Use a finite real value.");
    return v;
  }
  function input(parent, label, value, change) {
    const f = el(label ? el(parent, "label", label) : parent, "input");
    f.type = "text";
    f.inputMode = "decimal";
    f.autocomplete = "off";
    f.spellcheck = false;
    f.maxLength = 256;
    f.value = value;
    f.oninput = () => {
      clear();
      change(f.value);
    };
    f.onkeydown = (e) => {
      if (e.key === "Enter" && primary) {
        e.preventDefault();
        primary();
      }
    };
    return f;
  }
  function result(title, value, suffix = "") {
    const btn = action(
      out,
      "",
      () => {
        setAnswer(value);
        report(title + " stored in Ans.");
      },
      "ca-value",
    );
    el(btn, "span", title);
    el(btn, "strong", fmt(value) + suffix);
    btn.title = "Store in Ans";
  }
  function show(name = current) {
    current = name;
    runner?.return();
    runner = primary = resume = programSource = null;
    root.replaceChildren();
    root.scrollTop = 0;
    const head = row(root);
    if (name !== "Apps")
      action(head, "‹ Apps", () =>
        name === "Units" ? show("Apps") : open("Apps"),
      );
    el(
      head,
      "strong",
      name === "Prgm" ? "PRGM" : name === "Apps" ? "APPS" : name,
      "ca-title",
    );
    const body = div(root, "ca-section");
    message = el(root, "div", "", "ca-note");
    message.setAttribute("role", "status");
    out = div(root, "ca-results");
    if (name === "Apps") {
      help(body, "Choose an app or press its shortcut key.");
      const choices = div(body, "ca-choices");
      menu.forEach(([target, desc, label], i) => {
        const go = () => (target === "Units" ? show("Units") : open(target));
        const b = action(choices, "", go, "ca-menu");
        el(b, "b", shortcut[i]);
        const text = el(b, "span");
        el(text, "strong", label || target);
        el(text, "small", desc);
      });
    } else if (name === "Finance") finance(body);
    else if (name === "Polynomial") poly(body);
    else if (name === "Systems") systems(body);
    else if (name === "Units") converter(body);
    else if (name === "Prgm") program(body);
  }
  function finance(parent) {
    const tabs = row(parent);
    for (const type of ["TVM", "Amortization", "Cash flows"]) {
      const b = action(tabs, type, () => {
        ui.finance = type;
        show();
      });
      b.setAttribute("aria-pressed", String(ui.finance === type));
    }
    if (ui.finance === "Cash flows") {
      const flows = input(
        parent,
        "Cash flows · initial amount first",
        ui.flows,
        (s) => (ui.flows = s),
      );
      flows.maxLength = 6000;
      help(
        parent,
        "Separate equal-period amounts with commas. Include zeros for skipped periods.",
      );
      const bar = row(parent);
      input(
        bar,
        "Discount per period (%)",
        ui.discount,
        (s) => (ui.discount = s),
      );
      calculate(bar, "NPV & IRR", () => {
        const amounts = ui.flows.split(/[,;]/).map(scalar);
        const { npv, irr, reason } = cashFlows(amounts, scalar(ui.discount));
        result("NPV", npv);
        if (irr === null) help(out, "IRR unavailable. " + reason);
        else result("IRR per period", irr, "%");
      });
      return;
    }
    const tvm = ui.finance === "TVM";
    if (tvm) {
      const bar = row(parent);
      const choices = Object.fromEntries(Object.entries(tvmLabels).slice(0, 5));
      select(bar, "Solve for", choices, ui.target, (s) => {
        ui.target = s;
        show();
      });
      select(bar, "Payments", ["End", "Begin"], ui.timing, (s) => {
        ui.timing = s;
        clear();
      });
    }
    const grid = div(parent, "ca-grid"),
      fields = {};
    const keys = tvm ? Object.keys(tvmLabels) : ["n", "rate", "pv", "py", "cy"];
    for (const k of keys) {
      const box = input(
        grid,
        tvmLabels[k],
        ui.values[k],
        (v) => (ui.values[k] = v),
      );
      if (tvm && k === ui.target) {
        box.disabled = true;
        box.value = "";
        box.placeholder = "Solve";
      }
      fields[k] = box;
    }
    help(
      parent,
      tvm
        ? "Use positive receipts and negative payments. P/Y and C/Y are payments and compounds per year."
        : "PV is the initial loan. Payments fall at period end. Balances use full precision before display.",
    );
    const bar = row(parent);
    calculate(bar, tvm ? "Solve" : "Build schedule", () => {
      const terms = { begin: ui.timing === "Begin" };
      for (const k of keys) {
        if (tvm && k === ui.target) continue;
        try {
          terms[k] = scalar(ui.values[k]);
        } catch {
          throw Error("Check " + tvmLabels[k] + ".");
        }
      }
      if (tvm) {
        const v = solveTVM(ui.target, terms);
        ui.values[ui.target] = fields[ui.target].value = fmt(v);
        result(tvmLabels[ui.target], v, ui.target === "rate" ? "%" : "");
        help(out, "Select the result to store it in Ans.");
      } else {
        const values = amortization(terms);
        result("Payment", values.payment);
        result("Total interest", values.interest);
        const titles = [
          "Period",
          "Payment",
          "Principal",
          "Interest",
          "Balance",
        ];
        action(out, "Save schedule CSV", () => {
          const csv = [titles, ...values.rows]
            .map((r) => r.join(","))
            .join("\r\n");
          download(
            "amortization.csv",
            new Blob([csv], { type: "text/csv;charset=utf-8" }),
          );
        });
        const table = el(div(out, "ca-scroll"), "table");
        const heading = el(el(table, "thead"), "tr");
        titles.forEach((s) => el(heading, "th", s));
        const body = el(table, "tbody");
        for (const line of values.rows) {
          const tr = el(body, "tr");
          line.forEach((v, i) => el(tr, "td", String(i ? v.toFixed(2) : v)));
        }
      }
    });
  }
  function poly(parent) {
    const n = ui.degree;
    const bar = row(parent);
    select(bar, "Degree", [1, 2, 3, 4, 5, 6, 7, 8], n, (v) => {
      ui.degree = +v;
      show();
    });
    const values = (ui.coefficients[n] ??= Array.from(
      { length: n + 1 },
      (_, i) => (i === 0 ? "1" : i === n ? "-1" : "0"),
    ));
    help(
      parent,
      "Enter coefficients from the highest power to the constant. Use zero for missing terms.",
    );
    const grid = div(parent, "ca-grid");
    values.forEach((v, i) =>
      input(
        grid,
        n === i ? "Constant" : n === i + 1 ? "x" : "x^" + (n - i),
        v,
        (t) => (values[i] = t),
      ),
    );
    calculate(bar, "Find roots", () => {
      const roots = polynomial(values.map(scalar));
      roots.forEach(([real, imag], i) => {
        const title = "x" + (i + 1);
        if (imag === 0) result(title, real);
        else
          el(
            out,
            "output",
            title +
              " = " +
              fmt(real) +
              (imag < 0 ? " − " : " + ") +
              fmt(Math.abs(imag)) +
              "i",
            "ca-complex",
          );
      });
      help(
        out,
        "Numerical roots. Near-repeated roots can coincide. Select a real root to store it in Ans.",
      );
    });
  }
  function systems(parent) {
    const n = ui.order;
    const bar = row(parent);
    select(bar, "Equations", [2, 3, 4, 5, 6], n, (v) => {
      ui.order = +v;
      show();
    });
    const values = (ui.systems[n] ??= Array.from({ length: n }, (_, r) =>
      Array.from({ length: n + 1 }, (_, c) =>
        c === n ? String(r + 1) : String(+(c === r)),
      ),
    ));
    help(
      parent,
      "Each row is one equation. The rightmost column holds its constant.",
    );
    const grid = el(div(parent, "ca-scroll"), "table", "", "ca-system");
    grid.style.minWidth = (n + 1) * 72 + "px";
    const head = el(el(grid, "thead"), "tr");
    for (let c = 0; c <= n; c++)
      el(head, "th", c === n ? "= b" : "x" + (c + 1));
    const tbody = el(grid, "tbody");
    values.forEach((line, r) => {
      const tr = el(tbody, "tr");
      line.forEach((v, c) => {
        const box = input(el(tr, "td"), "", v, (s) => (line[c] = s));
        box.setAttribute(
          "aria-label",
          "Row " + (r + 1) + " · " + (c === n ? "constant" : "x" + (c + 1)),
        );
        box.onfocus = () => box.select();
      });
    });
    calculate(bar, "Solve", () => {
      const rows = values.map((a) => a.map(scalar));
      const answer = linearSystem(
        rows.map((a) => a.slice(0, -1)),
        rows.map((a) => a.at(-1)),
      );
      answer.forEach((v, i) => result("x" + (i + 1), v));
      help(out, "Select an answer to store it in Ans.");
    });
  }
  function converter(parent) {
    const categories = Object.keys(units);
    const names = Object.keys(units[ui.category]);
    const group = row(parent);
    select(group, "Measure", categories, ui.category, (v) => {
      ui.category = v;
      [ui.from, ui.to] = Object.keys(units[v]);
      show();
    });
    input(group, "Value", ui.quantity, (s) => (ui.quantity = s));
    const bar = row(parent);
    select(bar, "From", names, ui.from, (v) => {
      ui.from = v;
      clear();
    });
    action(bar, "Swap", () => {
      [ui.from, ui.to] = [ui.to, ui.from];
      show();
    });
    select(bar, "To", names, ui.to, (v) => {
      ui.to = v;
      clear();
    });
    calculate(parent, "Convert", () =>
      result(
        "Result",
        convert(scalar(ui.quantity), ui.category, ui.from, ui.to),
        " " + ui.to,
      ),
    );
  }
  function program(parent) {
    const list = ui.programs,
      item = list[ui.program];
    const top = row(parent);
    select(
      top,
      "Program",
      list.map((p) => p.name),
      item.name,
      (v) => {
        ui.program = list.findIndex((p) => p.name === v);
        show();
      },
    );
    action(top, "New", () => {
      if (list.length >= 24) throw Error("Keep up to 24 programs per session.");
      let i = 1;
      while (list.some((p) => p.name === "PRG" + i)) i++;
      list.push({ name: "PRG" + i, code: "" });
      ui.program = list.length - 1;
      show();
      root.querySelector('[aria-label="Program name"]').select();
    });
    const name = input(top, "Name", item.name, () => {});
    name.maxLength = 8;
    name.inputMode = "text";
    name.setAttribute("aria-label", "Program name");
    function rename() {
      const title = programName(name.value);
      if (list.some((p) => p !== item && p.name === title))
        throw Error("That program name is already used.");
      item.name = title;
      name.value = title;
      const s = top.querySelector("select");
      s.options[ui.program].value = title;
      s.options[ui.program].textContent = title;
    }
    action(top, "Rename", rename);
    name.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        safely(rename);
      }
    };
    programSource = el(parent, "textarea", "", "ca-code");
    programSource.setAttribute("aria-label", "Program source");
    programSource.autocomplete = "off";
    programSource.spellcheck = false;
    programSource.rows = 6;
    programSource.maxLength = 8000;
    programSource.value = item.code;
    programSource.oninput = () => {
      item.code = programSource.value;
      screen.hidden = true;
      clear();
    };
    programSource.onkeydown = (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        primary();
      }
    };
    const controls = row(parent);
    const screen = el(parent, "pre", "", "ca-console");
    screen.hidden = true;
    const prompt = row(parent);
    prompt.hidden = true;
    const value = input(prompt, "Input", "", () => {});
    const unlock = () => {
      top.inert = false;
      programSource.disabled = false;
      controls.inert = false;
      prompt.hidden = true;
      runner = null;
      resume = null;
    };
    function advance(answer) {
      let result;
      try {
        result = runner.next(answer);
      } catch (e) {
        unlock();
        throw e;
      }
      const { done, value: data } = result;
      screen.hidden = false;
      screen.textContent = data.lines.join("\n");
      if (done) {
        unlock();
        Object.assign(ctx.variables, data.variables);
        if (Number.isFinite(data.ans)) setAnswer(data.ans);
        if (!data.lines.length) screen.textContent = "Ans = " + fmt(data.ans);
        report("Done · " + data.steps + " steps");
      } else {
        value.parentNode.firstChild.textContent = data.label;
        top.inert = controls.inert = true;
        programSource.disabled = true;
        resume = () => safely(() => advance(value.value));
        if (data.error) report(data.error, true);
        else value.value = "";
        prompt.hidden = false;
        value.focus();
        value.select();
      }
    }
    action(prompt, "Continue", () => resume());
    action(prompt, "Stop", () => {
      runner?.return();
      unlock();
      report("Stopped without updating variables.");
    });
    value.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        resume?.();
      }
    };
    calculate(controls, "Run", () => {
      rename();
      screen.hidden = true;
      runner = execute(item.code, {
        variables: ctx.variables,
        degrees: ctx.degrees,
        ans: answer,
      });
      advance();
    });
    action(controls, "Save TXT", () => {
      rename();
      download(
        item.name + ".txt",
        new Blob([item.code], { type: "text/plain;charset=utf-8" }),
      );
    });
    if (list.length > 1)
      action(controls, "Delete", () => {
        ui.removed = list.splice(ui.program, 1)[0];
        ui.program = Math.max(0, ui.program - 1);
        show();
      });
    if (ui.removed && list.length < 24)
      action(controls, "Undo delete", () => {
        if (list.some((p) => p.name === ui.removed.name))
          throw Error("Rename the conflicting program first.");
        ui.program = list.push(ui.removed) - 1;
        ui.removed = null;
        show();
      });
    const details = el(parent, "details");
    el(details, "summary", "BASIC commands and limits");
    el(
      details,
      "pre",
      'Prompt A,B\nInput "Price",P\nA+B→C\nDisp "Sum",C\nOutput(2,1,C)\nIf C>0\nThen\nDisp "Positive"\nElse\nDisp "Other"\nEnd\nFor(I,1,5,1)\nDisp I\nEnd',
      "ca-console",
    );
    help(
      details,
      "One command per line. If can skip one following command without Then. While and Repeat blocks end with End. Other commands include ClrHome, Stop, Return and Rem. Use A–Z and calculator expressions. Assignment also accepts C=A+B or A+B->C.",
    );
    help(
      details,
      "Limits per run include 160 instructions, 5,000 steps, 12 nested blocks, 64 inputs and 120 output rows. Variables update only after successful completion.",
    );
    help(
      parent,
      "Session programs. Use Save TXT to keep a copy. Ctrl or ⌘ + Enter runs the program.",
    );
  }
  show();
  return {
    press(label) {
      if (
        current === "Apps" &&
        label.length === 1 &&
        menu[shortcut.indexOf(label)]
      ) {
        root.querySelectorAll(".ca-menu")[shortcut.indexOf(label)].click();
        return true;
      }
      if (String(label).toLowerCase() === "enter") {
        if (resume) {
          resume();
          return true;
        }
        if (!primary) return false;
        primary();
        return true;
      }
      return false;
    },
    dispose() {
      runner?.return();
      runner = null;
      root.remove();
    },
  };
}
