import { el } from "../study/dom.js";
import {
  procedures,
  goodnessOfFit,
  independence,
  anova,
  varianceTest,
  slopeInference,
} from "./data-inference.js";
import {
  listNames,
  transforms,
  transformList,
  regressions,
  numeric,
  readList,
  parseTable,
  rowsFor,
  summary,
  paired,
  fit,
  fmt,
} from "./data-stats.js";
import {
  matrixNames,
  matrixOps,
  readMatrix,
  parseMatrix,
  matrixOperation,
  maxDim,
} from "./data-matrix.js";
import {
  distributionFields,
  hasBounds,
  distribution,
  testFields,
  inference,
} from "./data-prob.js";
import { mountRowTools } from "./matrix-tools.js";
import { preset, legacyFrame, updateFrame } from "./plot-geometry.js";
import {
  plotData,
  plotNames,
  probabilityPlot,
  newStatPlots,
} from "./data-plot.js";

const stats = ["1-Var Stats", "2-Var Stats", ...regressions];
const equations = [
  "ax + b",
  "ax² + bx + c",
  "ax³ + bx² + cx + d",
  "ax⁴ + bx³ + cx² + dx + e",
  "a + b ln(x)",
  "a · bˣ",
  "a · xᵇ",
  "a + bx",
  "ax + b",
  "a sin(bx + c) + d",
  "c / (1 + a e⁻ᵇˣ)",
];
const div = (p, cls) => el(p, "div", "", cls);
const bar = (p) => div(p, "cd-bar");
const fields = (p) => div(p, "cd-fields");
const note = (p, text) => el(p, "div", text, "cd-note");
const strings = (arr) => arr.map((v) => String(v ?? ""));
const blanks = (m, n) => Array.from({ length: m }, () => Array(n).fill(""));
const pageSize = 7;
const enterHandlers = new WeakMap();

function makeSelect(parent, label, choices, current, change, cls = "") {
  const s = el(el(parent, "label", label, cls), "select");
  for (const [val, text] of Array.isArray(choices)
    ? choices.map((v) => [v, v])
    : Object.entries(choices)) {
    const opt = el(s, "option", text);
    opt.value = val;
  }
  s.setAttribute("aria-label", label);
  s.value = current;
  s.onchange = () => change(s.value);
  return s;
}
function input(parent, label, value, onInput, cls = "") {
  const field = el(label ? el(parent, "label", label, cls) : parent, "input");
  field.type = "text";
  field.maxLength = 48;
  field.inputMode = "decimal";
  field.autocomplete = "off";
  field.value = value ?? "";
  field.oninput = () => onInput(field.value);
  return field;
}
function cell(parent, label, value, edit, focus, paste) {
  const field = input(el(parent, "td"), "", value, (v) => {
    edit(v);
    validate();
  });
  field.setAttribute("aria-label", label);
  field.onfocus = () => {
    focus();
    field.select();
  };
  field.onclick = () => focus();
  field.onpaste = (e) => {
    const data = e.clipboardData?.getData("text/plain");
    if (data && /[\s,;\[\]{}]/.test(data)) {
      e.preventDefault();
      paste(data);
    }
  };
  function validate() {
    try {
      if (field.value.trim()) numeric(field.value);
      field.removeAttribute("aria-invalid");
    } catch {
      field.setAttribute("aria-invalid", "true");
    }
  }
  validate();
  return field;
}
function grid(parent, head, rows, render, offset = 0, aliases = []) {
  const wrap = div(parent, "cd-grid");
  const table = el(wrap, "table"),
    tr = el(el(table, "thead"), "tr");
  el(tr, "th", "#");
  head.forEach((h, i) => {
    const title = el(tr, "th", h);
    if (aliases[i]) {
      el(title, "span", aliases[i], "cd-alias");
      title.title = h + " · " + aliases[i];
    }
  });
  const body = el(table, "tbody"),
    cells = [];
  for (let r = 0; r < rows; r++) {
    const row = el(body, "tr");
    el(row, "th", String(r + 1 + offset));
    cells[r] = head.map((_, c) => render(row, r + offset, c));
  }
  return (r, c) => cells[r - offset]?.[c]?.focus();
}
function csv(download, name, rows) {
  download(
    name + ".csv",
    new Blob([rows.map((row) => row.join(",")).join("\r\n") + "\r\n"], {
      type: "text/csv;charset=utf-8",
    }),
  );
}
function pasteBox(parent, button, label, placeholder, apply) {
  const box = el(parent, "details", "", "cd-paste");
  el(box, "summary", label);
  const area = el(box, "textarea");
  area.rows = 3;
  area.maxLength = 150000;
  area.placeholder = placeholder;
  area.setAttribute("aria-label", label);
  button(box, "Import", () => apply(area.value), "cd-action");
}
function currentDrafts(state) {
  const ui = state.dataUI;
  return ui &&
    ui.sourceLists === state.lists &&
    ui.sourceMatrices === state.matrices
    ? ui
    : null;
}
export function validateData(state) {
  const ui = currentDrafts(state);
  if (!ui) return;
  ui.drafts.forEach((values, k) => readList(values, listNames[k]));
  for (const [name, rows] of Object.entries(ui.matrixDrafts)) {
    if (rows.every((row) => row.every((v) => !v.trim()))) continue;
    try {
      readMatrix(rows);
    } catch (error) {
      throw Error("Matrix [" + name + "] · " + error.message);
    }
  }
}
function getPrefs(state) {
  if (!currentDrafts(state)) delete state.dataUI;
  return (state.dataUI ??= {
    sourceLists: state.lists,
    sourceMatrices: state.matrices,
    drafts: state.lists.map(strings),
    matrixDrafts: {},
    x: "L1",
    y: "L2",
    freq: "None",
    stat: stats[0],
    transform: "ascending",
    target: "L6",
    listSource: "L1",
    listY: "L2",
    listModel: regressions[0],
    binDrafts: {},
    col: 0,
    row: 0,
    first: "A",
    second: "B",
    op: "rref",
    store: "C",
    scalar: "2",
    mRow: 0,
    mCol: 0,
    dist: "normalcdf",
    test: "TInterval",
    params: {},
    alternatives: {},
  });
}

