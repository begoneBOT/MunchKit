import { PDFDocument, PDFHexString, degrees, rgb } from "pdf-lib";
import { paint, release } from "../reader/raster.js";
import { assert, load } from "./common.js";

export async function labelFont() {
  return (await PDFDocument.create()).embedFont("Helvetica");
}

export function place(mark, view, font) {
  const { kind, text, size } = mark;
  const { width, height } = view;
  const x = mark.x * width,
    y = mark.y * height;
  const isNote = kind === "Sticky note",
    label = kind === "Text label";
  if (isNote || label)
    assert(text.trim(), "Enter text before placing your mark.");
  let w = mark.w * width,
    h = mark.h * height;
  if (label) {
    try {
      w = font.widthOfTextAtSize(text, size);
    } catch {
      throw Error(
        "Use Western European characters for labels. Sticky notes support more languages.",
      );
    }
    h = size * 1.1;
  } else if (isNote) {
    w = h = Math.min(20, width, height);
  }
  assert(w >= 1 && h >= 1, "Drag a larger area.");
  assert(
    x >= 0 && y >= 0 && x + w <= width + 0.001 && y + h <= height + 0.001,
    "Keep the mark inside the page.",
  );
  const at = (x, y) => view.convertToPdfPoint(x, y);
  const a = at(x, y),
    b = at(x + w, y + h);
  const rect = [
    Math.min(a[0], b[0]),
    Math.min(a[1], b[1]),
    Math.max(a[0], b[0]),
    Math.max(a[1], b[1]),
  ];
  return {
    ...mark,
    w: w / width,
    h: h / height,
    rect,
    baseline: at(x, y + 0.82 * size),
    rotation: view.rotation,
    unit: view.userUnit || 1,
  };
}

// Supply explicit appearance streams so boxes and highlights remain visible in
// readers that don't synthesize artwork for annotation dictionaries.
function appearance(ctx, w, h, color, highlight) {
  const c = color.map((n) => n.toFixed(4)).join(" ");
  const border = Math.min(1.6, w / 3, h / 3);
  const body = highlight
    ? "/Tone gs " + c + " rg 0 0 " + w + " " + h + " re f"
    : c +
      " RG " +
      border +
      " w " +
      [border / 2, border / 2, w - border, h - border].join(" ") +
      " re S";
  const rs = highlight
    ? {
        ExtGState: {
          Tone: { Type: "ExtGState", BM: "Multiply", ca: 0.4, CA: 0.4 },
        },
      }
    : {};
  return ctx.register(
    ctx.stream("q " + body + " Q", {
      Type: "XObject",
      Subtype: "Form",
      BBox: [0, 0, w, h],
      Resources: rs,
    }),
  );
}

export async function annotate(bytes, marks) {
  assert(
    marks.length > 0 && marks.length <= 250,
    "Place between 1 and 250 marks.",
  );
  const doc = await load(bytes, true),
    ctx = doc.context;
  const font = marks.some((m) => m.kind === "Text label")
    ? await doc.embedFont("Helvetica")
    : null;
  for (const m of marks) {
    const page = doc.getPage(m.page - 1),
      color = m.color
        .slice(1)
        .match(/../g)
        .map((v) => parseInt(v, 16) / 255);
    if (m.kind === "Text label") {
      page.drawText(m.text, {
        font,
        size: m.size / m.unit,
        x: m.baseline[0],
        y: m.baseline[1],
        color: rgb(...color),
        rotate: degrees(m.rotation),
      });
      continue;
    }
    const [l, b, r, t] = m.rect,
      highlight = m.kind === "Highlight",
      note = m.kind === "Sticky note";
    const props = {
      Type: "Annot",
      Subtype: note ? "Text" : highlight ? "Highlight" : "Square",
      P: page.ref,
      Rect: m.rect,
      C: color,
      F: 4,
    };
    if (m.text) props.Contents = PDFHexString.fromText(m.text);
    if (note) {
      props.Name = "Comment";
      props.Open = false;
    } else {
      props.AP = { N: appearance(ctx, r - l, t - b, color, highlight) };
      if (highlight) {
        props.QuadPoints = [l, t, r, t, l, b, r, b];
        props.CA = 0.4;
      } else props.BS = { Type: "Border", S: "S", W: 1.6 };
    }
    page.node.addAnnot(ctx.register(ctx.obj(props)));
  }
  return doc.save({ updateFieldAppearances: false });
}

