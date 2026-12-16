import { MAX_CARDS } from "./engine.js";
import { el, field, row } from "./dom.js";

// Quizlet's Copy text is a delimited stream, not necessarily quoted CSV.
// Never silently drop a Term / Definition pair or split a definition twice.
export function readExport(text, sides = "\t", rows = "\n") {
  if (!text || text.length > 8 * 1024 ** 2)
    throw Error("Paste up to 8 MiB of exported text.");
  if (
    !sides ||
    !rows ||
    sides.includes(rows) ||
    (rows.includes(sides) && rows !== sides + sides)
  )
    throw Error("Choose distinct, non-overlapping separators.");
  const cards = [];
  const data = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  for (let start = 0, line = 1; start < data.length; line++) {
    const end = data.indexOf(rows, start);
    const pair = data.slice(start, end === -1 ? data.length : end);
    start = end === -1 ? data.length : end + rows.length;
    if (!pair.trim()) continue;
    const pivot = pair.indexOf(sides);
    if (pivot < 0) throw Error("Check the term separator on row " + line + ".");
    const front = pair.slice(0, pivot).trim(),
      back = pair.slice(pivot + sides.length).trim();
    if (!front || !back) throw Error("Fill in both sides of row " + line + ".");
    if (front.length > 4000 || back.length > 4000)
      throw Error(
        "Limit each side to 4,000 characters. Check the card separator.",
      );
    if (cards.length >= MAX_CARDS)
      throw Error("Split your export into sets of up to 500 cards.");
    cards.push({ front, back });
  }
  if (!cards.length) throw Error("Add at least one term and definition.");
  return cards;
}
export function importPanel(root, { text, settings, btn, update, create }) {
  el(
    root,
    "p",
    "On Quizlet’s website, open your own set, choose More → Export → Copy text. Match the separators below. Text only.",
  );
  const area = field(root, "Quizlet export", "area", text, 8 * 1024 ** 2);
  area.rows = 4;
  area.placeholder = "Term     Definition\nTerm     Definition";
  const controls = row(root, "sr-titles");
  function separator(label, options, key) {
    const wrap = el(controls, "label", label);
    const select = el(wrap, "select");
    for (const [name, value] of options) select.add(new Option(name, value));
    select.add(new Option("Custom", "custom"));
    select.value = settings[key] ?? options[0][1];
    if (select.selectedIndex < 0) select.selectedIndex = 0;
    const custom = el(wrap, "input");
    custom.type = "text";
    custom.placeholder = "Type a separator";
    custom.maxLength = 20;
    custom.setAttribute("aria-label", "Custom " + label.toLowerCase());
    custom.value = settings[key + "Text"] || "";
    custom.hidden = select.value !== "custom";
    select.onchange = custom.oninput = () => {
      custom.hidden = select.value !== "custom";
      settings[key] = select.value;
      settings[key + "Text"] = custom.value;
      refresh();
    };
    return () => (custom.hidden ? select.value : custom.value);
  }
  const sides = separator(
    "Between term and definition",
    [
      ["Tab", "\t"],
      ["Comma", ","],
      ["Dash", "-"],
      ["Spaced dash", " - "],
      ["New line", "\n"],
    ],
    "side",
  );
  const rows = separator(
    "Between cards",
    [
      ["New line", "\n"],
      ["Semicolon", ";"],
      ["Blank line", "\n\n"],
    ],
    "row",
  );
  const clear = btn(
    root,
    "Clear draft",
    () => {
      if (window.confirm("Delete this pasted export from the browser?")) {
        area.value = "";
        refresh();
        area.focus();
      }
    },
    "sr-link",
  );
  const preview = el(root, "div", "", "import-preview");
  preview.setAttribute("aria-live", "polite");
  const submit = btn(
    root,
    "Import set",
    () => create(readExport(area.value, sides(), rows())),
    "primary",
  );
  function previewCards() {
    clear.hidden = !area.value;
    preview.replaceChildren();
    submit.disabled = true;
    if (!area.value) return;
    try {
      const cards = readExport(area.value, sides(), rows());
      el(
        preview,
        "b",
        cards.length === 1
          ? "1 card · Preview"
          : cards.length +
              " cards · Preview of first " +
              Math.min(cards.length, 5),
      );
      for (const pair of cards.slice(0, 5)) {
        const item = el(preview, "div");
        el(item, "span", pair.front);
        el(item, "span", pair.back);
      }
      submit.disabled = false;
    } catch (error) {
      el(preview, "p", error.message);
    }
  }
  function refresh() {
    update(area.value);
    previewCards();
  }
  area.oninput = refresh;
  previewCards();
}
