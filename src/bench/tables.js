import Papa from "papaparse";
import { zipSync, strToU8 } from "fflate";
import { readArchive } from "./archive.js";
import { unutf8 } from "./crypto.js";
import { csv } from "../core.js";
const limit = 200000;
const check = (ok, why) => {
  if (!ok) throw Error(why);
};
const delimiters = { Comma: ",", Tab: "\t", Semicolon: ";", Pipe: "|" };
export function records(text, sep = ",") {
  check(text && text.length <= 4e6, "Enter up to four million characters.");
  let prev = -1,
    cells = 0;
  const rows = [];
  Papa.parse(text, {
    delimiter: sep,
    fastMode: false,
    step({ data, meta, errors }) {
      if (errors.length)
        throw Error("Row " + (rows.length + 1) + ": " + errors[0].message);
      if (meta.cursor === prev) return;
      prev = meta.cursor;
      cells += data.length;
      check(
        cells <= limit && rows.length < 50000 && data.length <= 2048,
        "Use up to 50,000 rows, 2,048 columns and 200,000 cells.",
      );
      rows.push(data);
    },
  });
  check(rows.length, "No rows found.");
  return rows;
}
export function exportTable(rows, delimiter = ",") {
  return Papa.unparse(rows, {
    delimiter,
    escapeFormulae: true,
    quotes: (value) => value === "",
  });
}
export function validateTable(rows) {
  const issues = [],
    headers = rows[0],
    used = new Set();
  headers.forEach((name, i) => {
    if (!name.trim()) issues.push("Column " + (i + 1) + " has a blank header.");
    else if (used.has(name))
      issues.push("Duplicate header in column " + (i + 1) + ".");
    used.add(name);
  });
  rows.forEach((r, i) => {
    if (r.length !== headers.length)
      issues.push(
        "Row " +
          (i + 1) +
          " has " +
          r.length +
          " fields. Expected " +
          headers.length +
          ".",
      );
  });
  return issues;
}
export function processTable(rows, task, options = {}) {
  const [header, ...data] = rows;
  const issues = validateTable(rows);
  if (task === "Validate")
    return [
      rows.length + " rows including header · " + header.length + " columns",
      issues.length ? issues.length + " issue(s)" : "Valid rectangular table",
      ...issues.slice(0, 200),
    ].join("\n");
  if (issues.length) throw Error(issues[0]);
  const all = options.delimiter || ",";
  if (task === "Transpose")
    return exportTable(
      header.map((_, i) => rows.map((row) => row[i])),
      all,
    );
  if (task === "Select columns") {
    const indexes =
      options.columns?.split(",").map((s) => Number(s.trim()) - 1) || [];
    check(
      indexes.length &&
        indexes.length <= header.length &&
        new Set(indexes).size === indexes.length &&
        indexes.every(
          (n) => Number.isInteger(n) && n >= 0 && n < header.length,
        ),
      "Enter distinct column numbers such as 1,3.",
    );
    return exportTable(
      rows.map((row) => indexes.map((i) => row[i])),
      all,
    );
  }
  if (task === "Missing cells") {
    const matches = [];
    for (let n = 0; n < data.length; n++)
      for (let j = 0; j < header.length; j++)
        if (!data[n][j].trim())
          matches.push([String(n + 2), String(j + 1), header[j]]);
    return exportTable([["Row", "Column", "Header"], ...matches], all);
  }
  if (task === "Find duplicates" || task === "Keep first") {
    const seen = new Set(),
      selected = [];
    for (const row of data) {
      const key = JSON.stringify(row);
      if (seen.has(key) === (task === "Find duplicates")) selected.push(row);
      seen.add(key);
    }
    return exportTable([header, ...selected], all);
  }
  return exportTable(rows, all);
}

const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const rel =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const pkg = "http://schemas.openxmlformats.org/package/2006/relationships";
function colName(i) {
  let s = "";
  for (i++; i; i = Math.floor((i - 1) / 26))
    s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}
