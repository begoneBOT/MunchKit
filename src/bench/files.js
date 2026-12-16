import { zipFiles } from "../core.js";
import { kind } from "../tag/images.js";
import { readArchive } from "./archive.js";
import { digest, hex } from "./crypto.js";

const types = {
  pdf: "application/pdf",
  zip: "application/zip",
  gz: "application/gzip",
  json: "application/json",
  csv: "text/csv",
  txt: "text/plain",
  rtf: "application/rtf",
  tsv: "text/tab-separated-values",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  avif: "image/avif",
  heic: "image/heic",
  gif: "image/gif",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  bmp: "image/bmp",
  tif: "image/tiff",
  tiff: "image/tiff",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  flac: "audio/flac",
  wav: "audio/wav",
  webm: "video/webm",
  mp4: "video/mp4",
  mov: "video/quicktime",
  avi: "video/x-msvideo",
  mkv: "video/x-matroska",
  js: "text/javascript",
  mjs: "text/javascript",
  html: "text/html",
  css: "text/css",
  xml: "application/xml",
  md: "text/markdown",
  yaml: "application/yaml",
  yml: "application/yaml",
  wasm: "application/wasm",
  doc: "application/msword",
  xls: "application/vnd.ms-excel",
  ppt: "application/vnd.ms-powerpoint",
  ics: "text/calendar",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  epub: "application/epub+zip",
  "7z": "application/x-7z-compressed",
  rar: "application/vnd.rar",
  tar: "application/x-tar",
};
for (const [ext, name] of [
  ["docx", "wordprocessingml.document"],
  ["xlsx", "spreadsheetml.sheet"],
  ["pptx", "presentationml.presentation"],
])
  types[ext] = "application/vnd.openxmlformats-officedocument." + name;
