import { el } from "../study/dom.js";
import { inspect } from "./inspect.js";
const fields = [
  ["title", "Document title"],
  ["author", "Author"],
  ["role", "Author title"],
  ["description", "Description", "area"],
  ["writer", "Description writer"],
  ["keywords", "Keywords"],
  ["rating", "Rating", "rating"],
  ["marked", "Copyright status", "select"],
  ["notice", "Copyright notice", "area"],
  ["url", "Copyright info URL"],
  ["credit", "Credit"],
  ["source", "Source"],
  ["city", "City"],
  ["region", "State or province"],
  ["country", "Country"],
];
const mime = {
  JPEG: "image/jpeg",
  PNG: "image/png",
  WebP: "image/webp",
  PDF: "application/pdf",
  XMP: "application/rdf+xml",
};
const suffix = {
  JPEG: "jpg",
  PNG: "png",
  WebP: "webp",
  PDF: "pdf",
  XMP: "xmp",
};
function action(parent, name, fn, style = "secondary") {
  const b = el(parent, "button", name, style);
  b.type = "button";
  b.onclick = fn;
  return b;
}
function facts(panel, sections) {
  let displayed = 0;
  for (const [name, values] of Object.entries(sections)) {
    if (!values || !Object.keys(values).length) continue;
    displayed++;
    el(panel, "h4", name);
    const table = el(panel, "dl");
    for (const [k, v] of Object.entries(values)) {
      el(table, "dt", k);
      el(table, "dd", String(v));
    }
  }
  if (!displayed) el(panel, "p", "No readable tags in this section.");
}
export function mountTag(host, download) {
  let generation = 0,
    preview,
    dirty = false;
  const root = el(host, "section", "", "tag-editor");
  const select = el(root, "div", "", "tag-select");
  const prompt = el(select, "div");
  el(prompt, "h3", "Inspect a file");
  el(
    prompt,
    "p",
    "Drop a file here or choose one. Everything stays on this device.",
  );
  const picker = el(select, "input");
  picker.type = "file";
  picker.setAttribute("aria-label", "Choose a file");
  const choose = action(select, "Choose file", () => picker.click());
  const notice = el(root, "div", "", "tag-status");
  notice.setAttribute("role", "status");
  const main = el(root, "div", "", "tag-main");
  const guidance = el(
    root,
    "p",
    "Embed credits in a JPEG, PNG, WebP or standard PDF copy. For other files, save an XMP sidecar. Metadata alone cannot prove authorship.",
  );
  const clean = () => {
    generation++;
    if (preview) URL.revokeObjectURL(preview);
    preview = null;
    main.replaceChildren();
  };
  picker.onchange = async () => {
    const file = picker.files?.[0];
    if (!file) return;
    picker.value = "";
    if (
      dirty &&
      !window.confirm("Discard the current edits and open a different file?")
    )
      return;
    clean();
    dirty = false;
    const id = generation;
    choose.textContent = "Change file";
    guidance.hidden = true;
    notice.textContent = "Reading file…";
    try {
      const data = await inspect(file);
      if (id !== generation) return;
      notice.textContent = "";
      show(file, data, id);
    } catch {
      if (id === generation)
        notice.textContent =
          "Could not open this file. Choose a different file.";
    }
  };
  function show(file, data, id) {
    const rail = el(main, "aside");
    const { format, details, allow } = data;
    const art = el(rail, "div", "", "tag-art");
    el(art, "strong", format === "Other" ? "FILE" : format);
    if (
      ["JPEG", "PNG", "WebP", "GIF"].includes(format) &&
      file.size <= 120 * 1024 ** 2 &&
      details.Embedded.Width * details.Embedded.Height <= 40000000
    ) {
      preview = URL.createObjectURL(file);
      const img = el(art, "img");
      img.alt = "File preview";
      img.onload = () => {
        if (img.previousElementSibling)
          img.previousElementSibling.hidden = true;
      };
      img.onerror = () => img.remove();
      img.src = preview;
    }
    el(rail, "b", file.name, "tag-filename");
    el(rail, "small", file.size.toLocaleString() + " bytes");
    const menu = el(rail, "div", "", "tag-menu");
    const content = el(main, "div", "", "tag-body");
    const panels = [],
      tabs = [],
      values = { ...data.fields },
      resetters = [];
    function activate(index) {
      panels.forEach((p, n) => {
        p.hidden = index !== n;
        tabs[n].setAttribute("aria-pressed", String(index === n));
      });
    }
    for (const name of [
      "Basic",
      "Rights & origin",
      "File details",
      "Camera & GPS",
      "Raw data",
    ]) {
      const index = panels.length;
      const tab = action(menu, name, () => activate(index), "tag-tab");
      tabs.push(tab);
      const panel = el(content, "section", "", "tag-panel");
      panels.push(panel);
      el(panel, "h3", name);
    }
    const [basic, rights, info, camera, raw] = panels;
    el(basic, "p", "Separate authors and keywords with commas or semicolons.");
    el(rights, "p", "Use credits and rights information you can verify.");
    function changed() {
      dirty = true;
      notice.textContent = "";
      message.textContent = "";
    }
    for (const [key, label, kind] of fields) {
      const panel = [
        "marked",
        "notice",
        "url",
        "credit",
        "source",
        "city",
        "region",
        "country",
      ].includes(key)
        ? rights
        : basic;
      if (kind === "rating") {
        const group = el(panel, "div", "", "tag-rating");
        el(group, "span", label);
        const stars = el(group, "div");
        const buttons = [];
        function set(v) {
          values.rating = v;
          buttons.forEach((b, i) => {
            b.setAttribute("aria-pressed", String(i + 1 === Number(v)));
            b.classList.toggle("on", i < Number(v));
          });
        }
        for (let i = 1; i <= 5; i++) {
          const star = action(
            stars,
            "★",
            () => {
              set(String(i));
              changed();
            },
            "tag-star",
          );
          star.setAttribute("aria-label", i + " star" + (i === 1 ? "" : "s"));
          buttons.push(star);
        }
        action(
          stars,
          "Clear",
          () => {
            set("");
            changed();
          },
          "tag-link",
        );
        resetters.push(() => set(data.fields.rating || ""));
        continue;
      }
      const wrap = el(panel, "label", label);
      const input = el(
        wrap,
        kind === "select" ? "select" : kind === "area" ? "textarea" : "input",
      );
      if (kind === "area") input.rows = 3;
      if (kind === "select") {
        for (const [name, value] of [
          ["Unknown", ""],
          ["Copyrighted", "True"],
          ["Public domain", "False"],
        ])
          input.add(new Option(name, value));
      } else {
        input.maxLength = kind === "area" ? 16384 : 4096;
        input.autocomplete = "off";
      }
      if (key === "url") input.placeholder = "https://";
      input.oninput = () => {
        values[key] = input.value;
        changed();
      };
      resetters.push(() => {
        input.value = values[key] = data.fields[key] || "";
      });
    }
    const message = el(content, "small");
    function reset() {
      resetters.forEach((fn) => fn());
      dirty = false;
      notice.textContent = "";
      message.textContent = "";
    }
    reset();
    facts(info, {
      File: details.File,
      Embedded: details.Embedded,
      IPTC: details.IPTC,
    });
    facts(camera, { Camera: details.Camera, GPS: details.GPS });
    el(
      raw,
      "p",
      "Original values. Location and device information may be private.",
    );
    const report = JSON.stringify(details, null, 2);
    el(raw, "pre", report);
    if (data.original) el(raw, "pre", data.original);
    action(raw, "Download report", () =>
      download(
        file.name + ".metadata.json",
        new Blob([report], { type: "application/json" }),
      ),
    );
    const foot = el(content, "footer", "", "tag-footer");
    el(
      foot,
      "p",
      data.reason ||
        (format === "PDF"
          ? "Updates PDF properties and XMP. Keep the original, especially for signed documents."
          : "Edits XMP on a copy. Other tags, including older credits and GPS, may remain."),
    );
    const bar = el(foot, "div", "", "tag-actions");
    action(
      bar,
      "Reset",
      () => {
        if (!dirty || window.confirm("Discard your edits?")) reset();
      },
      "tag-link",
    );
    foot.append(message);
    message.setAttribute("role", "status");
    const save = (sidecar) => async () => {
      message.textContent = "Preparing file…";
      const snapshot = { ...values };
      try {
        if (
          snapshot.url &&
          snapshot.url !== data.fields.url &&
          !/^https?:\/\/[^\s]+$/i.test(snapshot.url.trim())
        )
          throw Error("Enter an http or https address for the rights page.");
        const bytes = await data.exportFile(snapshot, sidecar);
        if (id !== generation) return;
        const base = file.name.replace(/\.[^.]+$/, "") || "file";
        const name = sidecar
          ? file.name + ".xmp"
          : base + "-tagged." + suffix[format];
        const saved = await download(
          name,
          new Blob([bytes], { type: sidecar ? mime.XMP : mime[format] }),
        );
        if (saved === false || id !== generation) return;
        if (JSON.stringify(snapshot) === JSON.stringify(values)) dirty = false;
        message.textContent = sidecar
          ? "Keep " + name + " beside the original file."
          : "Verified the saved XMP in " + name + ".";
      } catch (e) {
        if (id === generation)
          message.textContent = e.message || "Could not export this file.";
      }
    };
    action(bar, "Download XMP", save(true), allow ? "secondary" : "primary");
    if (allow) action(bar, "Download copy", save(false), "primary");
    activate(0);
  }
  return clean;
}