export function workbook(rows) {
  check(
    !validateTable(rows).some((s) => s.startsWith("Row ")),
    "Correct uneven rows before export.",
  );
  let count = 0;
  const xmlRows = rows
    .map((r, i) => {
      count += r.length;
      check(count <= limit && r.length <= 2048, "Too many cells.");
      return (
        '<row r="' +
        (i + 1) +
        '">' +
        r
          .map((cell, j) => {
            check(
              cell.length <= 32767 &&
                !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(cell),
              "A cell is too long or contains invalid control characters.",
            );
            const value = cell
              .replace(/_x([0-9a-f]{4})_/gi, "_x005F_x$1_")
              .replaceAll("&", "&amp;")
              .replaceAll("<", "&lt;")
              .replaceAll(">", "&gt;")
              .replaceAll("\r", "&#13;");
            return (
              '<c r="' +
              colName(j) +
              (i + 1) +
              '" t="inlineStr"><is><t xml:space="preserve">' +
              value +
              "</t></is></c>"
            );
          })
          .join("") +
        "</row>"
      );
    })
    .join("");
  const workbookType =
    "application/vnd.openxmlformats-officedocument.spreadsheetml.";
  const relation = (type, target) =>
    '<Relationships xmlns="' +
    pkg +
    '"><Relationship Id="rId1" Type="' +
    rel +
    "/" +
    type +
    '" Target="' +
    target +
    '"/></Relationships>';
  return zipSync(
    {
      "[Content_Types].xml": strToU8(
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="' +
          workbookType +
          'sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="' +
          workbookType +
          'worksheet+xml"/></Types>',
      ),
      "_rels/.rels": strToU8(relation("officeDocument", "xl/workbook.xml")),
      "xl/workbook.xml": strToU8(
        '<workbook xmlns="' +
          main +
          '" xmlns:r="' +
          rel +
          '"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ),
      "xl/_rels/workbook.xml.rels": strToU8(
        relation("worksheet", "worksheets/sheet1.xml"),
      ),
      "xl/worksheets/sheet1.xml": strToU8(
        '<worksheet xmlns="' +
          main +
          '"><sheetData>' +
          xmlRows +
          "</sheetData></worksheet>",
      ),
    },
    { level: 3 },
  );
}
const all = (element, name) =>
  Array.from(element.getElementsByTagNameNS("*", name));
const strings = (cell) =>
  all(cell, "t")
    .map((n) => n.textContent)
    .join("")
    .replace(/_x([0-9a-f]{4})_/gi, (_, h) =>
      String.fromCharCode(parseInt(h, 16)),
    );
export async function readWorkbook(bytes) {
  const zip = readArchive(bytes);
  async function xml(name) {
    const source = unutf8(await zip.extract(name, 12 * 1024 ** 2));
    check(
      !/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(source),
      "Unsupported workbook XML.",
    );
    const doc = new DOMParser().parseFromString(source, "application/xml");
    check(!all(doc, "parsererror").length, "Invalid workbook XML.");
    return doc;
  }
  const book = await xml("xl/workbook.xml");
  const paths = new Map(
    all(await xml("xl/_rels/workbook.xml.rels"), "Relationship")
      .filter(
        (n) =>
          n.getAttribute("Type")?.endsWith("/worksheet") &&
          !n.hasAttribute("TargetMode"),
      )
      .map((n) => [n.getAttribute("Id"), n.getAttribute("Target")]),
  );
  const sheets = all(book, "sheet")
    .map((s) => ({
      name: s.getAttribute("name"),
      path: paths.get(s.getAttributeNS(rel, "id") || s.getAttribute("r:id")),
    }))
    .filter((s) => s.path);
  check(sheets.length, "No readable worksheets.");
  let shared;
  return {
    names: sheets.map((s) => s.name),
    async sheet(index) {
      const p = sheets[index]?.path;
      check(p, "Select a sheet first.");
      const name = p.startsWith("/")
        ? p.slice(1)
        : "xl/" + p.replace(/^\.\//, "");
      check(
        /^xl\/worksheets\/[^/]+\.xml$/i.test(name),
        "Unsupported worksheet path.",
      );
      const doc = await xml(name);
      if (!shared)
        shared = zip.entries.has("xl/sharedStrings.xml")
          ? all(await xml("xl/sharedStrings.xml"), "si").map(strings)
          : [];
      let width = 0,
        total = 0;
      const rows = [];
      for (const row of all(doc, "row")) {
        const index = row.hasAttribute("r")
          ? Number(row.getAttribute("r")) - 1
          : rows.length;
        check(
          Number.isSafeInteger(index) && index >= rows.length && index < 50000,
          "Invalid row number or too many rows.",
        );
        const cells = [];
        for (const cell of all(row, "c")) {
          const letters = cell.getAttribute("r")?.match(/^[A-Z]+/)?.[0];
          const col = letters
            ? Array.from(letters).reduce(
                (v, c) => v * 26 + c.charCodeAt(0) - 64,
                0,
              ) - 1
            : cells.length;
          check(
            col >= cells.length && col < 2048,
            "Cells must be in order and within 2,048 columns.",
          );
          const type = cell.getAttribute("t"),
            raw = all(cell, "v")[0]?.textContent || "";
          const v =
            type === "inlineStr"
              ? strings(cell)
              : type === "s"
                ? shared[Number(raw)]
                : type === "b"
                  ? raw === "1"
                    ? "TRUE"
                    : "FALSE"
                  : raw;
          check(typeof v === "string", "Invalid shared string.");
          total += v.length;
          check(
            total <= 4000000,
            "Selected sheet exceeds four million characters.",
          );
          cells[col] = v;
        }
        width = Math.max(width, cells.length);
        check(
          (index + 1) * width <= limit,
          "Use a denser table with up to 200,000 cells.",
        );
        rows[index] = cells;
      }
      check(width > 0, "Empty sheet.");
      return Array.from({ length: rows.length }, (_, r) =>
        Array.from({ length: width }, (_, c) => rows[r]?.[c] ?? ""),
      );
    },
  };
}

export function registerTables({
  tool,
  field,
  files,
  selected,
  button,
  output,
  node,
  active,
  status,
  line,
  download,
}) {
  const tasks = [
    "Validate",
    "Change delimiter",
    "Find duplicates",
    "Keep first",
    "Missing cells",
    "Transpose",
    "Select columns",
  ];
  tool(
    "Table tools",
    "Data",
    "table-2",
    "Validate, transpose or clean CSV and TSV data.",
    () => {
      const pick = files(".csv,.tsv,.txt"),
        action = field("Task", tasks);
      const r = line(),
        from = field("Input delimiter", Object.keys(delimiters), "Comma", r),
        to = field("Output delimiter", Object.keys(delimiters), "Comma", r);
      const columns = field("Column numbers in output order", "text", "1,2");
      const text = field("Paste table with headers", "area");
      node(
        "p",
        "Up to 4 million characters. Duplicate checks compare complete rows exactly. Formula-like values are escaped on export.",
      );
      button("Run", () => {
        const rows = records(text.value, delimiters[from.value]);
        box.value = processTable(rows, action.value, {
          columns: columns.value,
          delimiter: delimiters[to.value],
        });
      });
      const box = output(() =>
          action.value === "Validate"
            ? "report.txt"
            : to.value === "Tab"
              ? "table.tsv"
              : "table.csv",
        ),
        alive = active();
      let version = 0;
      function clear() {
        version++;
        box.value = "";
        status();
        columns.parentElement.hidden = action.value !== "Select columns";
        to.parentElement.hidden = action.value === "Validate";
      }
      for (const el of [action, from, to, text, columns]) el.oninput = clear;
      clear();
      pick.onchange = async () => {
        clear();
        text.value = "";
        const id = version;
        try {
          if (!pick.files.length) return;
          const f = selected(pick)[0];
          check(f.size <= 8 * 1024 ** 2, "Use a smaller text file.");
          const source = unutf8(await f.arrayBuffer());
          if (!alive() || id !== version) return;
          text.value = source.replace(/^\uFEFF/, "");
          from.value = /\.tsv$/i.test(f.name) ? "Tab" : "Comma";
        } catch (e) {
          if (alive() && id === version) status(e.message, true);
        }
      };
    },
    "csv validator csv delimiter converter csv duplicate rows csv missing values csv transpose csv extract columns dedupe",
  );
  tool(
    "CSV to Excel",
    "Data",
    "file-spreadsheet",
    "Create an XLSX sheet with text cells.",
    () => {
      const file = files(".csv,.txt,.tsv"),
        delimiter = field("Delimiter", Object.keys(delimiters)),
        text = field("Or paste a table", "area"),
        here = active();
      let explicitDelimiter = false;
      delimiter.onchange = () => {
        explicitDelimiter = true;
      };
      file.onchange = () => {
        if (explicitDelimiter) return;
        delimiter.value = /\.tsv$/i.test(file.files[0]?.name) ? "Tab" : "Comma";
      };
      node(
        "p",
        "A selected UTF-8 file takes priority. All cells are stored as text to preserve identifiers and prevent formulas.",
      );
      button("Download XLSX", async () => {
        const f = file.files[0],
          sep = delimiters[delimiter.value];
        check(!f || f.size <= 8 * 1024 ** 2, "Choose a smaller table.");
        const source = f
          ? unutf8(await f.arrayBuffer()).replace(/^\uFEFF/, "")
          : text.value;
        if (!here()) return;
        const data = workbook(records(source, sep));
        download(
          "MunchKit.xlsx",
          new Blob([data], {
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          }),
        );
      });
    },
    "spreadsheet xlsx",
  );
  tool(
    "Excel export",
    "Data",
    "file-spreadsheet",
    "Save a worksheet as CSV, TSV or JSON.",
    () => {
      const f = files(".xlsx"),
        sheet = field("Worksheet", []),
        mode = field("Format", ["CSV", "TSV", "JSON rows", "JSON objects"]);
      node(
        "p",
        "XLSX only. Uses stored values, including cached formula results and numeric date codes. No formulas are executed. CSV and TSV escape formula-like cells.",
      );
      let book,
        fileVersion = 0,
        serial = 0;
      const here = active();
      const run = button("Convert worksheet", async () => {
        const id = ++serial;
        out.value = "";
        if (!book) throw Error("Choose a workbook first.");
        const items = await book.sheet(sheet.selectedIndex);
        if (!here() || id !== serial) return;
        if (mode.selectedIndex < 2)
          out.value = exportTable(items, mode.selectedIndex === 0 ? "," : "\t");
        else if (mode.selectedIndex === 2)
          out.value = JSON.stringify(items, null, 2);
        else
          out.value = csv(Papa.unparse(items, { quotes: true }), "CSV to JSON");
        status(items.length + " rows · " + items[0].length + " columns");
      });
      const out = output(
        () => "worksheet." + ["csv", "tsv", "json", "json"][mode.selectedIndex],
      );
      run.disabled = true;
      sheet.oninput = mode.oninput = () => {
        serial++;
        out.value = "";
        status();
      };
      f.onchange = async () => {
        // Format changes should cancel a conversion, never the workbook read.
        const id = ++fileVersion;
        serial++;
        sheet.replaceChildren();
        out.value = "";
        run.disabled = true;
        book = null;
        status();
        try {
          if (!f.files.length) return;
          const file = selected(f)[0];
          check(file.size <= 16 * 1024 ** 2, "Use an XLSX under 16 MiB.");
          const doc = await readWorkbook(
            new Uint8Array(await file.arrayBuffer()),
          );
          if (!here() || fileVersion !== id) return;
          book = doc;
          doc.names.forEach((name, i) =>
            sheet.add(new Option(name, String(i))),
          );
          run.disabled = false;
        } catch (e) {
          if (here() && fileVersion === id) status(e.message, true);
        }
      };
    },
    "excel to csv excel to json xlsx spreadsheet",
  );
}
