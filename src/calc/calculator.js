import { el, row } from "../study/dom.js";
import { mountHome } from "./home.js";
import { mountPlot } from "./graph.js";
import { mountData } from "./data.js";
import { mountApps } from "./apps.js";
import { mountConics } from "./conics.js";
import { mountGeometry } from "./geometry.js";
import { mountScience } from "./science.js";
import { mountPeriodic } from "./periodic.js";
import { mountSheet } from "./sheet.js";
import { mountExperiments } from "./experiments.js";
import { mountSequenceView } from "./sequence-view.js";
import { mountPieces } from "./pieces.js";
import { newSession } from "./session.js";
import { mountMenu, menuModes } from "./menus.js";
import {
  setDegrees,
  graphTypes,
  graphNames,
  buildSeries,
  mountEquations,
  installPlots,
} from "./equations.js";
import {
  keypad,
  arrows,
  fkeys,
  scientific,
  secondaryRoutes,
  alphaRoutes,
} from "./keypad.js";
import {
  editable,
  editorFocus,
  editField,
  keypadText,
  moveCaret,
  textField,
} from "./editor.js";
import { valid } from "./numbers.js";

const plotModes = [
  "Graph",
  "Split",
  "Window",
  "Zoom",
  "Trace",
  "Table",
  "Calc",
  "TblSet",
  "Format",
  "Draw",
];
const dataModes = ["Stat", "Matrix", "StatPlot", "List", "Distr", "Tests"];
const appModes = ["Apps", "Prgm", "Finance", "Polynomial", "Systems", "Units"];
const appPanels = {
  Conics: mountConics,
  Transform: mountConics,
  Sheet: mountSheet,
  Periodic: mountPeriodic,
  Science: mountScience,
  Geometry: mountGeometry,
  Experiments: mountExperiments,
};
const mainModes = [
  "Y=",
  "Pieces",
  "SequenceView",
  ...plotModes,
  ...dataModes,
  ...appModes,
  ...Object.keys(appPanels),
];
const names = {
  Calculate: "Calculate",
  "Y=": "Equations",
  Calc: "Graph calculations",
  TblSet: "Table setup",
  Prgm: "Programs",
  StatPlot: "Stat plots",
  Stat: "Statistics",
  Distr: "Distributions",
  Recall: "Recall value",
  Vars: "Variables",
  ListMath: "List math",
  Test: "Logic tests",
  Help: "Key guide",
  Link: "Transfer memory",
  Solver: "Equation solver",
  Functions: "Function templates",
  Template: "Fill the template",
  YVars: "Y variables",
  Special: "Shortcuts",
  Split: "Graph and table",
  Pieces: "Piecewise",
  SequenceView: "Sequence plots",
  Transform: "Transform graphs",
  Experiments: "Probability simulation",
  Sheet: "Spreadsheet",
  Periodic: "Periodic table",
  Science: "Science tools",
};
const direction = (key) => Object.hasOwn(arrows, key);
// Keep a tab-local scratchpad across tool switches. Never serialize it into
// the downloadable offline page or share a calculation in the route.
let memory, handheld;
export function mountCalculator(host, download) {
  let s = (memory ??= newSession());
  const root = el(host, "section", "", "calc");
  // Graph exports belong to the calculator, not the temporary screen that
  // started them. Switching screens is safe while the encoder is running.
  const exportURLs = new Set();
  function cancelExports() {
    for (const url of exportURLs) URL.revokeObjectURL(url);
    exportURLs.clear();
  }
  const body = el(root, "div", "", "calc-body");
  const screen = el(body, "section", "", "calc-screen");
  const tabs = row(screen, "calc-bar");
  let page = "Calculate",
    mode = page,
    panel = {},
    overlay,
    active,
    selectedByPad,
    resume,
    shift = "",
    overwrite = false,
    disposed = false;
  const requestedLayout = new URLSearchParams(location.search).get("layout");
  // Give the handheld display room for an equation and sample result.
  // A short laptop fits a larger, easier-to-read graph in wide mode.
  handheld ??=
    requestedLayout === "handheld" ||
    (requestedLayout !== "wide" && window.innerHeight >= 960);
  let expanded = false;
  const ctxState = () => ({
    state: s,
    page,
    button,
    open,
    back,
    exportURLs,
    download(name, blob) {
      if (!disposed && host.closest("dialog")?.open !== false)
        download(name, blob);
    },
    focus: editorFocus,
    mode,
    calculate(expression) {
      if (expression.length > 256)
        throw Error("Use an expression of up to 256 characters.");
      if (overlay) back();
      if (page !== "Calculate") open("Calculate");
      panel.calculate(expression);
    },
    insert,
    setCurve,
    plotFunctions(expressions, bounds) {
      installPlots(s, "Func", expressions, null, bounds);
      open("Graph");
    },
    plotParametric(pairs, range, bounds) {
      installPlots(s, "Param", pairs, range, bounds);
      open("Graph");
    },
    setList(index, values) {
      if (
        !Number.isInteger(index) ||
        index < 0 ||
        index >= s.lists.length ||
        !Array.isArray(values) ||
        values.length > 999 ||
        !values.every(Number.isFinite)
      )
        throw Error("Choose L1–L6 and up to 999 finite numbers.");
      if (s.dataUI) {
        s.dataUI.undo = { j: index, before: s.dataUI.drafts[index] };
        s.dataUI.drafts[index] = values.map(String);
        s.dataUI.col = index;
        s.dataUI.row = 0;
      }
      s.lists[index] = values.slice();
    },
    setAnswer,
    replace,
    message,
    convert,
    update,
    degrees: s.degrees,
    ans: s.ans,
    variables: s.variables,
  });
  function guard(fn) {
    return (...args) => {
      try {
        const result = fn(...args);
        if (result?.catch) result.catch((e) => message(e.message, true));
        return result;
      } catch (e) {
        message(e.message, true);
      }
    };
  }
  function button(parent, label, fn, cls = "") {
    const btn = el(parent, "button", label, cls);
    btn.type = "button";
    btn.onclick = guard(fn);
    return btn;
  }
  const home = button(tabs, "Calculate", () => open("Calculate"));
  const eq = button(tabs, "Equations", () => open("Y="));
  const graph = button(tabs, "Plot", () => open("Graph"));
  const table = button(tabs, "Table", () => open("Table"));
  const angle = button(
    tabs,
    "RAD",
    () => {
      setDegrees(s, !s.degrees);
      if (
        plotModes.includes(page) ||
        page === "Y=" ||
        appModes.includes(page) ||
        page === "Conics" ||
        page === "Transform" ||
        mode === "Mode"
      )
        open(mode);
      else {
        panel.refresh?.();
        update();
        if (mode === "Calculate") editorFocus(panel.entry);
      }
      message("Angles in " + (s.degrees ? "degrees." : "radians."));
    },
    "calc-angle",
  );
  angle.title = "Switch between radians and degrees";
  const help = button(
    tabs,
    "?",
    () => (mode === "Help" ? back() : open("Help")),
    "calc-help",
  );
  help.setAttribute("aria-label", "Key guide");
  const info = row(screen, "calc-lcd");
  const backKey = button(info, "‹ Back", back);
  const name = el(info, "strong");
  const status = el(info, "span", "", "calc-shift");
  const settings = button(info, "", () => open("Mode"), "calc-modes");
  settings.title = "Change calculator mode";
  const displayArea = el(screen, "div", "", "calc-display");
  const face = el(displayArea, "section", "", "calc-face");
  const layer = el(displayArea, "section", "", "calc-face calc-menu");
  face.tabIndex = layer.tabIndex = -1;
  const notice = el(screen, "div", "", "calc-message");
  notice.setAttribute("role", "status");
  const foot = row(screen, "calc-bottom");
  const tip = el(foot, "span");
  const expand = button(
    foot,
    "Expand display",
    () => {
      expanded = !expanded;
      showLayout();
    },
    "calc-expand",
  );
  const layout = button(foot, "Handheld", () => {
    expanded = false;
    handheld = !handheld;
    showLayout();
  });
  function showLayout() {
    root.classList.toggle("calc-handheld", handheld);
    root.classList.toggle("calc-expanded", expanded);
    expand.textContent = expanded ? "Show keypad" : "Expand display";
    expand.setAttribute("aria-pressed", String(expanded));
    layout.textContent = handheld ? "Wide layout" : "Handheld";
    layout.setAttribute("aria-pressed", String(handheld));
    const dialog = host.closest("dialog");
    if (dialog) dialog.scrollTop = 0;
  }
  layout.classList.add("calc-layout");
  for (const item of [layout, expand])
    item.onmousedown = (e) => e.preventDefault();
  showLayout();
  layout.title = "Switch between wide and vertically stacked layouts";
  const pad = keypad(body, button, dispatch);
  const currentFace = () => (overlay ? layer : face);
  root.addEventListener("focusin", (e) => {
    selectedByPad = null;
    if (editable(e.target)) active = e.target;
  });
  function message(text = "", error = false) {
    notice.textContent = text;
    notice.classList.toggle("calc-error", error);
  }
  function setAnswer(value) {
    if (!valid(value)) throw Error("Choose a finite result.");
    s.ans = value;
    s.input = "Ans";
    s.result = { value, degrees: s.degrees };
    if (page === "Calculate" && panel.entry) {
      panel.entry.value = "Ans";
      panel.accept(value);
    }
    update();
  }
  function setCurve(expression, index = 0, relation = "=") {
    if (
      typeof expression !== "string" ||
      expression.length > 256 ||
      !s.graphs.Func.entries[index]
    )
      throw Error("Use a formula with up to 256 characters.");
    s.type = "Func";
    s.editingCurve = index;
    s.graphs.Func.entries[index] = {
      ...s.graphs.Func.entries[index],
      a: expression,
      b: "",
      on: true,
      relation,
    };
    s.graphs.Func.example = false;
  }
  function update() {
    const off = page === "Off";
    root.dataset.mode = mode;
    angle.textContent = s.degrees ? "DEG" : "RAD";
    angle.setAttribute("aria-pressed", String(s.degrees));
    for (const [item, route] of [
      [home, "Calculate"],
      [eq, "Y="],
      [graph, "Graph"],
      [table, "Table"],
      [help, "Help"],
    ])
      item.setAttribute("aria-pressed", String(mode === route));
    name.textContent = mode === "Calculate" ? "Home" : names[mode] || mode;
    backKey.hidden = mode === "Calculate" || off;
    settings.textContent = [
      graphNames[s.type],
      s.places === -1 ? s.style : "Fix " + s.places,
      s.complex,
    ].join(" · ");
    settings.hidden = off;
    status.textContent = [
      shift === "Locked" ? "Alpha lock" : shift,
      overwrite ? "OVR" : "",
    ]
      .filter(Boolean)
      .join(" · ");
    tip.textContent = off
      ? "Press ON to resume."
      : shift === "2nd"
        ? "Blue functions are active. Press 2nd to cancel."
        : shift === "Locked"
          ? "Alpha lock is on. Press Alpha to release."
          : shift === "Alpha"
            ? "Select a green letter."
            : "2nd for blue labels · Alpha for green";
    pad.update(shift, mode);
  }
  function replace(next) {
    cancelExports();
    s = memory = next;
    active = resume = null;
    overwrite = false;
    open("Calculate");
  }
  function back() {
    if (!overlay) {
      open(
        page === "Pieces" || page === "SequenceView"
          ? "Y="
          : Object.hasOwn(appPanels, page)
            ? "Apps"
            : "Calculate",
      );
      return;
    }
    const hadSettings =
      mode === "Mode" &&
      overlay.settings !== [s.type, s.degrees, s.complex].join();
    overlay.dispose?.();
    overlay = null;
    layer.replaceChildren();
    layer.hidden = true;
    face.hidden = false;
    mode = page;
    shift = "";
    message();
    if (hadSettings && page === "SequenceView") {
      // A sequence plot cannot follow a switch to another graph family.
      // Rebuild it after an angle change or show the requested equations.
      open(s.type === "Seq" ? "SequenceView" : "Y=");
      return;
    }
    if (
      hadSettings &&
      (page === "Y=" ||
        plotModes.includes(page) ||
        appModes.includes(page) ||
        page === "Conics" ||
        page === "Transform")
    ) {
      open(page);
      return;
    }
    active = resume?.box;
    if (
      active &&
      face.contains(active) &&
      editable(active) &&
      !active.closest("[hidden],[inert],details:not([open])")
    ) {
      editorFocus(active);
      if (active.value === resume.value)
        active.setSelectionRange(resume.a, resume.b);
      else active.setSelectionRange(active.value.length, active.value.length);
    } else editorFocus(face);
    resume = null;
    panel.refresh?.();
    update();
  }
  function open(next) {
    if (disposed) return;
    message();
    shift = "";
    if (menuModes.includes(next)) {
      if (!overlay)
        resume =
          active && editable(active)
            ? {
                box: active,
                a: active.selectionStart,
                b: active.selectionEnd,
                value: active.value,
              }
            : null;
      overlay?.dispose?.();
      mode = next;
      overlay = {};
      active = null;
      layer.replaceChildren();
      face.hidden = true;
      layer.hidden = false;
      layer.scrollTop = 0;
      editorFocus(layer);
      overlay = mountMenu(layer, ctxState()) || {};
      overlay.settings = [s.type, s.degrees, s.complex].join();
      update();
      return;
    }
    overlay?.dispose?.();
    overlay = null;
    panel.dispose?.();
    panel = {};
    resume = active = null;
    layer.replaceChildren();
    layer.hidden = true;
    face.hidden = false;
    face.replaceChildren();
    face.scrollTop = face.scrollLeft = 0;
    page = mode = next;
    editorFocus(face);
    const ctx = ctxState();
    try {
      if (mode === "Calculate") panel = mountHome(face, ctx);
      else if (mode === "Y=") panel = mountEquations(face, ctx);
      else if (mode === "Pieces") panel = mountPieces(face, ctx);
      else if (mode === "SequenceView") {
        s.type = "Seq";
        panel = mountSequenceView(face, ctx);
      } else if (Object.hasOwn(appPanels, mode))
        panel = appPanels[mode](face, ctx);
      else if (plotModes.includes(mode)) {
        const view = s.graphs[s.type].view,
          series = buildSeries(s);
        if (
          !series.length &&
          !view.points?.length &&
          !["Window", "Format", "Draw", "Zoom"].includes(mode)
        )
          throw Error("Enter a function in Y= and enable its colored label.");
        panel = mountPlot(el(face, "div", "", "calc-chart"), {
          ...ctx,
          view,
          series,
        });
      } else if (dataModes.includes(mode)) panel = mountData(face, ctx);
      else if (appModes.includes(mode)) panel = mountApps(face, ctx);
      else if (mode === "Off") {
        const off = el(face, "div", "", "calc-power");
        el(off, "b", "Calculator paused");
        button(off, "Turn on", () => open("Calculate"), "calc-action");
      }
    } catch (e) {
      face.replaceChildren();
      el(face, "p", e.message);
      button(face, "Edit equations", () => open("Y="), "calc-action");
      message("Check the graph inputs.", true);
    }
    update();
  }
  function convert(style) {
    if (overlay) back();
    if (page !== "Calculate") open("Calculate");
    panel.convert(style);
  }
  function target() {
    const area = currentFace();
    if (
      area.contains(active) &&
      editable(active) &&
      !active.closest("[hidden],[inert],details:not([open])")
    )
      return active;
    return [...area.querySelectorAll(textField)].find(
      (b) => !b.closest("[hidden],[inert],details:not([open])"),
    );
  }
  function insert(text) {
    if (overlay) back();
    if (!target() || (plotModes.includes(page) && !active)) open("Calculate");
    type(text);
  }
  function type(text, original = text, token = true) {
    let box = target();
    if (!box) {
      if (overlay) {
        message("Select an option, or press Clear to go back.");
        return;
      }
      open("Calculate");
      box = panel.entry;
    }
    if (!overlay && box === panel.entry) panel.prepare(original);
    if (active !== box) editorFocus(box, true);
    if (
      token &&
      !overwrite &&
      ["Calculate", "Y=", "Pieces", "Solver", "Template"].includes(mode)
    )
      text = keypadText(box, text);
    editField(box, text, overwrite);
  }
  function navigate(key) {
    const area = currentFace(),
      dir = key === "Up" || key === "Left" ? -1 : 1;
    const items = [
      ...area.querySelectorAll(
        "button:not(:disabled),select:not(:disabled)," + textField,
      ),
    ].filter(
      (box) =>
        !box.closest("[hidden],[inert],details:not([open])") && !box.hidden,
    );
    const focus = document.activeElement,
      at = items.indexOf(focus);
    if (!items.length) {
      message("No other fields here.");
      return;
    }
    let next = at + dir;
    const fields = items.filter(editable);
    if (fields.includes(focus) && fields.length > 1) {
      const destination =
        fields[(fields.indexOf(focus) + dir + fields.length) % fields.length];
      editorFocus(destination, true);
      return;
    }
    if (at < 0) next = dir === 1 ? 0 : items.length - 1;
    const item = items[(next + items.length) % items.length];
    editorFocus(item, true);
    selectedByPad = item;
  }
  function dispatch(primary) {
    message();
    if (page === "Off") {
      if (primary === "ON" || primary === "Enter") open("Calculate");
      else message("Press ON to resume.");
      return;
    }
    if (primary === "2nd") {
      shift = shift === "2nd" ? "" : "2nd";
      update();
      return;
    }
    if (primary === "Alpha") {
      shift =
        shift === "2nd"
          ? "Locked"
          : shift === "Alpha" || shift === "Locked"
            ? ""
            : "Alpha";
      update();
      return;
    }
    const meta = pad.keys.get(primary);
    const modifier = shift;
    const second = modifier === "2nd" && meta?.second;
    const alpha =
      (modifier === "Alpha" ||
        (modifier === "Locked" && primary !== "Enter")) &&
      meta?.alpha;
    if (modifier && modifier !== "Locked") {
      shift = "";
      update();
    }
    if (second && Object.hasOwn(secondaryRoutes, second)) {
      open(secondaryRoutes[second]);
      return;
    }
    if (alpha && Object.hasOwn(alphaRoutes, alpha)) {
      open(alphaRoutes[alpha]);
      return;
    }
    if (overlay?.variable) {
      const name =
        alpha ||
        (second === "Ans"
          ? second
          : primary === "X,T,θ,n"
            ? graphTypes[s.type]
            : "");
      if (/^(?:[A-Zθ]|Ans)$/i.test(name)) {
        overlay.variable(name);
        return;
      }
    }
    if (alpha) {
      if (!overlay && page === "Apps" && panel.press?.(alpha)) return;
      const letter = scientific[alpha] ?? alpha;
      type(letter, letter, modifier !== "Locked");
      return;
    }
    const key = second || primary;
    if (mainModes.includes(key) || menuModes.includes(key)) {
      open(key);
      return;
    }
    if (key === "ON") {
      open("Calculate");
      return;
    }
    if (key === "Ins") {
      overwrite = !overwrite;
      update();
      message(
        overwrite ? "Overwrite replaces the next character." : "Insert mode.",
      );
      return;
    }
    if (key === "Entry") {
      if (overlay || mode !== "Calculate") open("Calculate");
      panel.press("Entry");
      return;
    }
    const api = overlay || panel;
    const box = target(),
      inText = box && box === document.activeElement;
    if (key === "Enter" && inText && box.matches("textarea")) {
      type("\n");
      return;
    }
    if (direction(key)) {
      if (
        (key === "Left" || key === "Right") &&
        inText &&
        !box.closest(".cd-grid") &&
        !(
          box.closest(".calc-sheet") &&
          ((key === "Left" && box.selectionStart === 0) ||
            (key === "Right" && box.selectionEnd === box.value.length))
        ) &&
        !box.closest(".sq-panel") &&
        !box.dataset.plotNumber
      ) {
        moveCaret(box, key);
        return;
      }
      const previous = document.activeElement;
      if (api.press?.(key)) {
        if (previous === document.activeElement && previous?.matches("button"))
          editorFocus(currentFace());
        return;
      }
      if ((key === "Left" || key === "Right") && inText) moveCaret(box, key);
      else navigate(key);
      return;
    }
    if (key === "Clear") {
      if (api.press?.(key)) return;
      if (
        inText ||
        (!overlay && (page === "Calculate" || page === "Y=") && box)
      )
        type("Clear");
      else back();
      return;
    }
    if (key === "DEL" && !box) {
      back();
      return;
    }
    if (
      key === "Enter" &&
      selectedByPad === document.activeElement &&
      currentFace().contains(document.activeElement) &&
      document.activeElement?.matches("button")
    ) {
      document.activeElement.click();
      return;
    }
    if ((key === "Enter" || /^\d$/.test(key)) && api.press?.(key)) return;
    if (key === "Enter") {
      if (overlay) back();
      else if (box?.matches("textarea")) type("\n");
      else navigate("Down");
      return;
    }
    if (key === "X,T,θ,n") {
      type(
        mode === "Y=" || mode === "Calculate"
          ? graphTypes[s.type]
          : mode === "Solver"
            ? s.solver?.name || "x"
            : "x",
      );
      return;
    }
    if (["u", "v", "w"].includes(key) && mode === "Y=" && s.type === "Seq") {
      type(key + "(n−1)");
      return;
    }
    if (key === "i" && s.complex === "Real") {
      s.complex = "a+bi";
      update();
    }
    if (overlay && !box) {
      if (mode === "Vars" || mode === "Recall") {
        back();
      } else {
        message("Choose a menu item, or press Clear to return.");
        return;
      }
    }
    type(
      scientific[key] ?? key,
      key === "(−)" ? key : (scientific[key] ?? key),
      key !== "EE",
    );
  }
  const hardware = guard((e) => {
    if (
      disposed ||
      e.defaultPrevented ||
      e.isComposing ||
      e.altKey ||
      e.metaKey ||
      e.ctrlKey
    )
      return;
    if (
      !root.contains(e.target) &&
      e.target !== document.body &&
      e.target !== host.closest("dialog")
    )
      return;
    let key = e.key;
    if (key === "Escape") {
      if (shift || mode !== "Calculate") {
        e.preventDefault();
        e.stopPropagation();
        if (shift) {
          shift = "";
          update();
        } else back();
      }
      return;
    }
    if (/^F[1-7]$/.test(key)) {
      e.preventDefault();
      dispatch(fkeys[+key.slice(1) - 1]);
      return;
    }
    if (e.target?.matches?.("select, input[type=file], input[type=checkbox]"))
      return;
    if (e.target?.matches?.("button") && (key === "Enter" || key === " "))
      return;
    const typing = editable(e.target);
    if (typing && e.target.tagName === "TEXTAREA") return;
    if (
      key === "Enter" ||
      (key === "=" && page === "Calculate" && !overlay && !e.shiftKey)
    ) {
      e.preventDefault();
      dispatch("Enter");
      return;
    }
    if (key.startsWith("Arrow") && !e.shiftKey) {
      if (typing && ["ArrowLeft", "ArrowRight"].includes(key)) return;
      e.preventDefault();
      dispatch(key.slice(5));
      return;
    }
    if (key === "Delete" || key === "Backspace") {
      if (!typing) {
        e.preventDefault();
        dispatch(key === "Delete" ? "DEL" : key);
      }
      return;
    }
    if (key.length !== 1) return;
    if (overlay?.variable && /^[a-zθ]$/i.test(key)) {
      e.preventDefault();
      overlay.variable(key);
      return;
    }
    if (
      !typing &&
      mode === "Apps" &&
      /^[ab]$/i.test(key) &&
      panel.press?.(key.toUpperCase())
    ) {
      e.preventDefault();
      return;
    }
    const op = { "*": "×", "/": "÷", "-": "−" }[key] || key;
    if (shift && pad.keys.has(op)) {
      e.preventDefault();
      dispatch(op);
      return;
    }
    if (typing) {
      if (!overlay && e.target === panel.entry) panel.prepare(key);
      return;
    }
    if ((overlay && /^[1-9]$/.test(key)) || /^[\d.,+\-*/^()]$/.test(key)) {
      e.preventDefault();
      dispatch(op);
    } else if (/^[a-z!%=<>πτθ]$/i.test(key) && !overlay) {
      e.preventDefault();
      type(key, key, false);
    }
  });
  document.addEventListener("keydown", hardware);
  open("Calculate");
  queueMicrotask(() => {
    if (!disposed && mode === "Calculate" && panel.entry)
      editorFocus(panel.entry);
  });
  return () => {
    disposed = true;
    cancelExports();
    document.removeEventListener("keydown", hardware);
    overlay?.dispose?.();
    panel.dispose?.();
    root.remove();
  };
}
