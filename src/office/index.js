import Papa from "papaparse";
import { extractPages } from "../reader/text.js";
import { workbook } from "../bench/tables.js";
import { readDoc } from "./doc.js";
import { docx, readDocx, slides } from "./packages.js";
import { infer, editedRows, csvForDownload } from "./grid.js";

const mime = "application/vnd.openxmlformats-officedocument.";
const types = {
  docx: mime + "wordprocessingml.document",
  pptx: mime + "presentationml.presentation",
  xlsx: mime + "spreadsheetml.sheet",
  pdf: "application/pdf",
  csv: "text/csv;charset=utf-8",
};
const cards = [
  [
    "docx",
    "PDF to Word",
    "file-text",
    "Save editable paragraphs in a DOCX.",
    "pdf to docx convert",
  ],
  [
    "pdf",
    "Word to PDF",
    "file-down",
    "Review DOC or DOCX text and reflow it into PDF.",
    "doc to pdf docx to pdf legacy word 97 2003",
  ],
  [
    "pptx",
    "PDF to PowerPoint",
    "monitor-play",
    "Turn page images into a PPTX deck.",
    "pdf to ppt pptx slides",
  ],
  [
    "table",
    "PDF to Excel & CSV",
    "table-2",
    "Check inferred columns and export text cells.",
    "pdf to xlsx csv table spreadsheet",
  ],
];

export function registerOffice(kit) {
  for (const [kind, title, icon, description, aliases] of cards)
    kit.tool(title, "PDF", icon, description, () => mount(kit, kind), aliases);
}

