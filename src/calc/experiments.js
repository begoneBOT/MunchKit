import { el } from "../study/dom.js";
import { fmt, listNames, numeric } from "./data-stats.js";

const modes = ["Coins", "Dice", "Cards", "Spinner"];
const success = { Red: 26, Black: 26, Hearts: 13, Aces: 4, "Face cards": 12 };
const limit = 10000;
function whole(value, max) {
  const n = numeric(value);
  if (!Number.isInteger(n) || n < 1 || n > max)
    throw Error("Use a whole number from 1 to " + max + ".");
  return n;
}

// Convolve the per-step transition probabilities instead of enumerating
// complete rolls, flips or ordered hands. A fresh deck starts each hand.
function tally(count, chance) {
  let dist = [1];
  for (let i = 0; i < count; i++) {
    const next = Array(i + 2).fill(0);
    dist.forEach((mass, k) => {
      if (mass) {
        const p = chance(i, k);
        next[k] += mass * (1 - p);
        next[k + 1] += mass * p;
      }
    });
    dist = next;
  }
  return dist;
}
export function experiment(config) {
  const { mode } = config;
  if (mode === "Coins" || mode === "Cards") {
    const cards = mode === "Cards",
      n = whole(config.count, cards ? 8 : 12);
    let chance, title, unit;
    if (cards) {
      if (!Object.hasOwn(success, config.matches))
        throw Error("Choose a card category.");
      const hits = success[config.matches],
        replace = config.replace;
      chance = replace
        ? () => hits / 52
        : (drawn, found) => (hits - found) / (52 - drawn);
      unit = config.matches;
      title =
        n +
        " cards · " +
        unit +
        " · " +
        (replace ? "with" : "without") +
        " replacement";
    } else {
      const p = numeric(config.p);
      if (p < 0 || p > 1) throw Error("Use a heads probability from 0 to 1.");
      chance = () => p;
      unit = "Heads";
      title = n + " flip" + (n === 1 ? "" : "s") + " · P(heads) = " + p;
    }
    return {
      title,
      unit,
      start: 0,
      probabilities: tally(n, chance),
      draw(random) {
        let hits = 0;
        for (let i = 0; i < n; i++) if (random() < chance(i, hits)) hits++;
        return hits;
      },
    };
  }
  if (mode === "Dice") {
    const n = whole(config.count, 3),
      sides = whole(config.sides, 12);
    if (sides < 2) throw Error("Use at least two sides.");
    let dist = [1];
    for (let i = 0; i < n; i++) {
      const next = Array(dist.length + sides - 1).fill(0);
      dist.forEach((mass, j) => {
        for (let k = 0; k < sides; k++) next[j + k] += mass / sides;
      });
      dist = next;
    }
    return {
      title: n + "d" + sides + " · total rolled",
      unit: "Sum",
      start: n,
      probabilities: dist,
      draw(random) {
        let total = n;
        for (let i = 0; i < n; i++) total += Math.floor(random() * sides);
        return total;
      },
    };
  }
  if (mode === "Spinner") {
    const parts = String(config.weights).split(",");
    if (parts.length < 2 || parts.length > 12)
      throw Error("Use 2 to 12 comma-separated weights.");
    const values = parts.map(numeric),
      sum = values.reduce((s, v) => s + v, 0);
    if (
      !Number.isFinite(sum) ||
      values.some((x) => x <= 0 || x / sum < Number.EPSILON)
    )
      throw Error(
        "Use positive weights with a representable total and probabilities.",
      );
    const probabilities = values.map((x) => x / sum);
    return {
      title: "Sectors 1–" + values.length + " · weighted spinner",
      unit: "Sector",
      start: 1,
      probabilities,
      draw(random) {
        let target = random();
        for (let i = 0; i < probabilities.length; i++)
          if ((target -= probabilities[i]) < 0) return i + 1;
        return values.length;
      },
    };
  }
  throw Error("Choose an experiment.");
}
export function simulate(plan, trials, existing = [], random = Math.random) {
  const n = whole(trials, limit);
  if (existing.length + n > limit)
    throw Error(
      "Keep up to 10,000 trials. Start a new run or add fewer trials.",
    );
  const outcomes = existing.slice();
  for (let i = 0; i < n; i++) outcomes.push(plan.draw(random));
  const frequencies = Array(plan.probabilities.length).fill(0);
  let total = 0;
  for (const value of outcomes) {
    frequencies[value - plan.start]++;
    total += value;
  }
  return { outcomes, frequencies, mean: total / outcomes.length };
}

