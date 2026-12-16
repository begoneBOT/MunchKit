import { paint, release } from "../reader/raster.js";
import {
  bounds,
  inside,
  detectLines,
  drawEdits,
  EditHistory,
  flatten,
} from "./engine.js";

export function registerPDFEditor(kit) {
  kit.tool(
    "PDF editor",
    "PDF",
    "file-pen-line",
    "Replace a visible line or type on a scanned page.",
    () => mount(kit),
    "edit pdf replace text change word line type scan scanned page write fill blank pdf editor flatten",
  );
}
const decimal = (n) => Math.round(n * 10) / 10;
function mount({
  active,
  files,
  selected,
  field,
  button,
  download,
  node,
  onClose,
  openPDF,
  status,
  number,
}) {
  const here = active();
  const picker = files("application/pdf,.pdf");
  const setup = node("div", "", "pe-setup");
  const passwordBox = node("details", "", "", setup);
  node("summary", "Password if needed", "", passwordBox);
  const password = field("PDF password", "password", "", passwordBox);
  node(
    "p",
    "Open a trusted PDF up to 16 MiB and 40 pages. Changing the file clears your edits.",
    "",
    setup,
  );
  node(
    "small",
    "This edits a visual copy. The new PDF loses selectable text, forms, links, passwords and digital signatures. It cannot securely redact information. Choosing a new file clears edits.",
    "file-hint",
  );
  const progress = node("div", "", "pe-progress");
  const message = node("output", "", "", progress);
  progress.hidden = true;
  const panel = node("div", "", "pe-editor");
  panel.hidden = true;
  const row = (parent) => node("div", "", "line", parent);
  const nav = row(panel);
  const action = (title, fn, parent) => button(title, fn, parent, "secondary");
  const left = node("div", "", "pe-column", panel);
  const right = node("div", "", "pe-column pe-tools", panel);
  const choices = row(left);
  const mode = field(
    "Action",
    ["Replace line", "Type on blank", "Scroll"],
    undefined,
    choices,
  );
  const zoom = field(
    "Zoom",
    ["Fit width", "125%", "150%", "200%", "300%"],
    undefined,
    choices,
  );
  const instruction = node("small", "", "file-hint", left);
  const pane = node("div", "", "pe-pane", left);
  pane.tabIndex = 0;
  pane.setAttribute("aria-label", "Scrollable PDF page");
  const sheet = node("div", "", "pe-sheet", pane);
  const canvas = node("canvas", "", "", sheet);
  canvas.tabIndex = 0;
  canvas.setAttribute("role", "group");
  canvas.setAttribute(
    "aria-label",
    "Page editor. Arrow keys move selected text. Shift moves ten points.",
  );
  const outline = node("div", "", "pe-outline", sheet);
  outline.hidden = true;
  const report = node("p", "", "", left);
  const lineSelect = field(
    "Edits on this page",
    ["New line"],
    undefined,
    right,
  );
  const actions = row(right);
  const fields = node("div", "", "pe-column", right);
  const text = field("Line text", "text", "", fields);
  text.maxLength = 300;
  text.spellcheck = false;
  text.placeholder = "Enter one line";
  const typeRow = row(fields);
  const font = field("Font", ["Sans", "Serif", "Mono"], undefined, typeRow);
  const bold = field("Weight", ["Regular", "Bold"], undefined, typeRow);
  function numeric(name, start, min, max, parent) {
    const input = field(name, "number", start, parent);
    input.min = min;
    input.max = max;
    input.step = 0.1;
    return input;
  }
  const layout = row(fields);
  const size = numeric("Size (pt)", 14, 1, 240, layout);
  const align = field("Align", ["Left", "Center", "Right"], undefined, layout);
  const colors = row(fields);
  const color = field("Text color", "color", "#161616", colors);
  const fill = field("Background", ["Solid", "None"], undefined, colors);
  const bg = field("Fill color", "color", "#ffffff", colors);
  const details = node("details", "", "", fields);
  node("summary", "Position and box size", "", details);
  const coords = node("div", "", "pe-coords", details);
  const positions = ["Left", "Top", "Width", "Height"].map((s, i) =>
    numeric(s + " (pt)", 0, i < 2 ? 0 : 1, 14400, coords),
  );
  const hint = node("small", "", "file-hint", right);
  const saveRow = row(panel);
  const values = { text, font, bold, size, align, color, fill, bg };
  let doc,
    raster,
    history = new EditHistory(),
    n = 0,
    boxes = [],
    id = 0,
    seq = 0,
    drag,
    busy = false,
    closed = false,
    canceled = false;
  let invalid = null;
  const current = () => history.items.find((i) => i.id === id && i.page === n);
  const activePage = () => history.items.filter((i) => i.page === n);
  const job = {
    check() {
      if (!here() || closed || canceled) throw Error("Canceled.");
    },
    progress(s) {
      this.check();
      message.textContent = s;
      status(s);
    },
  };
  button(
    "Cancel",
    () => {
      canceled = true;
      job.task?.cancel();
      status("Canceling…");
    },
    progress,
    "secondary",
  );
  async function work(fn) {
    if (busy) return;
    busy = panel.inert = setup.inert = picker.disabled = true;
    canceled = false;
    progress.hidden = false;
    message.textContent = "Working…";
    try {
      await fn();
    } catch (e) {
      if (!closed && here())
        status(
          canceled ? "Canceled." : e.message || "Could not process this PDF.",
          !canceled,
        );
    } finally {
      busy = panel.inert = setup.inert = picker.disabled = false;
      progress.hidden = true;
    }
  }
  function clear() {
    job.task?.cancel();
    if (raster) release(raster.canvas);
    canvas.width = canvas.height = 0;
    raster = null;
    if (doc) void doc.destroy().catch(() => {});
    doc = null;
    n = id = 0;
    drag = invalid = null;
    boxes = [];
    history = new EditHistory();
    setup.hidden = false;
    panel.hidden = true;
    text.value = password.value = "";
    lineSelect.length = 1;
    outline.hidden = true;
    if (here() && !closed) status();
  }
  onClose(() => {
    closed = true;
    clear();
  });
  picker.onchange = () => {
    if (!busy) clear();
  };
  button(
    "Open PDF",
    () =>
      work(async () => {
        const [file] = selected(picker);
        job.progress("Opening PDF…");
        const loaded = await openPDF(file, password.value || undefined);
        if (
          !here() ||
          closed ||
          canceled ||
          !loaded.numPages ||
          loaded.numPages > 40
        ) {
          await loaded.destroy();
          job.check();
          throw Error("Choose a PDF with 1 to 40 pages.");
        }
        doc = loaded;
        try {
          await show(1);
        } catch (e) {
          clear();
          throw e;
        }
        password.value = "";
        setup.hidden = true;
      }),
    setup,
  );

  function checkInputs() {
    if (invalid) throw Error("Correct the highlighted number first.");
  }
  const go = (page) =>
    work(async () => {
      checkInputs();
      await show(page);
    });
  action("Previous", () => go(n - 1), nav);
  const jump = numeric("Page", 1, 1, 40, nav);
  jump.step = 1;
  const goButton = action(
    "Go",
    () => go(number(jump, 1, doc.numPages, true)),
    nav,
  );
  jump.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      goButton.click();
    }
  };
  action("Next", () => go(n + 1), nav);
  const badge = node("output", "", "", nav);
  function instructions() {
    sheet.classList.toggle("pe-scroll", mode.value === "Scroll");
    instruction.textContent =
      mode.value === "Scroll"
        ? "Scroll to the part you want, then switch actions to edit."
        : mode.value === "Type on blank"
          ? "Click to start writing or drag a box. The original page shows through."
          : boxes.length
            ? "Click a line to reuse its text, or drag a box over a line to replace it."
            : "Drag a box over a line, then type its replacement.";
  }
  mode.oninput = () => {
    drag = null;
    instructions();
    showOutline(current());
  };
  zoom.oninput = () => {
    sheet.style.width = zoom.selectedIndex ? zoom.value : "100%";
  };
  async function show(page) {
    if (page < 1 || page > doc.numPages)
      throw Error("Choose page 1 to " + doc.numPages + ".");
    job.progress("Rendering page " + page + "…");
    const next = await paint(doc, page, 144, job, true);
    let found;
    try {
      found = await detectLines(doc, page, next.base);
      job.check();
    } catch (e) {
      release(next.canvas);
      throw e;
    }
    if (raster) release(raster.canvas);
    raster = next;
    boxes = found;
    n = page;
    canvas.width = next.canvas.width;
    canvas.height = next.canvas.height;
    jump.value = n;
    jump.max = doc.numPages;
    panel.hidden = false;
    pane.scrollTop = pane.scrollLeft = 0;
    instructions();
    select(0);
    status();
  }
  function showOutline(rect, hover = false) {
    outline.hidden = !rect;
    if (!rect) return;
    const { width, height } = raster.base;
    outline.classList.toggle("pe-hover", hover);
    Object.assign(outline.style, {
      left: (rect.x * 100) / width + "%",
      top: (rect.y * 100) / height + "%",
      width: (rect.w * 100) / width + "%",
      height: (rect.h * 100) / height + "%",
    });
  }
  function preview(moving) {
    if (!raster) return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw Error("This browser cannot draw the page.");
    ctx.drawImage(raster.canvas, 0, 0);
    const list = moving
      ? history.items.map((i) => (i.id === id ? moving : i))
      : history.items;
    const sizes = drawEdits(ctx, raster.base, n, list);
    const m = moving || current();
    showOutline(m);
    const fitted = sizes.get(id);
    const count = activePage().length;
    badge.textContent =
      n +
      " / " +
      doc.numPages +
      " · " +
      history.items.length +
      (history.items.length === 1 ? " edit" : " edits");
    report.textContent =
      count +
      (count === 1 ? " edit here · " : " edits here · ") +
      raster.dpi +
      " dpi · " +
      (boxes.length
        ? boxes.length +
          (boxes.length === 1
            ? " selectable text run"
            : " selectable text runs")
        : "Draw boxes manually on this page.");
    hint.textContent = m
      ? fitted && fitted < m.size - 0.05
        ? "Text fits at " +
          decimal(fitted) +
          " pt. Enlarge the box for bigger type."
        : "Drag the selected line to move it. Arrow keys on the page move one point. Hold Shift for ten."
      : "Select a line to edit it, or use Add line for a box in the center.";
  }
  function updateList() {
    lineSelect.length = 1;
    for (const [i, m] of activePage().entries()) {
      lineSelect.add(
        new Option(
          i + 1 + " · " + (m.text || "Empty line").slice(0, 40),
          String(m.id),
        ),
      );
    }
    lineSelect.value = id ? String(id) : "New line";
  }
  function position(m) {
    const { width, height } = raster.base;
    [m.x, m.y, m.w, m.h].forEach((v, i) => {
      positions[i].max = decimal(i % 2 ? height : width);
      positions[i].value = decimal(v);
    });
  }
  function select(next, focus = false) {
    id = next;
    drag = null;
    history.group = null;
    invalid?.removeAttribute("aria-invalid");
    invalid = null;
    const m = current();
    fields.hidden = !m;
    if (m) {
      for (const [key, input] of Object.entries(values)) input.value = m[key];
      position(m);
      bg.parentElement.hidden = m.fill === "None";
    }
    updateList();
    preview();
    status();
    if (m && focus) {
      text.focus({ preventScroll: true });
      if (window.matchMedia("(max-width: 839px)").matches)
        text.scrollIntoView({ block: "nearest" });
      text.select();
    }
  }
  lineSelect.onchange = () => select(Number(lineSelect.value) || 0);
  function append(box, run) {
    const mark = {
      page: n,
      id: ++seq,
      text: "",
      font: "Sans",
      bold: "Regular",
      size: 14,
      align: "Left",
      color: "#161616",
      fill: mode.value === "Type on blank" ? "None" : "Solid",
      bg: "#ffffff",
      ...run,
      ...bounds(box, raster.base),
    };
    history.record([...history.items, mark], n, mark.id);
    select(mark.id, true);
  }
  function replace(m, key) {
    history.record(
      history.items.map((i) => (i.id === m.id ? m : i)),
      n,
      m.id,
      key,
    );
  }
  function update(e) {
    if (!current()) return;
    try {
      invalid?.removeAttribute("aria-invalid");
      invalid = size;
      const coords = [];
      const num = number(size, 1, 240);
      for (const el of positions) {
        invalid = el;
        coords.push(number(el, +el.min, +el.max));
      }
      const [x, y, w, h] = coords;
      const rect = bounds({ x, y, w, h }, raster.base);
      const m = { ...current(), ...rect, size: num };
      for (const [key, el] of Object.entries(values))
        if (key !== "size") m[key] = el.value;
      invalid = null;
      status();
      bg.parentElement.hidden = m.fill === "None";
      replace(m, e.target);
      updateList();
      preview();
      if (x !== rect.x || y !== rect.y) position(m);
    } catch (e) {
      invalid?.setAttribute("aria-invalid", "true");
      status(e.message, true);
    }
  }
  for (const el of [...Object.values(values), ...positions]) {
    el.oninput = update;
    el.onchange = () => {
      history.group = null;
    };
  }
  action(
    "Add line",
    () => {
      const { width, height } = raster.base;
      const w = Math.min(width * 0.6, 225),
        h = Math.min(21, height);
      append({ x: (width - w) / 2, y: (height - h) / 2, w, h });
    },
    actions,
  );
  action(
    "Delete",
    () => {
      if (!current()) throw Error("Select a line first.");
      history.record(
        history.items.filter((i) => i.id !== id),
        n,
        id,
      );
      select(0);
    },
    actions,
  );
  async function back(redo) {
    const prev = (redo ? history.future : history.past).at(-1);
    if (!prev) throw Error(redo ? "Nothing to redo." : "Nothing to undo.");
    if (prev.page !== n) await show(prev.page);
    history.step(redo);
    select(currentOnPage(prev.id) ? prev.id : 0);
  }
  function currentOnPage(key) {
    return history.items.some((i) => i.page === n && i.id === key);
  }
  for (const [label, redo] of [
    ["Undo", false],
    ["Redo", true],
  ])
    action(label, () => work(() => back(redo)), actions);
  function point(e) {
    const box = canvas.getBoundingClientRect();
    return {
      x:
        Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) *
        raster.base.width,
      y:
        Math.max(0, Math.min(1, (e.clientY - box.top) / box.height)) *
        raster.base.height,
    };
  }
  const hit = (p) =>
    activePage()
      .reverse()
      .find((m) => inside(m, p));
  const lineAt = (p) =>
    mode.value === "Replace line" && boxes.find((m) => inside(m, p));
  function draft(p) {
    const a = drag.start;
    return {
      x: Math.min(a.x, p.x),
      y: Math.min(a.y, p.y),
      w: Math.abs(a.x - p.x),
      h: Math.abs(a.y - p.y),
    };
  }
  function shifted(p) {
    const { from, start } = drag;
    return {
      ...from,
      ...bounds(
        { ...from, x: from.x + p.x - start.x, y: from.y + p.y - start.y },
        raster.base,
      ),
    };
  }
  canvas.onpointerdown = (e) => {
    if (busy || !e.isPrimary || e.button !== 0 || mode.value === "Scroll")
      return;
    const start = point(e),
      from = hit(start);
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(e.pointerId);
    if (from) select(from.id);
    drag = { start, from };
  };
  canvas.onpointermove = (e) => {
    if (busy || !e.isPrimary || mode.value === "Scroll") return;
    const p = point(e);
    if (!drag) {
      const over = hit(p),
        run = !over && lineAt(p);
      canvas.style.cursor = over ? "move" : run ? "text" : "crosshair";
      showOutline(over || run || current(), !!run);
    } else if (drag.from) preview(shifted(p));
    else showOutline(draft(p));
  };
  canvas.onpointerleave = () => {
    if (!drag && raster) showOutline(current());
  };
  canvas.onpointercancel = () => {
    drag = null;
    preview();
  };
  canvas.onpointerup = (e) => {
    if (!drag || !e.isPrimary) return;
    try {
      const p = point(e),
        box = draft(p);
      if (drag.from) {
        const m = shifted(p);
        if (box.w + box.h > 0.75) replace(m);
        select(m.id, box.w + box.h <= 0.75);
      } else if (box.w >= 3 && box.h >= 3) {
        append(box);
      } else if (box.w + box.h < 4) {
        const run = lineAt(p);
        if (run) append(run, run);
        else {
          const w = Math.min(200, Math.max(60, raster.base.width - p.x));
          append({ x: p.x, y: p.y - 10, w, h: 21 });
        }
      } else
        throw Error("Drag a box with enough height and width for one line.");
    } catch (e) {
      preview();
      status(e.message, true);
    } finally {
      drag = null;
    }
  };
  canvas.onkeydown = (e) => {
    const m = current();
    if (!m || busy) return;
    const { key, shiftKey } = e;
    const step = shiftKey ? 10 : 1;
    const directions = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    if (!Object.hasOwn(directions, key)) return;
    e.preventDefault();
    const [dx, dy] = directions[key];
    const next = {
      ...m,
      ...bounds({ ...m, x: m.x + dx, y: m.y + dy }, raster.base),
    };
    replace(next, "nudge");
    position(next);
    preview();
  };
  canvas.onkeyup = () => {
    history.group = null;
  };
  button(
    "Download edited PDF",
    () =>
      work(async () => {
        checkInputs();
        const result = await flatten(doc, history.items, job);
        job.check();
        download("MunchKit-edited.pdf", result.blob);
        status(
          "Saved " +
            doc.numPages +
            (doc.numPages === 1 ? " image page · " : " image pages · ") +
            result.resolution +
            " dpi minimum · " +
            result.blob.size.toLocaleString() +
            " bytes",
        );
      }),
    nav,
  );
  node(
    "small",
    "All pages become JPEG images up to 144 dpi. Output limit 48 MiB. Review each page before sharing.",
    "file-hint",
    saveRow,
  );
  instructions();
}