function mount(kit, kind) {
  const {
    work,
    files,
    field,
    selected,
    node,
    button,
    number,
    download,
    onClose,
    status,
    line,
  } = kit;
  const word = kind === "pdf";
  const picker = files(
    word
      ? ".doc,.docx,application/msword," + types.docx
      : "application/pdf,.pdf",
  );
  const alive = kit.active();
  const note = (s) => node("p", s);
  let password,
    range,
    doc,
    closed = false;
  if (!word) {
    range = field("Pages (blank for all)", "text", "");
    range.maxLength = 4096;
    range.placeholder = "1, 3-5";
    const details = node("details");
    node("summary", "Password if needed", "", details);
    password = field("PDF password", "password", "", details);
  }
  const job = {
    check() {
      if (!alive() || closed) throw Error("Closed.");
    },
    progress(message) {
      this.check();
      status(message);
    },
  };
  function close() {
    const prev = doc;
    doc = null;
    return prev?.destroy().catch(() => {});
  }
  onClose(() => {
    closed = true;
    if (password) password.value = "";
    job.task?.cancel();
    void close();
  });
  function save(ext, bytes) {
    job.check();
    download("MunchKit." + ext, new Blob([bytes], { type: types[ext] }));
    status(ext.toUpperCase() + " ready.");
  }
  function act(label, fn, parent) {
    button(
      label,
      async () => {
        const controls = [
          ...work.querySelectorAll(
            "input:enabled,button:enabled,select:enabled,textarea:enabled",
          ),
        ];
        controls.forEach((el) => (el.disabled = true));
        try {
          await fn();
        } finally {
          await close();
          controls.forEach((el) => (el.disabled = false));
        }
      },
      parent,
    );
  }
  function convert(label, fn) {
    act(label, async () => {
      const [file] = selected(picker);
      job.progress("Opening PDF…");
      doc = await kit.openPDF(file, password.value || undefined);
      job.check();
      await fn(doc, range.value);
    });
  }
  if (word) {
    note(
      "Choose a DOCX or binary Word 97–2003 DOC up to 16 MiB. Import body text only. Headers, images and page layout are omitted. Encrypted files and macros are unsupported.",
    );
    act("Read paragraphs", async () => {
      text.value = "";
      const [file] = selected(picker);
      if (!/\.docx?$/i.test(file.name) || file.size > 16 * 1024 ** 2)
        throw Error("Choose a .doc or .docx file up to 16 MiB.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      job.check();
      const binary = /\.doc$/i.test(file.name);
      const value = binary ? readDoc(bytes) : await readDocx(bytes);
      job.check();
      text.value = value;
      status(
        binary
          ? "Review before exporting. DOC text can include hidden text or tracked deletions. Fields and tables may lose formatting."
          : "Review the imported paragraphs before exporting.",
      );
    });
    const text = field("Review and edit paragraphs", "area", "");
    picker.onchange = () => {
      text.value = "";
      status();
    };
    text.maxLength = 100000;
    text.rows = 10;
    const row = line();
    const font = field(
      "Typeface",
      ["Helvetica", "Times-Roman", "Courier"],
      undefined,
      row,
    );
    const size = field("Size (pt)", "number", 12, row);
    const paper = field("Paper", ["Letter", "A4"], undefined, row);
    note(
      "PDF output supports Western European text. Up to 100,000 characters and 250 pages.",
    );
    act("Download PDF", async () => {
      const { produce } = await import("../pdfplus/engine.js");
      job.check();
      save(
        "pdf",
        await produce(
          [],
          {
            action: "text",
            text: text.value,
            font: font.value,
            paper: paper.value,
            size: number(size, 6, 48, true),
          },
          job.check,
        ),
      );
    });
    return;
  }
  note("Use a PDF up to 16 MiB. Downloads are unencrypted copies.");
  if (kind === "docx") {
    const flow = field("Page breaks", [
      "Start each source page on a new page",
      "Continuous text",
    ]);
    note(
      "Each detected line becomes an editable paragraph. Images, columns, forms and styles are omitted. Scanned pages may have no usable text. Up to 500 pages.",
    );
    convert("Download DOCX", async (doc, range) => {
      const rows = await extractPages(doc, range, job.check);
      save("docx", docx(rows, flow.selectedIndex === 0));
      const blanks = rows.filter((row) => !row.text).length;
      if (blanks) status("DOCX ready. Pages without readable text • " + blanks);
    });
    return;
  }
  if (kind === "pptx") {
    const mode = field("Slide size", ["Fit first page", "Widescreen (16 × 9)"]);
    note(
      "Each slide holds one JPEG of a page. Text and charts are part of the image. Fonts may differ. Up to 40 pages, 120 megapixels and 48 MiB of images.",
    );
    convert("Download PPTX", async (doc, range) =>
      save("pptx", await slides(doc, range, mode.selectedIndex === 1, job)),
    );
    return;
  }
  note(
    "Best for horizontal text and regular columns. Use percentages of the unrotated page to skip titles or footers. Up to 100 pages. Image-only scans need OCR first.",
  );
  const row = line(),
    top = field("Top (%)", "number", 0, row),
    bottom = field("Bottom (%)", "number", 100, row),
    gap = field("Column gap (pt)", "number", 12, row);
  const splits = field("Manual column breaks (%)", "text", "");
  splits.placeholder = "25, 60 or blank for automatic";
  splits.maxLength = 512;
  note(
    "Manual breaks override the gap. Split a run of text by editing the CSV preview.",
  );
  convert("Find table", async (doc, range) => {
    clear();
    const found = await infer(
      doc,
      {
        range,
        top: number(top, 0, 100),
        bottom: number(bottom, 0, 100),
        gap: number(gap, 1, 300),
        breaks: splits.value,
      },
      job.check,
    );
    job.check();
    csv.value = Papa.unparse(found.rows, {
      newline: "\n",
      quotes: (v) => v === "",
    });
    summary.textContent =
      found.rows.length +
      " rows • " +
      found.rows[0].length +
      " columns • " +
      (found.cuts.length
        ? "Breaks at " + found.cuts.map((n) => +n.toFixed(1) + "%").join(", ")
        : "Try a narrower gap or set manual breaks.");
    status("Review the inferred table below.");
  });
  const summary = node("output");
  const csv = field("Review and edit CSV", "area", "");
  csv.rows = 10;
  function clear() {
    summary.textContent = "";
    csv.value = "";
    status();
  }
  for (const el of [picker, password, range, top, bottom, gap, splits])
    el.oninput = clear;
  picker.onchange = clear;
  csv.oninput = () => {
    summary.textContent = "Edited preview";
    status();
  };
  note(
    "Check for missing or shifted cells. XLSX stores text, including numbers. CSV adds an apostrophe to formula-like entries. Formulas are never evaluated here.",
  );
  const choices = line();
  act(
    "Download XLSX",
    () => save("xlsx", workbook(editedRows(csv.value))),
    choices,
  );
  act(
    "Download CSV",
    () => save("csv", csvForDownload(editedRows(csv.value))),
    choices,
  );
}