const pct = (p) =>
  p > 0 && p < 1e-5
    ? "<0.001%"
    : p < 1 && p > 0.99999
      ? ">99.999%"
      : fmt(Number((p * 100).toFixed(3))) + "%";
export function mountExperiments(host, ctx) {
  const { button, download, state } = ctx;
  const s = (state.experimentUI ??= {
    mode: "Coins",
    trials: "100",
    target: "L1",
    settings: {
      Coins: { count: "1", p: "0.5" },
      Dice: { count: "2", sides: "6" },
      Cards: { count: "5", matches: "Aces", replace: false },
      Spinner: { weights: "1,2,3,4" },
    },
  });
  const root = el(host, "section", "", "calc-experiments");
  const row = (parent) => el(parent, "div", "", "ce-row");
  const header = row(root);
  el(header, "strong", "Probability simulation");
  button(header, "‹ Apps", () => ctx.open("Apps"));
  const tabs = row(root),
    fields = row(root),
    controls = row(root);
  const status = el(root, "div", "", "ce-note");
  status.setAttribute("role", "status");
  const results = el(root, "div", "", "ce-results");
  const config = () => s.settings[s.mode];
  function report(text = "", error = false) {
    status.textContent = text;
    status.classList.toggle("ce-error", error);
  }
  function plan() {
    return experiment({ mode: s.mode, ...config() });
  }
  function choose(parent, title, options, value, change) {
    const select = el(el(parent, "label", title), "select");
    select.setAttribute("aria-label", title);
    for (const option of options) el(select, "option", option).value = option;
    select.value = value;
    select.onchange = () => change(select.value);
    return select;
  }
  function update(key, v) {
    config()[key] = v;
    config().result = null;
    display();
  }
  function entry(label, key, owner = config()) {
    const field = el(el(fields, "label", label), "input");
    field.type = "text";
    field.inputMode = "decimal";
    field.maxLength = key === "weights" ? 120 : 20;
    field.autocomplete = "off";
    field.value = owner[key];
    field.oninput = () => {
      if (key === "trials") {
        s.trials = field.value;
        report();
      } else update(key, field.value);
    };
    field.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        run();
      }
    };
  }
  function view() {
    fields.replaceChildren();
    const c = config();
    for (const child of tabs.children)
      child.setAttribute("aria-pressed", String(child.textContent === s.mode));
    entry("Trials", "trials", s);
    if (s.mode === "Coins") {
      entry("Flips per trial", "count");
      entry("P(heads)", "p");
    }
    if (s.mode === "Dice") {
      entry("Dice per trial", "count");
      choose(fields, "Sides", ["4", "6", "8", "10", "12"], c.sides, (v) =>
        update("sides", v),
      );
    }
    if (s.mode === "Cards") {
      entry("Cards per hand", "count");
      choose(fields, "Count", Object.keys(success), c.matches, (v) =>
        update("matches", v),
      );
      choose(
        fields,
        "Replacement",
        ["Without", "With"],
        c.replace ? "With" : "Without",
        (v) => update("replace", v === "With"),
      );
    }
    if (s.mode === "Spinner") {
      entry("Sector weights, comma-separated", "weights");
      fields.lastElementChild.classList.add("ce-wide");
    }
    display();
  }
  for (const mode of modes)
    button(tabs, mode, () => {
      s.mode = mode;
      view();
    });
  function run(append = false) {
    try {
      const c = config();
      c.result = simulate(plan(), s.trials, append ? c.result?.outcomes : []);
      display();
    } catch (e) {
      report(e.message, true);
    }
  }
  button(controls, "Run", () => run(), "ce-run");
  const add = button(controls, "Add trials", () => run(true));
  const reset = button(controls, "Reset", () => {
    config().result = null;
    display();
  });
  const counter = el(controls, "span");
  function display() {
    results.replaceChildren();
    report();
    const data = config().result;
    reset.disabled = add.disabled = !data;
    counter.textContent = data
      ? data.outcomes.length.toLocaleString() + " trials"
      : "";
    let cfg;
    try {
      cfg = plan();
    } catch (e) {
      report(e.message, true);
      return;
    }
    const total = data?.outcomes.length ?? 0;
    const last = data?.outcomes.slice(-10).join(" · ");
    el(
      results,
      "div",
      cfg.title + (last ? "   /   Latest " + last : ""),
      "ce-note",
    );
    const table = el(results, "div", "", "ce-chart");
    const key = row(table);
    key.classList.add("ce-bar");
    for (const label of [cfg.unit, "Observed", "Count", "Actual", "Theory"])
      el(key, "strong", label);
    const values = cfg.probabilities.map((p, i) => {
      const count = data?.frequencies[i] ?? 0,
        actual = total ? count / total : 0;
      const line = row(table);
      line.classList.add("ce-bar");
      el(line, "b", String(cfg.start + i));
      const track = el(line, "span", "", "ce-track");
      el(track, "span").style.width = actual * 100 + "%";
      el(track, "i").style.left = p * 100 + "%";
      el(line, "span", total ? String(count) : "—");
      el(line, "span", total ? pct(actual) : "—");
      el(line, "span", pct(p));
      return [cfg.start + i, count, actual, p, total * p];
    });
    el(
      results,
      "div",
      "Bars show observed proportions. The tick marks the theoretical probability." +
        (s.mode === "Cards"
          ? " Each hand begins with a full 52-card deck."
          : ""),
      "ce-note",
    );
    if (!data) {
      report("Run 1–10,000 trials. Add trials continues the same experiment.");
      return;
    }
    const exports = row(results);
    function csv(name, rows) {
      download(
        "MunchCalc-" + s.mode + "-" + name + ".csv",
        new Blob([rows.map((r) => r.join(",")).join("\r\n") + "\r\n"], {
          type: "text/csv;charset=utf-8",
        }),
      );
    }
    button(exports, "Summary CSV", () =>
      csv("summary", [
        [
          cfg.unit,
          "Count",
          "Observed probability",
          "Theoretical probability",
          "Expected count",
        ],
        ...values,
      ]),
    );
    button(exports, "Trials CSV", () =>
      csv("trials", [
        ["Trial", cfg.unit],
        ...data.outcomes.map((v, i) => [i + 1, v]),
      ]),
    );
    button(exports, "Mean " + fmt(data.mean) + " → Ans", () => {
      ctx.setAnswer(data.mean);
      report("Observed mean saved in Ans.");
    });
    const transfer = row(results);
    const target = choose(transfer, "List", listNames, s.target, (v) => {
      s.target = v;
      label();
    });
    const send = button(transfer, "", () => {
      try {
        ctx.setList(listNames.indexOf(target.value), data.outcomes.slice(-999));
        label();
        report(
          "Saved " +
            Math.min(999, total) +
            " outcomes in " +
            target.value +
            ".",
        );
      } catch (e) {
        report(e.message, true);
      }
    });
    function label() {
      send.textContent =
        (state.lists[listNames.indexOf(s.target)].length
          ? "Replace "
          : "Save to ") +
        s.target +
        (total > 999 ? " · last 999" : "");
    }
    label();
    button(transfer, "List editor", () => ctx.open("List"));
  }
  view();
  return {
    press(label) {
      if (label !== "Enter") return false;
      run();
      return true;
    },
    dispose: () => root.remove(),
  };
}
