import { kind } from "./tag/images.js";

// Only peek at signatures. Full decoding and validation stay with the chosen tool.
export async function suggest(files) {
  const bytes = files.reduce((sum, f) => sum + f.size, 0);
  if (!files.length) throw Error("Choose a file.");
  const single = files.length === 1;
  const names = [];
  if (bytes > 120 * 1024 ** 2) {
    if (single)
      return {
        bytes,
        label: "Above 120 MiB · basic details only",
        names: ["MunchTag"],
      };
    throw Error("Choose up to 120 MiB in total.");
  }
  const types = [];
  // Bound parallel reads even if the user drops a large collection of tiny files.
  for (let start = 0; start < files.length; start += 16) {
    const batch = files.slice(start, start + 16);
    types.push(
      ...(await Promise.all(
        batch.map(async (f) =>
          kind(new Uint8Array(await f.slice(0, 12).arrayBuffer())),
        ),
      )),
    );
  }
  const every = (allowed, ext) =>
    types.every((t, i) => allowed.includes(t) && ext.test(files[i].name));
  if (every(["PDF"], /\.pdf$/i))
    names.push(
      ...(single ? ["Extract PDF pages", "Rotate PDF"] : ["Merge PDFs"]),
    );
  if (every(["JPEG", "PNG", "WebP"], /\.(jpe?g|png|webp)$/i)) {
    if (single)
      names.push(
        "Image compressor",
        "Image resizer",
        "Image converter",
        "Social crop",
        "Rotate photo",
        "Photo editor",
        "Watermark",
      );
    if (!types.includes("WebP")) names.push("Photos to PDF");
  }
  if (single) {
    if (!types[0] && /\.(csv|json|txt)$/i.test(files[0].name))
      names.push("CSV studio");
    names.push("MunchTag", "File inspector");
  }
  names.push("Zip files");
  return {
    names,
    label: single ? types[0] || "File" : files.length + " files",
    bytes,
  };
}

export function mountRouter(dialog, launch) {
  const pick = document.querySelector("#pick-files"),
    panel = document.querySelector("#routes");
  let revision = 0;
  function clear() {
    revision++;
    panel.hidden = true;
    panel.replaceChildren();
    document.body.classList.remove("file-hover");
  }
  const button = (label, fn) => {
    const b = document.createElement("button");
    b.textContent = label;
    b.onclick = fn;
    panel.append(b);
    return b;
  };
  async function select(input) {
    const files = Array.from(input);
    if (!files.length || dialog.open) return;
    clear();
    const token = revision;
    panel.hidden = false;
    const line = document.createElement("strong");
    line.textContent = "Reading file headers…";
    panel.append(line);
    button("Clear", () => {
      clear();
      pick.focus();
    });
    try {
      const result = await suggest(files);
      if (token !== revision || dialog.open) return;
      line.textContent =
        (files.length === 1 ? files[0].name + " · " : "") +
        result.label +
        " · " +
        result.bytes.toLocaleString() +
        " bytes";
      for (const title of result.names) {
        button(title, () => {
          try {
            const transfer = new DataTransfer();
            files.forEach((f) => transfer.items.add(f));
            launch(title, transfer);
          } catch {
            line.textContent = "Open the tool below and use its file picker.";
          }
        });
      }
    } catch (error) {
      if (token === revision) line.textContent = error.message;
    }
  }
  pick.onclick = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.onchange = () => select(input.files);
    input.click();
  };
  const fileDrag = (e) =>
    !dialog.open && Array.from(e.dataTransfer?.types || []).includes("Files");
  window.addEventListener("dragover", (e) => {
    if (fileDrag(e)) {
      e.preventDefault();
      document.body.classList.add("file-hover");
    }
  });
  window.addEventListener("dragleave", (e) => {
    if (!e.relatedTarget) document.body.classList.remove("file-hover");
  });
  window.addEventListener("drop", (e) => {
    document.body.classList.remove("file-hover");
    if (!dialog.open && e.dataTransfer?.files?.length) {
      e.preventDefault();
      select(e.dataTransfer.files);
    }
  });
  window.addEventListener("pagehide", clear);
  return clear;
}