export function mime(value) {
  const term = value.toLowerCase().trim();
  const matches = Object.entries(types).filter(([ext, type]) =>
    term.includes("/") ? type === term : ext === term.split(".").at(-1),
  );
  return (
    matches.map(([ext, type]) => "." + ext + "   " + type).join("\n") ||
    "No match in the built-in list."
  );
}
export function rename(names, prefix, start, digits, mode) {
  if (/[\\/:*?"<>|\u0000-\u001f]/.test(prefix))
    throw Error("Use a simple filename prefix.");
  return names.map((name, i) => {
    const dot = name.lastIndexOf("."),
      ext = dot > 0 ? name.slice(dot) : "";
    const serial = String(start + i).padStart(digits, "0");
    const result = prefix + serial + (mode === 0 ? ext : "-" + name);
    if (result.length > 200) throw Error("Use shorter filenames.");
    return result;
  });
}
export function hexPage(bytes, offset) {
  const rows = [];
  for (let i = 0; i < bytes.length; i += 16) {
    const part = bytes.subarray(i, i + 16);
    rows.push(
      (offset + i).toString(16).padStart(8, "0") +
        "  " +
        hex(part).match(/../g).join(" ").padEnd(47) +
        "  " +
        Array.from(part, (b) =>
          b < 32 || b >= 127 ? "." : String.fromCharCode(b),
        ).join(""),
    );
  }
  return rows.join("\n");
}
export async function compareFiles(a, b, active = () => true) {
  const size = Math.min(a.size, b.size),
    chunk = 262144;
  for (let i = 0; i < size; i += chunk) {
    if (!active()) return;
    const [x, y] = await Promise.all(
      [a, b].map(
        async (f) =>
          new Uint8Array(
            await f.slice(i, Math.min(i + chunk, size)).arrayBuffer(),
          ),
      ),
    );
    for (let n = 0; n < x.length; n++) if (x[n] !== y[n]) return i + n;
  }
  return a.size === b.size ? -1 : size;
}
export function registerFiles({
  tool,
  field,
  files,
  selected,
  button,
  line,
  download,
  output,
  node,
  number,
  status,
  active,
  live,
}) {
  tool(
    "MIME lookup",
    "Files",
    "file-search",
    "Match a common extension and media type.",
    () => {
      const query = field("Filename, extension or MIME type", "text", "png"),
        out = output("mime.txt");
      live([query], () => {
        out.value = mime(query.value);
      });
      node(
        "p",
        "Based on the extension only. Use File inspector for a checksum.",
      );
    },
    "type lookup content type",
  );
  tool(
    "ZIP extractor",
    "Files",
    "folder-open",
    "List an archive and extract a selected file.",
    () => {
      const f = files(".zip,application/zip"),
        pick = field("File in archive", []),
        isHere = active();
      let archive;
      const b = button("Extract file", async () => {
        const captured = archive,
          name = pick.value;
        if (!captured || !name) throw Error("Select an archive entry.");
        const bytes = await captured.extract(name);
        if (isHere() && captured === archive)
          download(
            name.split("/").at(-1),
            new Blob([bytes], { type: "application/octet-stream" }),
          );
      });
      node(
        "p",
        "Standard UTF-8 ZIPs only. Up to 3,000 entries and 64 MiB per extracted file. Only open downloads you trust.",
      );
      let version = 0;
      live([f], async () => {
        const id = ++version;
        b.disabled = true;
        archive = null;
        pick.replaceChildren();
        if (!f.files.length) return;
        const a = readArchive(
          new Uint8Array(await selected(f)[0].arrayBuffer()),
        );
        if (!isHere() || version !== id) return;
        archive = a;
        for (const { name, size } of a.entries.values())
          pick.add(
            new Option(name + " · " + size.toLocaleString() + " B", name),
          );
        b.disabled = !a.entries.size;
        status(a.entries.size + " file(s) found.");
      });
    },
    "unzip extract archive",
  );
  tool(
    "Batch rename",
    "Files",
    "tags",
    "Rename copies and save them together in a ZIP.",
    () => {
      const f = files("", true),
        prefix = field("Prefix", "text", "Study-"),
        r = line(),
        first = field("Start at", "number", 1, r),
        pad = field("Digits", "number", 3, r),
        mode = field("Naming", [
          "Replace name, keep extension",
          "Keep original after number",
        ]);
      const preview = node("pre", "", "mk-diff"),
        isHere = active();
      function plan() {
        const items = selected(f);
        if (items.length > 1000) throw Error("Use up to 1,000 files.");
        return [
          items,
          rename(
            items.map((i) => i.name),
            prefix.value,
            number(first, 0, 9999999, true),
            number(pad, 1, 10, true),
            mode.selectedIndex,
          ),
        ];
      }
      live([f, prefix, first, pad, mode], () => {
        preview.textContent = "";
        if (!f.files.length) return;
        const [items, names] = plan();
        preview.textContent = items
          .map((v, i) => v.name + " → " + names[i])
          .join("\n");
      });
      button("Download renamed ZIP", async () => {
        const [items, names] = plan();
        const archive = await zipFiles(
          items.map(
            (v, i) =>
              new File([v], names[i], {
                type: v.type,
                lastModified: v.lastModified,
              }),
          ),
          () => {
            if (!isHere()) throw Error("Closed.");
          },
        );
        if (isHere()) download("MunchKit-renamed.zip", archive);
      });
    },
    "bulk rename sequence",
  );
  tool(
    "Hex viewer",
    "Files",
    "binary",
    "Read 512 bytes at any offset, even in a large file.",
    () => {
      const f = files(""),
        offset = field("Byte offset (decimal)", "number", 0),
        nav = line(),
        alive = active();
      // These controls follow the displayed byte range. A momentary busy
      // button would re-enable itself after the read, even at the last page.
      const previous = node("button", "Previous", "secondary", nav),
        next = node("button", "Next", "secondary", nav);
      offset.min = 0;
      const view = node("pre", "", "mk-hex");
      let rev = 0;
      const show = async () => {
        const id = ++rev,
          file = f.files[0];
        view.textContent = "";
        status();
        previous.disabled = next.disabled = true;
        if (!file) return;
        offset.max = Math.max(0, file.size - 1);
        const start = offset.valueAsNumber;
        if (
          !Number.isSafeInteger(start) ||
          start < 0 ||
          start > Math.max(0, file.size - 1)
        )
          return status("Enter an offset within this file.", true);
        const end = Math.min(start + 512, file.size);
        const bytes = new Uint8Array(
          await file.slice(start, end).arrayBuffer(),
        );
        if (!alive() || rev !== id) return;
        view.textContent = hexPage(bytes, start) || "Empty file";
        previous.disabled = start === 0;
        next.disabled = end === file.size;
        const type = start === 0 && kind(bytes);
        status(
          file.size.toLocaleString() +
            " bytes" +
            (end ? " · Offsets " + start + "–" + (end - 1) : "") +
            (type ? " · " + type : ""),
        );
      };
      const go = (by) => () => {
        offset.value = Math.max(0, offset.valueAsNumber + by);
        return offset.oninput();
      };
      previous.onclick = go(-512);
      next.onclick = go(512);
      f.addEventListener("input", () => (offset.value = 0));
      live([f, offset], show);
    },
    "hexadecimal ascii bytes viewer",
  );
  for (const duplicate of [false, true])
    tool(
      duplicate ? "Duplicate files" : "Compare files",
      "Files",
      duplicate ? "copy" : "file-diff",
      duplicate
        ? "Group matching files by size and SHA-256."
        : "Find the first differing byte in two files.",
      () => {
        const f = files("", true),
          here = active();
        let key = 0;
        button(duplicate ? "Find duplicates" : "Compare bytes", async () => {
          const items = selected(f),
            id = ++key;
          const current = () => here() && id === key;
          report.value = "";
          if (duplicate) {
            if (items.length < 2 || items.length > 500)
              throw Error("Choose 2–500 files.");
            const groups = new Map(),
              counts = new Map();
            for (const v of items)
              counts.set(v.size, (counts.get(v.size) || 0) + 1);
            for (const [i, v] of items.entries()) {
              if (!current()) return;
              if (counts.get(v.size) === 1) continue;
              status("Checking " + (i + 1) + " of " + items.length + "…");
              const hash = await digest(await v.arrayBuffer());
              if (!groups.has(hash)) groups.set(hash, []);
              groups
                .get(hash)
                .push(i + 1 + ". " + v.name + " (" + v.size + " B)");
            }
            if (!current()) return;
            report.value =
              Array.from(groups.values())
                .filter((g) => g.length > 1)
                .map((g) => g.join("\n"))
                .join("\n\n") || "No duplicates found.";
            status("Finished. Originals are unchanged.");
          } else {
            if (items.length !== 2) throw Error("Select exactly two files.");
            const index = await compareFiles(...items, current);
            if (!current()) return;
            report.value =
              items.map((f) => f.name + " · " + f.size + " B").join("\n") +
              "\n" +
              (index === -1
                ? "Identical contents."
                : "First difference at byte offset " +
                  index +
                  " (0x" +
                  index.toString(16) +
                  ").");
          }
        });
        const report = output("comparison.txt");
        f.oninput = () => {
          key++;
          report.value = "";
          status();
        };
      },
      "match compare checksum duplicates",
    );
}