export function mountData(host, ctx) {
  const { state, mode, open, button, download, setAnswer, setCurve } = ctx;
  const ui = getPrefs(state),
    root = el(host, "section", "", "calc-data");
  let primary, move, status, output;
  const headers = {
    Stat: "Statistics",
    List: "List editor",
    StatPlot: "Stat plots",
    Matrix: "Matrices",
    Distr: "Distributions",
    Tests: "Tests & intervals",
  };
  function listLabel(name) {
    const alias = state.listNames?.[listNames.indexOf(name)];
    return alias ? name + " · " + alias : name;
  }
  function select(parent, label, choices, current, change, cls) {
    const items =
      Array.isArray(choices) &&
      choices.includes("L1") &&
      state.listNames?.some(Boolean)
        ? Object.fromEntries(choices.map((n) => [n, listLabel(n)]))
        : choices;
    return makeSelect(parent, label, items, current, change, cls);
  }
  function message(text = "", error = false) {
    status.textContent = text;
    status.classList.toggle("cd-error", error);
  }
  function clear() {
    output.replaceChildren();
    message();
  }
  function run(fn) {
    clear();
    try {
      fn();
    } catch (error) {
      message(error.message, true);
    }
  }
  function go(parent, label, fn) {
    primary = () => run(fn);
    button(parent, label, primary, "cd-action");
  }
  function navigate(parent, name) {
    button(parent, headers[name], () => open(name));
  }
  function setResult(parent, values) {
    const list = div(parent, "cd-values");
    for (const [label, value] of Object.entries(values)) {
      const valid = Number.isFinite(value);
      const b = button(
        list,
        "",
        () => {
          setAnswer(value);
          message(label + " saved in Ans.");
        },
        "cd-result",
      );
      b.disabled = !valid;
      b.title = valid
        ? "Save " + label + " in Ans"
        : "Undefined for these data";
      el(b, "span", label);
      el(b, "strong", fmt(value));
    }
  }
  function read(name) {
    return readList(ui.drafts[listNames.indexOf(name)], name);
  }
  function rows(pair, { x, y, freq } = ui) {
    return rowsFor(
      read(x),
      pair ? read(y) : undefined,
      freq !== "None" ? read(freq) : undefined,
    );
  }
  function syncList(j) {
    try {
      state.lists[j] = read(listNames[j]);
    } catch {
      state.lists[j] = [];
    }
  }
  function render() {
    root.replaceChildren();
    primary = move = null;
    const top = bar(root);
    el(top, "strong", headers[mode], "cd-title");
    if (["List", "Stat", "StatPlot"].includes(mode)) {
      for (const panel of ["List", "Stat", "StatPlot"])
        if (panel !== mode) navigate(top, panel);
    } else if (mode !== "Matrix") {
      navigate(top, mode === "Tests" ? "Distr" : "Tests");
    }
    const body = div(root, "cd-body");
    status = el(root, "div", "", "cd-note");
    status.setAttribute("role", "status");
    output = div(root, "cd-output");
    if (mode === "List") listEditor(body);
    else if (mode === "Matrix") matrixEditor(body);
    else if (mode === "Stat" || mode === "StatPlot") statistics(body);
    else probabilities(body);
  }
  function listEditor(body) {
    const start = Math.floor(ui.row / pageSize) * pageSize,
      n = Math.min(999 - start, pageSize);
    const tools = bar(body);
    const jump = (r) => {
      ui.row = Math.max(0, Math.min(998, r));
      render();
    };
    const previous = button(tools, "‹", () => jump(start - pageSize));
    previous.disabled = !start;
    previous.setAttribute("aria-label", "Previous list rows");
    el(tools, "span", start + 1 + "–" + (start + n));
    const nextPage = button(tools, "›", () => jump(start + pageSize));
    nextPage.disabled = start + n >= 999;
    nextPage.setAttribute("aria-label", "Next list rows");
    const selected = el(tools, "strong", "", "cd-current");
    const remove = button(tools, "Delete cell", () => {
      ui.drafts[ui.col].splice(ui.row, 1);
      syncList(ui.col);
      render();
    });
    remove.title = "Shift cells below this one up";
    const empty = button(tools, "", () => {
      const j = ui.col;
      ui.undo = { j, before: ui.drafts[j] };
      ui.drafts[j] = [];
      syncList(j);
      ui.row = 0;
      render();
    });
    if (ui.undo)
      button(tools, "Undo clear", () => {
        const { j, before } = ui.undo;
        ui.drafts[j] = before;
        syncList(j);
        ui.undo = null;
        ui.col = j;
        render();
      });
    let example;
    const refresh = () => {
      if (example && ui.drafts.some((arr) => arr.length)) example.remove();
      selected.textContent = listNames[ui.col] + "(" + String(ui.row + 1) + ")";
      empty.textContent = "Clear " + listNames[ui.col];
      empty.disabled = !ui.drafts[ui.col].length;
      remove.disabled = ui.row >= ui.drafts[ui.col].length;
    };
    function bulk(text, r, j, replace) {
      run(() => {
        let lines = parseTable(text);
        if (
          lines.length === 1 &&
          !text.includes("\t") &&
          !/^L1[, \t]/.test(text)
        )
          lines = lines[0].map((v) => [v]);
        const width = Math.max(...lines.map((line) => line.length));
        if (j + width > 6 || r + lines.length > 999)
          throw Error("The pasted values would extend beyond L6 or row 999.");
        const changes = Array.from({ length: width }, (_, k) => {
          const next = replace ? [] : ui.drafts[j + k].slice();
          for (let i = 0; i < lines.length; i++)
            next[r + i] = lines[i][k]?.trim() || "";
          return strings(readList(next, listNames[j + k]));
        });
        changes.forEach((arr, k) => {
          ui.drafts[j + k] = arr;
          syncList(j + k);
        });
        ui.col = j;
        ui.row = r;
        ui.undo = null;
        render();
        message(
          "Imported " +
            changes.map((_, k) => listNames[j + k]).join(", ") +
            ".",
        );
      });
    }
    const focus = grid(
      body,
      listNames,
      n,
      (tr, r, j) =>
        cell(
          tr,
          listNames[j] + " row " + (r + 1),
          ui.drafts[j][r],
          (v) => {
            clear();
            ui.drafts[j][r] = v;
            syncList(j);
            if (ui.undo?.j === j) {
              ui.undo = null;
              tools.lastElementChild.remove();
            }
            refresh();
          },
          () => {
            ui.row = r;
            ui.col = j;
            refresh();
          },
          (text) => bulk(text, r, j, false),
        ),
      start,
      state.listNames,
    );
    refresh();
    move = (dr, dc, enter) => {
      const text = ui.drafts[ui.col][ui.row]?.trim();
      if (enter && text && /[,;\s]/.test(text)) {
        bulk(text, ui.row, ui.col, false);
        return;
      }
      ui.row = Math.min(998, Math.max(0, ui.row + dr));
      ui.col = Math.max(0, Math.min(5, ui.col + dc));
      if (ui.row < start || ui.row >= start + n) {
        render();
        move(0, 0);
      } else focus(ui.row, ui.col);
    };
    const actions = bar(body);
    if (!ui.drafts.some((arr) => arr.length)) {
      example = button(
        actions,
        "Load sample",
        () => {
          if (ui.drafts.some((arr) => arr.length)) {
            message("Clear the lists before loading sample data.");
            return;
          }
          bulk("1,3,1\n2,4,2\n3,7,1\n4,6,3\n5,9,1\n6,10,2", 0, 0, true);
        },
        "cd-action",
      );
      example.title = "Fill L1, L2 and L3 with x, y and frequency data";
    }
    button(actions, "Export CSV", () =>
      run(() => {
        const lists = listNames.map(read),
          count = Math.max(...lists.map((col) => col.length));
        if (!count) throw Error("Enter at least one value to export.");
        csv(download, "MunchCalc-lists", [
          listNames,
          ...Array.from({ length: count }, (_, i) =>
            lists.map((col) => col[i] ?? ""),
          ),
        ]);
        message("Exported L1 through L6.");
      }),
    );
    note(actions, "Enter moves down. Paste a column or table into a cell.");
    pasteBox(
      body,
      button,
      "Import lists starting in the selected column",
      "One list with commas, or multiple rows of CSV or tab-separated values. Replaces imported columns.",
      (s) => bulk(s, 0, ui.col, true),
    );
    const aliasBox = el(body, "details", "", "cd-paste");
    const nameList = el(aliasBox, "summary", "Name a list");
    const aliasRow = fields(aliasBox);
    const index = () => listNames.indexOf(slot.value);
    const slot = select(
      aliasRow,
      "List to name",
      listNames,
      listNames[ui.col],
      () => {
        alias.value = state.listNames?.[index()] || "";
        clear();
      },
    );
    const alias = input(aliasRow, "List name", state.listNames?.[ui.col], () =>
      clear(),
    );
    alias.inputMode = "text";
    alias.autocapitalize = "characters";
    alias.maxLength = 8;
    alias.setAttribute("aria-label", "List name");
    alias.placeholder = "HEIGHT";
    // Initialize before the details opens. Its later toggle event can race a
    // fast selection or keyboard edit and change the intended destination.
    nameList.onclick = () => {
      if (aliasBox.open) return;
      slot.value = listNames[ui.col];
      alias.value = state.listNames?.[ui.col] || "";
    };
    function rename(name) {
      const j = index();
      if (
        state.listNames?.some((value, i) => name && i !== j && value === name)
      ) {
        message("That name already belongs to another list.", true);
        return;
      }
      (state.listNames ??= Array(6).fill(""))[j] = name;
      render();
      message(
        name
          ? listLabel(listNames[j]) + " saved. Use ∟" + name + " on Home."
          : "Name removed from " + listNames[j] + ".",
      );
    }
    const save = button(
      aliasRow,
      "Save name",
      () => {
        const raw = alias.value.trim(),
          name = raw.toUpperCase();
        if (
          !/^[A-Za-z][A-Za-z0-9]{0,7}$/.test(raw) ||
          listNames.includes(name)
        ) {
          message(
            "Use 1–8 letters or digits, starting with A–Z. L1–L6 are reserved.",
            true,
          );
          return;
        }
        rename(name);
      },
      "cd-action",
    );
    enterHandlers.set(alias, () => save.click());
    button(aliasRow, "Remove name", () => rename(""));
    note(
      aliasBox,
      "Up to 8 letters or digits, starting with A–Z. Use ∟HEIGHT on Home in place of L1 if you name L1 HEIGHT.",
    );
    const extra = el(body, "details", "", "cd-paste");
    el(extra, "summary", "List operations");
    const toolsRow = fields(extra);
    const update = () => {
      toolsRow.replaceChildren();
      select(
        toolsRow,
        "Operation",
        transforms,
        ui.transform,
        (v) => {
          ui.transform = v;
          update();
          clear();
        },
        "cd-wide",
      );
      select(toolsRow, "From", listNames, ui.listSource, (v) => {
        ui.listSource = v;
        clear();
      });
      if (ui.transform === "residual") {
        select(toolsRow, "Y list", listNames, ui.listY, (v) => {
          ui.listY = v;
          clear();
        });
        select(
          toolsRow,
          "Fit",
          regressions,
          ui.listModel,
          (v) => {
            ui.listModel = v;
            clear();
          },
          "cd-wide",
        );
      }
      select(toolsRow, "To", listNames, ui.target, (v) => {
        ui.target = v;
        update();
        clear();
      });
      const target = listNames.indexOf(ui.target);
      const action = ui.drafts[target].length ? "Replace " : "Save to ";
      button(
        toolsRow,
        action + ui.target,
        () =>
          run(() => {
            const result = transformList(
              ui.transform,
              read(ui.listSource),
              ui.listModel,
              ui.transform === "residual" ? read(ui.listY) : undefined,
            );
            ui.drafts[target] = strings(result);
            syncList(target);
            ui.col = target;
            ui.row = 0;
            ui.undo = null;
            render();
            message(transforms[ui.transform] + " saved in " + ui.target + ".");
          }),
        "cd-action",
      );
    };
    update();
    note(
      extra,
      "These operations use each row once. Choose an empty destination to keep the original values.",
    );
  }

  function matrixEditor(body) {
    const key = ui.first,
      arr = (ui.matrixDrafts[key] ??=
        state.matrices[key]?.map(strings) ?? blanks(2, 2));
    const m = arr.length,
      n = arr[0].length;
    function update() {
      try {
        state.matrices[key] = readMatrix(arr);
      } catch {
        delete state.matrices[key];
      }
    }
    function save(name, matrix) {
      ui.matrixDrafts[name] = matrix.map(strings);
      state.matrices[name] = matrix;
      ui.first = name;
      ui.mRow = ui.mCol = 0;
      render();
    }
    function paste(text) {
      run(() => save(key, parseMatrix(text)));
    }
    const source = fields(body);
    select(source, "Edit", matrixNames, key, (v) => {
      ui.first = v;
      ui.mRow = ui.mCol = 0;
      render();
    });
    let height = m,
      width = n;
    const rowField = input(source, "Rows", m, (v) => {
      height = v;
      clear();
    });
    const colField = input(source, "Columns", n, (v) => {
      width = v;
      clear();
    });
    const resize = button(source, "Resize", () =>
      run(() => {
        const h = numeric(height),
          w = numeric(width);
        if (![h, w].every((x) => Number.isInteger(x) && x >= 1 && x <= maxDim))
          throw Error("Use 1 to 20 rows and columns.");
        const fill = arr.some((row) => row.some((v) => v.trim())) ? "0" : "";
        ui.matrixDrafts[key] = blanks(h, w).map((row, i) =>
          row.map((_, j) => arr[i]?.[j] ?? fill),
        );
        try {
          state.matrices[key] = readMatrix(ui.matrixDrafts[key]);
        } catch {
          delete state.matrices[key];
        }
        ui.mRow = ui.mCol = 0;
        render();
      }),
    );
    enterHandlers.set(rowField, () => resize.click());
    enterHandlers.set(colField, () => resize.click());
    button(source, "CSV", () =>
      run(() => csv(download, "MunchCalc-" + key, readMatrix(arr))),
    );
    const focus = grid(
      body,
      Array.from({ length: n }, (_, i) => String(i + 1)),
      m,
      (tr, i, j) =>
        cell(
          tr,
          key + " row " + (i + 1) + " column " + (j + 1),
          arr[i][j],
          (v) => {
            arr[i][j] = v;
            update();
            clear();
          },
          () => {
            ui.mRow = i;
            ui.mCol = j;
          },
          paste,
        ),
    );
    move = (dr, dc, enter) => {
      if (enter) {
        dc = 1;
        dr = 0;
        if (ui.mCol === n - 1) {
          if (ui.mRow === m - 1) {
            operation.focus();
            return;
          }
          dr = 1;
          dc = 1 - n;
        }
      }
      focus(
        Math.min(m - 1, Math.max(0, ui.mRow + dr)),
        Math.min(n - 1, Math.max(0, ui.mCol + dc)),
      );
    };
    pasteBox(
      body,
      button,
      "Replace [" + key + "] from pasted rows",
      "1, 2" + String.fromCharCode(10) + "3, 4",
      paste,
    );
    const op = fields(body);
    const names = Object.fromEntries(
      Object.entries(matrixOps).map(([id, label]) => [
        id,
        label.replace(
          /[AB]/g,
          (a) => "[" + (a === "A" ? key : ui.second) + "]",
        ),
      ]),
    );
    const operation = select(
      op,
      "Operation",
      names,
      ui.op,
      (v) => {
        ui.op = v;
        render();
      },
      "cd-wide",
    );
    if (["add", "subtract", "multiply", "solve", "augment"].includes(ui.op))
      select(op, "Second", matrixNames, ui.second, (v) => {
        ui.second = v;
        render();
      });
    if (["scale", "power"].includes(ui.op))
      input(op, ui.op === "scale" ? "k" : "n", ui.scalar, (v) => {
        ui.scalar = v;
        clear();
      });
    go(op, "Calculate", () => {
      const b = ui.matrixDrafts[ui.second] ?? state.matrices[ui.second];
      if (
        ["add", "subtract", "multiply", "solve", "augment"].includes(ui.op) &&
        !b
      )
        throw Error("Enter matrix [" + ui.second + "] before calculating.");
      const result = matrixOperation(
        ui.op,
        ui.op === "identity" ? arr.map((row) => row.map(() => 0)) : arr,
        b,
        ui.scalar,
      );
      if (!Array.isArray(result)) {
        setResult(output, { [names[ui.op]]: result });
        return;
      }
      const tools = fields(output);
      select(tools, "Save as", matrixNames, ui.store, (v) => {
        ui.store = v;
        store.textContent = "Store → [" + v + "]";
      });
      const store = button(tools, "Store → [" + ui.store + "]", () => {
        save(ui.store, result);
        message("Result saved as [" + ui.store + "].");
      });
      button(tools, "Result CSV", () =>
        csv(download, "MunchCalc-result", result),
      );
      const table = el(div(output, "cd-grid cd-matrix"), "table");
      for (const row of result) {
        const tr = el(table, "tr");
        for (const v of row) el(tr, "td", fmt(v));
      }
    });
    note(
      body,
      "Up to 20 × 20. Paste a table into a cell to replace this matrix.",
    );
    mountRowTools(body, ctx, enterHandlers);
  }

  function plotSettings() {
    if (!state.statPlots) {
      const { x, y, freq } = ui;
      state.statPlots = newStatPlots();
      Object.assign(state.statPlots.plots[0], { x, y, freq });
    }
    return state.statPlots;
  }
  function showFit({ x, y, freq }, overlay) {
    const { plots, index } = plotSettings();
    Object.assign(plots[index], { x, y, freq, plot: plotNames[0], overlay });
    open("StatPlot");
  }
  function statistics(body) {
    const plotting = mode === "StatPlot";
    let prefs = ui,
      slot;
    if (plotting) {
      const settings = plotSettings();
      slot = settings.index;
      prefs = settings.plots[slot];
      const tabs = bar(body);
      tabs.setAttribute("role", "group");
      tabs.setAttribute("aria-label", "Stat plot definitions");
      settings.plots.forEach((p, i) => {
        const selected = i === slot;
        const tab = button(
          tabs,
          "Plot " + (i + 1),
          () => {
            if (selected) return;
            settings.index = i;
            render();
            root
              .querySelector('[aria-pressed="true"]')
              ?.focus({ preventScroll: true });
          },
          selected ? "cd-action" : "",
        );
        tab.setAttribute("aria-pressed", String(selected));
        tab.title = p.plot + " · " + listLabel(p.x);
      });
    }
    const pair = plotting
      ? plotNames.indexOf(prefs.plot) < 2
      : ui.stat !== stats[0];
    const source = fields(body);
    function choose(label, key, choices, wide = false) {
      return select(
        source,
        label,
        choices,
        prefs[key],
        (v) => {
          prefs[key] = v;
          render();
        },
        wide ? "cd-wide" : "",
      );
    }
    if (plotting) choose("Type", "plot", plotNames, true);
    else choose("Calculation", "stat", stats, true);
    choose("X list", "x", listNames);
    if (pair) choose("Y list", "y", listNames);
    choose("Frequency", "freq", ["None", ...listNames]);
    const actions = fields(body);
    if (plotting && pair)
      select(
        actions,
        "Overlay",
        ["None", ...regressions],
        prefs.overlay,
        (v) => {
          prefs.overlay = v;
          clear();
        },
        "cd-wide",
      );
    if (plotting && prefs.plot === "Normal probability")
      choose("Data axis", "axis", ["X", "Y"]);
    if (plotting && prefs.plot === "Histogram")
      input(actions, "Bins", ui.binDrafts[slot] ?? prefs.bins, (v) => {
        ui.binDrafts[slot] = v;
        if (/^(?:[1-9]|[1-5][0-9]|60)$/.test(v)) prefs.bins = v;
        clear();
      });
    function result() {
      const points = rows(pair, prefs);
      if (plotting) {
        const curve =
          pair && prefs.overlay !== "None" ? fit(points, prefs.overlay) : null;
        const bins = ui.binDrafts[slot] ?? prefs.bins;
        plotData(
          output,
          points,
          { ...prefs, bins, x: listLabel(prefs.x), y: listLabel(prefs.y) },
          button,
          curve,
        );
        if (prefs.plot === "Histogram") prefs.bins = String(numeric(bins));
        if (curve?.warning)
          note(output, curve.warning).classList.add("cd-error");
        return;
      }
      if (ui.stat === stats[0] || ui.stat === stats[1]) {
        const xy = pair ? paired(points) : null,
          x = xy?.x ?? summary(points);
        const values = { n: x.n };
        if (pair)
          Object.assign(values, {
            r: xy.r,
            Σxy: xy.xy,
            "Cov(x,y)": xy.covariance,
          });
        for (const k of pair ? ["x", "y"] : ["x"]) {
          const data = xy?.[k] ?? x;
          Object.assign(values, {
            [k + "̄"]: data.mean,
            ["Σ" + k]: data.total,
            ["Σ" + k + "²"]: data.squares,
            ["S" + k]: data.sample,
            ["σ" + k]: data.population,
            ["min " + k]: data.min,
            ["Q1 " + k]: data.q1,
            ["Med " + k]: data.median,
            ["Q3 " + k]: data.q3,
            ["max " + k]: data.max,
            ["IQR " + k]: data.q3 - data.q1,
          });
        }
        setResult(output, values);
        note(
          output,
          "Select a result to save it in Ans. S is sample SD and σ is population SD.",
        );
      } else {
        const reg = fit(points, ui.stat);
        const head = bar(output);
        el(
          head,
          "strong",
          "y = " + equations[regressions.indexOf(ui.stat)],
          "cd-formula",
        );
        button(head, "Plot with data", () => showFit(ui, ui.stat)).title =
          "Replace the selected Stat Plot with the data and fit";
        button(head, "Replace Y1 & graph", () => {
          try {
            const view = state.graphs?.Func?.view;
            const bounds =
              view &&
              preset(
                "ZoomStat",
                view.bounds ?? legacyFrame(view),
                [],
                false,
                points.flatMap((p) => [p, { x: p.x, y: reg.predict(p.x) }]),
              );
            setCurve(reg.curve, 0);
            if (view) {
              view.bounds ??= legacyFrame(view);
              updateFrame(view, bounds);
              view.plotFunction = "Y1";
              delete view.traceX;
            }
            open("Graph");
          } catch (error) {
            message(error.message, true);
          }
        });
        button(head, "Residuals CSV", () =>
          csv(download, "MunchCalc-residuals", [
            ["Row", "x", "y", "Count", "Fitted", "Residual"],
            ...points.map((r) => {
              const fitted = reg.predict(r.x);
              return [r.index + 1, r.x, r.y, r.w, fitted, r.y - fitted];
            }),
          ]),
        ).title =
          "Export fitted values and residuals for each positive-count row";
        const values = Object.fromEntries(
          reg.values.map((v, i) => ["abcde"[i], v]),
        );
        values["R²"] = reg.r2;
        if (reg.values.length === 2 && ui.stat !== "Med-Med") values.r = reg.r;
        if (reg.period) values.Period = reg.period;
        values.n = reg.n;
        setResult(output, values);
        if (reg.warning) note(output, reg.warning).classList.add("cd-error");
        if (reg.note) note(output, reg.note);
        if (reg.points)
          note(
            output,
            reg.points
              .map((p) => "(" + fmt(p.x) + ", " + fmt(p.y) + ")")
              .join("  ·  "),
          );
        note(
          output,
          reg.logY
            ? "R² and r use ln(y). Select a number to save it in Ans."
            : "Select a number to save it in Ans.",
        );
        const predict = fields(output);
        let value = String(points[0].x);
        const out = el(output, "output", "", "cd-formula");
        const predictField = input(predict, "Predict at x", value, (v) => {
          value = v;
          out.textContent = "";
        });
        const predictButton = button(predict, "Predict y", () => {
          try {
            const n = reg.predict(numeric(value));
            if (!Number.isFinite(n))
              throw Error("Outside the fitted model’s domain.");
            out.textContent = "ŷ = " + fmt(n);
          } catch (e) {
            out.textContent = e.message;
          }
        });
        enterHandlers.set(predictField, () => predictButton.click());
      }
    }
    go(actions, plotting ? "Draw plot" : "Calculate", result);
    if (!ui.drafts[listNames.indexOf(prefs.x)].length)
      note(actions, "Enter values in " + prefs.x + " in the list editor.");
    else if (prefs.freq !== "None")
      note(actions, "Frequencies are whole counts.");
    if (plotting && ui.drafts[listNames.indexOf(prefs.x)].length) primary();
  }

  function advancedTests(body, head, name) {
    const settings = (ui.advanced ??= {
      observed: "L1",
      expected: "L2",
      df: "",
      table: "A",
      store: "B",
      groups: listNames.slice(),
      count: "3",
      sampleMode: "Lists",
      sample1: "L1",
      sample2: "L2",
      s1: "",
      n1: "",
      s2: "",
      n2: "",
      varianceAlternative: "≠",
      slopeAlternative: "≠",
      x: ui.x,
      y: ui.y,
      freq: ui.freq,
      slope: "0",
      confidence: "0.95",
    });
    const first = fields(body);
    const selector = (
      title,
      key,
      options = listNames,
      redraw = false,
      parent = first,
    ) =>
      select(parent, title, options, settings[key], (v) => {
        settings[key] = v;
        clear();
        if (redraw) render();
      });
    const entry = (label, key) =>
      input(first, label, settings[key], (v) => {
        settings[key] = v;
        clear();
      });
    const alternative = (key, lhs, rhs) =>
      selector(
        "Alternative",
        key,
        Object.fromEntries(
          ["≠", "<", ">"].map((sign) => [sign, lhs + " " + sign + " " + rhs]),
        ),
        false,
        head,
      );
    let compute,
      subtitle,
      caption,
      filename,
      source,
      interval = false;
    switch (name) {
      case "χ²GOF-Test": {
        selector("Observed", "observed");
        selector("Expected", "expected");
        entry("df (optional)", "df").placeholder = "Auto";
        subtitle =
          "Goodness of fit · Use whole observed counts and positive expected counts with matching totals. Blank df uses categories minus one.";
        caption = "Contributions to χ²";
        filename = "goodness-of-fit";
        source = () => [
          "Observed",
          settings.observed,
          "Expected",
          settings.expected,
        ];
        compute = () =>
          goodnessOfFit(
            read(settings.observed),
            read(settings.expected),
            settings.df.trim() ? numeric(settings.df) : undefined,
          );
        break;
      }
      case "χ²-Test": {
        selector("Observed matrix", "table", matrixNames);
        subtitle =
          "Independence · Enter whole counts in a two-way table. Exclude row and column totals. Uses Pearson’s χ² without a continuity correction.";
        caption = "Expected counts";
        filename = "independence";
        source = () => ["Observed matrix", settings.table];
        compute = () =>
          independence(
            ui.matrixDrafts[settings.table] ?? state.matrices[settings.table],
          );
        break;
      }
      case "ANOVA": {
        selector("Groups", "count", ["2", "3", "4", "5", "6"], true, head);
        const count = Number(settings.count);
        settings.groups.slice(0, count).forEach((list, i) =>
          select(first, "Group " + (i + 1), listNames, list, (v) => {
            settings.groups[i] = v;
            clear();
          }),
        );
        subtitle =
          "One-way ANOVA · Use independent groups with similar variances and approximately normal errors. Lists may have different lengths.";
        caption = "Analysis of variance";
        filename = "anova";
        const groups = () => settings.groups.slice(0, count);
        source = () => ["Groups", ...groups()];
        compute = () => {
          if (new Set(groups()).size !== count)
            throw Error("Choose a different list for each group.");
          return anova(groups().map(read));
        };
        break;
      }
      case "2-SampFTest": {
        alternative("varianceAlternative", "σ₁", "σ₂");
        selector("Input", "sampleMode", ["Lists", "Stats"], true);
        const lists = settings.sampleMode === "Lists";
        if (lists) {
          selector("Sample 1", "sample1");
          selector("Sample 2", "sample2");
        } else {
          entry("S₁", "s1");
          entry("n₁", "n1");
          entry("S₂", "s2");
          entry("n₂", "n2");
        }
        subtitle =
          "Variance ratio · F = S₁² / S₂². Use independent normal samples. The two-sided test doubles the smaller tail.";
        filename = "variance-ratio";
        source = () => [
          "Input",
          ...(lists ? [settings.sample1, settings.sample2] : ["Stats"]),
          "Alternative",
          "σ₁ " + settings.varianceAlternative + " σ₂",
        ];
        compute = () => {
          if (!lists)
            return varianceTest(
              ...[settings.s1, settings.n1, settings.s2, settings.n2].map(
                numeric,
              ),
              settings.varianceAlternative,
            );
          if (settings.sample1 === settings.sample2)
            throw Error("Choose two different samples.");
          const a = summary(rowsFor(read(settings.sample1))),
            b = summary(rowsFor(read(settings.sample2)));
          return varianceTest(
            a.sample,
            a.n,
            b.sample,
            b.n,
            settings.varianceAlternative,
          );
        };
        break;
      }
      case "LinRegTInt":
      case "LinRegTTest": {
        interval = name === "LinRegTInt";
        if (!interval) alternative("slopeAlternative", "β", "β₀");
        selector("X list", "x");
        selector("Y list", "y");
        selector("Frequency", "freq", ["None", ...listNames]);
        if (interval) entry("Confidence", "confidence");
        else entry("Null slope β₀", "slope");
        subtitle =
          "Slope of ŷ = a + bx · Assume independent normal errors with constant variance. Frequency counts repeated observations." +
          (interval ? " Use a decimal confidence level." : "");
        caption = "Residuals";
        filename = interval ? "slope-interval" : "slope-test";
        source = () => [
          "X",
          settings.x,
          "Y",
          settings.y,
          "Frequency",
          settings.freq,
          ...(interval
            ? ["Confidence", numeric(settings.confidence)]
            : ["Alternative", "β " + settings.slopeAlternative + " β₀"]),
        ];
        compute = () =>
          slopeInference(
            read(settings.x),
            read(settings.y),
            settings.freq === "None" ? undefined : read(settings.freq),
            interval
              ? { confidence: numeric(settings.confidence) }
              : {
                  alternative: settings.slopeAlternative,
                  nullSlope: numeric(settings.slope),
                },
          );
        break;
      }
    }
    const actions = bar(body);
    go(actions, "Calculate", () => {
      const { values, headers, rows, expected, warning } = compute();
      const title = interval
        ? fmt(numeric(settings.confidence) * 100) +
          "% slope CI (" +
          fmt(values.Lower) +
          ", " +
          fmt(values.Upper) +
          ")"
        : "p = " + fmt(values["p-value"]);
      const top = bar(output);
      el(top, "output", title, "cd-formula");
      button(top, "Export CSV", () =>
        csv(download, "MunchCalc-" + filename, [
          [name],
          source(),
          ...Object.entries(values),
          ...(warning ? [[warning]] : []),
          ...(headers ? [[], [caption], headers, ...rows] : []),
        ]),
      );
      if (name.startsWith("LinReg"))
        button(top, "Plot fit", () => showFit(settings, regressions[0])).title =
          "Replace the selected Stat Plot with the data and fit";
      if (warning) note(output, warning).classList.add("cd-error");
      setResult(output, values);
      if (!headers) return;
      el(output, "strong", caption);
      const table = el(div(output, "cd-grid cd-matrix"), "table");
      const head = el(el(table, "thead"), "tr");
      headers.forEach((text) => el(head, "th", text));
      const bodyRows = el(table, "tbody");
      rows.slice(0, 20).forEach((row) => {
        const tr = el(bodyRows, "tr");
        row.forEach((v) => el(tr, "td", typeof v === "number" ? fmt(v) : v));
      });
      if (rows.length > 20)
        note(
          output,
          "Showing 20 of " + rows.length + " rows. Export CSV for all rows.",
        );
      if (expected) {
        const storeFields = fields(output);
        const choices = matrixNames.filter((key) => key !== settings.table);
        if (!choices.includes(settings.store)) settings.store = choices[0];
        const storeText = () => {
          const name = settings.store,
            exists =
              state.matrices[name] ||
              ui.matrixDrafts[name]?.some((row) => row.some((v) => v.trim()));
          return (exists ? "Replace [" : "Store → [") + name + "]";
        };
        select(
          storeFields,
          "Save expected counts as",
          choices,
          settings.store,
          (value) => {
            settings.store = value;
            store.textContent = storeText();
          },
        );
        const store = button(storeFields, storeText(), () => {
          state.matrices[settings.store] = expected.map((row) => row.slice());
          ui.matrixDrafts[settings.store] = expected.map(strings);
          message("Expected counts saved in [" + settings.store + "].");
          store.textContent = storeText();
        });
      }
    });
    navigate(actions, name === "χ²-Test" ? "Matrix" : "List");
    note(body, subtitle);
  }

  function probabilities(body) {
    const testing = mode === "Tests",
      key = testing ? "test" : "dist",
      name = ui[key];
    const schema = testing ? testFields : distributionFields;
    const first = fields(body);
    select(
      first,
      testing ? "Procedure" : "Function",
      testing ? [...Object.keys(schema), ...procedures] : Object.keys(schema),
      name,
      (v) => {
        ui[key] = v;
        render();
      },
      "cd-wide",
    );
    if (testing && procedures.includes(name))
      return advancedTests(body, first, name);
    const params = schema[name],
      values = (ui.params[name] ??= params.map((p) => String(p[1])));
    const hypothesis = testing && name.endsWith("Test"),
      two = name.startsWith("2-"),
      prop = name.includes("Prop"),
      z = name.startsWith("Z");
    if (hypothesis) {
      const param = prop ? "p" : "μ";
      select(
        first,
        "Alternative",
        Object.fromEntries(
          ["≠", "<", ">"].map((v) => [
            v,
            two
              ? param + "₁ " + v + " " + param + "₂"
              : param + " " + v + " " + param + "₀",
          ]),
        ),
        ui.alternatives[name] ?? "≠",
        (v) => {
          ui.alternatives[name] = v;
          clear();
        },
      );
    }
    const inputs = fields(body);
    params.forEach(([label], i) =>
      input(inputs, label, values[i], (v) => {
        values[i] = v;
        clear();
      }),
    );
    const actions = bar(body);
    go(actions, "Calculate", () => {
      const args = values.map((v, i) => {
        if (!testing && hasBounds(name) && i < 2) {
          const s = v.trim().toLowerCase().replace("−", "-");
          if (i === 0 && /^-((inf(inity)?)|∞)$/.test(s)) return -Infinity;
          if (i === 1 && /^\+?((inf(inity)?)|∞)$/.test(s)) return Infinity;
        }
        return numeric(v);
      });
      if (testing) {
        const result = inference(name, args, ui.alternatives[name] ?? "≠");
        const headline = hypothesis
          ? "p = " + fmt(result["p-value"])
          : fmt(args.at(-1) * 100) +
            "% CI  (" +
            fmt(result.Lower) +
            ", " +
            fmt(result.Upper) +
            ")";
        el(output, "output", headline, "cd-formula");
        setResult(output, result);
      } else {
        const value = distribution(name, args);
        const summary = bar(output);
        el(summary, "output", fmt(value), "cd-number");
        button(summary, "Save → Ans", () => {
          setAnswer(value);
          message("Saved in Ans.");
        });
        probabilityPlot(output, name, args, value);
      }
    });
    if (testing && !prop) {
      select(actions, "List", listNames, ui.x, (v) => {
        ui.x = v;
        clear();
      });
      function useList(offset) {
        run(() => {
          const s = summary(rowsFor(read(ui.x)));
          if (s.sample === null && !z)
            throw Error("At least two sample values are required.");
          values[offset] = String(s.mean);
          values[offset + 2] = String(s.n);
          if (!z) values[offset + 1] = String(s.sample);
          render();
          message(
            "Loaded " + ui.x + (z ? ". Supply the known population SD." : "."),
          );
        });
      }
      if (two) {
        button(actions, "Sample 1", () => useList(0));
        button(actions, "Sample 2", () => useList(3));
      } else button(actions, "Load sample", () => useList(0));
    }
    if (testing) {
      const method = prop
        ? "Normal approximation. Use sufficiently many successes and failures."
        : two
          ? "Welch’s method for two independent samples with unequal variances."
          : z
            ? "Use the known population standard deviation σ."
            : "Use sample standard deviation Sx.";
      note(
        body,
        method +
          " " +
          (hypothesis
            ? "Choose the alternative hypothesis."
            : "Enter confidence as a decimal, e.g. 0.95."),
      );
    } else {
      note(
        body,
        name.startsWith("inv")
          ? "Find the value with this probability to its left. Use a decimal between 0 and 1."
          : /^(binom|poisson|geomet)/.test(name)
            ? (name.endsWith("cdf")
                ? "Cumulative probability through the selected count."
                : "Probability of exactly the selected count.") +
              (name.startsWith("geomet") ? " Trials start at 1." : "")
            : name.endsWith("pdf")
              ? "Probability density at x. Use cdf for an interval probability."
              : "Area between bounds. Enter -inf or inf for an open tail.",
      );
    }
  }

  function press(label) {
    const enter = ["ENTER", "Enter", "↵"].includes(label);
    if (enter && enterHandlers.has(document.activeElement)) {
      enterHandlers.get(document.activeElement)();
      return true;
    }
    const direction = {
      Up: [-1, 0],
      Down: [1, 0],
      Left: [0, -1],
      Right: [0, 1],
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
      "↑": [-1, 0],
      "↓": [1, 0],
      "←": [0, -1],
      "→": [0, 1],
    }[label];
    // Changing a matrix selector replaces the focused element. In that state
    // Enter should calculate. Only advance an actual grid cell on Enter.
    const focused = document.activeElement;
    const outside = !root.contains(focused);
    if (
      move &&
      (direction || enter) &&
      (outside ? direction || mode === "List" : focused.closest(".cd-grid"))
    ) {
      move(...(direction || [1, 0]), enter);
      return true;
    }
    if (enter && primary) {
      primary();
      return true;
    }
    return false;
  }
  root.addEventListener("keydown", (e) => {
    if (
      e.defaultPrevented ||
      e.metaKey ||
      e.ctrlKey ||
      e.altKey ||
      e.shiftKey ||
      e.target.tagName !== "INPUT"
    )
      return;
    if (
      ["ArrowLeft", "ArrowRight"].includes(e.key) &&
      e.target.selectionStart === e.target.selectionEnd &&
      e.target.value
    )
      return;
    if (press(e.key)) e.preventDefault();
  });
  render();
  return { press, dispose: () => root.remove() };
}