export function mountAnnotations(kit, controller) {
  const { field, node, number, status, openPDF } = kit;
  const { pick, act, job, note, save } = controller;
  let doc,
    canvas,
    view,
    font,
    page = 0,
    marks = [],
    pointer;
  const open = act("Open PDF", async () => {
    if (!doc) {
      const file = pick();
      job.progress("Opening document…");
      const loaded = await openPDF(file);
      if (!controller.alive()) {
        await loaded.destroy();
        return;
      }
      doc = loaded;
      font = await labelFont();
    }
    await show(page || 1);
  });
  note(
    "Trusted, unencrypted PDFs up to 16 MiB. Avoid signed files. These marks cannot redact information.",
  );
  const panel = node("div", "", "assets-editor");
  panel.hidden = true;
  const row = (parent) => node("div", "", "line", parent || panel);
  const nav = row();
  act("Previous", () => show(page - 1), nav, "secondary");
  const jump = field("Page", "number", 1, nav);
  jump.min = 1;
  const go = act(
    "Go",
    () => show(number(jump, 1, doc.numPages, true)),
    nav,
    "secondary",
  );
  jump.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      go.click();
    }
  };
  act("Next", () => show(page + 1), nav, "secondary");
  const zoom = field("Zoom", ["Fit width", "150%", "200%"], undefined, nav);
  const options = row();
  const kind = field(
    "Mark",
    ["Highlight", "Outline", "Sticky note", "Text label"],
    undefined,
    options,
  );
  const color = field("Color", "color", "#ffcd36", options);
  const size = field("Size (pt)", "number", 16, options);
  const text = field("Text or comment", "text", "", panel);
  text.maxLength = 500;
  const hint = node("p", "", "", panel);
  const progress = node("output", "", "", panel);
  const frame = node("div", "", "assets-view", panel);
  frame.tabIndex = 0;
  frame.setAttribute("aria-label", "Scrollable PDF preview");
  const sheet = node("div", "", "assets-page", frame);
  zoom.onchange = () =>
    (sheet.style.width = zoom.selectedIndex ? zoom.value : "100%");
  const actions = row();
  const undo = act(
    "Undo on page",
    () => {
      const i = marks.findLastIndex((m) => m.page === page);
      if (i >= 0) marks.splice(i, 1);
      redraw();
    },
    actions,
    "secondary",
  );
  act(
    "Download annotated PDF",
    async () => {
      job.progress("Saving marks…");
      save("annotated", await annotate(await controller.bytes(), marks));
    },
    actions,
  );
  const manual = node("details", "", "", panel);
  node("summary", "Position by percentage", "", manual);
  const controls = row(manual);
  const coords = ["Left", "Top", "Width", "Height"].map((label, i) =>
    field(label + " (%)", "number", [10, 10, 30, 5][i], controls),
  );
  act(
    "Place at coordinates",
    () => {
      const [x, y, w, h] = coords.map((el, i) =>
        i >= 2 && !area() ? 0 : number(el, 0, 100) / 100,
      );
      add(x, y, w, h);
    },
    manual,
    "secondary",
  );
  const list = node("ol", "", "assets-list", panel);
  const area = () => kind.selectedIndex < 2;
  kind.onchange = () => {
    const label = kind.value === "Text label";
    color.value = ["#ffcd36", "#d83b29", "#efb900", "#102968"][
      kind.selectedIndex
    ];
    size.parentElement.style.display = label ? "" : "none";
    coords.slice(2).forEach((el) => {
      el.disabled = !area();
      el.parentElement.style.display = area() ? "" : "none";
    });
    hint.textContent = area()
      ? "Drag on the page to add a mark. Comments are optional."
      : label
        ? "Enter a single line of text, then click to place it. Labels become searchable page text using Helvetica."
        : "Enter a comment, then click to add a sticky note. Open comments in a PDF reader.";
    text.placeholder = area()
      ? "Optional comment"
      : "Enter text before placing";
    status();
  };
  kind.onchange();
  function reset() {
    const previous = doc;
    doc = null;
    void previous?.destroy().catch(() => {});
    if (canvas) release(canvas);
    frame.scrollTop = 0;
    sheet.replaceChildren();
    list.replaceChildren();
    marks = [];
    page = 0;
    canvas = view = pointer = null;
    text.value = "";
    panel.hidden = true;
    open.hidden = false;
  }
  controller.reset = reset;
  async function show(index) {
    job.check();
    assert(
      index >= 1 && index <= doc.numPages,
      "Choose a page between 1 and " + doc.numPages + ".",
    );
    job.progress("Rendering page " + index + "…");
    const res = await paint(doc, index, 0, job);
    if (!controller.alive()) {
      release(res.canvas);
      return;
    }
    if (canvas) release(canvas);
    canvas = res.canvas;
    view = res.base;
    page = index;
    canvas.setAttribute("aria-label", "Page " + index);
    sheet.replaceChildren(canvas);
    frame.scrollTop = frame.scrollLeft = 0;
    jump.value = page;
    jump.max = doc.numPages;
    panel.hidden = false;
    open.hidden = true;
    status();
    redraw();
  }
  const paintMark = (m, draft = false) => {
    const type =
      m.kind === "Sticky note"
        ? "note"
        : m.kind === "Text label"
          ? "label"
          : m.kind.toLowerCase();
    const el = node(
      "span",
      type === "label" ? m.text : type === "note" ? "✎" : "",
      "asset-mark asset-" + type,
      sheet,
    );
    const styles = {
      left: m.x * 100 + "%",
      top: m.y * 100 + "%",
      width: m.w * 100 + "%",
      height: m.h * 100 + "%",
      color: m.color,
    };
    if (type === "label") styles.fontSize = (m.size / view.width) * 100 + "cqw";
    if (type === "highlight" || type === "note")
      styles.backgroundColor = m.color;
    Object.assign(el.style, styles);
    if (draft) el.classList.add("asset-draft");
  };
  function redraw() {
    undo.hidden = !marks.some((m) => m.page === page);
    sheet.querySelectorAll(".asset-mark").forEach((el) => el.remove());
    list.replaceChildren();
    progress.textContent =
      "Page " +
      page +
      " of " +
      doc.numPages +
      " • " +
      marks.length +
      " marks total";
    marks.forEach((m, i) => {
      if (m.page === page) paintMark(m);
      const item = node("li", "", "", list);
      const link = act("Page " + m.page, () => show(m.page), item, "secondary");
      link.title = "Show page " + m.page;
      node("span", m.kind + (m.text ? " • " + m.text : ""), "", item);
      const remove = act(
        "Remove",
        () => {
          marks.splice(i, 1);
          redraw();
        },
        item,
        "secondary",
      );
      remove.setAttribute(
        "aria-label",
        "Remove " + m.kind + " on page " + m.page,
      );
    });
  }
  function add(x, y, w, h) {
    assert(marks.length < 250, "Use up to 250 marks.");
    const mark = place(
      {
        page,
        x,
        y,
        w,
        h,
        kind: kind.value,
        text: text.value.trim(),
        size: kind.value === "Text label" ? number(size, 6, 92) : 12,
        color: color.value,
      },
      view,
      font,
    );
    marks.push(mark);
    text.value = "";
    redraw();
    status();
  }
  function point(e) {
    const r = sheet.getBoundingClientRect();
    const clamp = (v) => Math.min(1, Math.max(0, v));
    return {
      x: clamp((e.clientX - r.left) / r.width),
      y: clamp((e.clientY - r.top) / r.height),
    };
  }
  function selection(e) {
    const { x, y } = point(e);
    return {
      x: Math.min(pointer.x, x),
      y: Math.min(pointer.y, y),
      w: Math.abs(pointer.x - x),
      h: Math.abs(pointer.y - y),
    };
  }
  sheet.onpointerdown = (e) => {
    if (e.button || pointer || controller.busy) return;
    e.preventDefault();
    sheet.setPointerCapture(e.pointerId);
    pointer = { ...point(e), id: e.pointerId };
  };
  sheet.onpointermove = (e) => {
    if (!pointer || e.pointerId !== pointer.id || !area()) return;
    sheet.querySelector(".asset-draft")?.remove();
    paintMark({ ...selection(e), kind: kind.value, color: color.value }, true);
  };
  sheet.onpointerup = (e) => {
    if (!pointer || e.pointerId !== pointer.id) return;
    const { x, y, w, h } = area() ? selection(e) : pointer;
    pointer = null;
    sheet.querySelector(".asset-draft")?.remove();
    try {
      add(x, y, w, h);
    } catch (error) {
      status(error.message, true);
    }
  };
  sheet.onlostpointercapture = sheet.onpointercancel = (e) => {
    if (pointer?.id === e.pointerId) {
      pointer = null;
      sheet.querySelector(".asset-draft")?.remove();
    }
  };
}
