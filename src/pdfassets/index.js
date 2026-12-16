import { strToU8, zipSync } from "fflate";
import { assert, MiB } from "./common.js";
import { mountAnnotations } from "./annotations.js";
import { imageAssets } from "./images.js";
import { properties } from "./properties.js";

function controls(kit) {
  const { files, node, status, selected, button, work, download, onClose } =
    kit;
  const active = kit.active(),
    input = files("application/pdf,.pdf");
  let closed = false;
  function alive() {
    return !closed && active();
  }
  const job = {
    check() {
      if (!alive()) throw Error("Closed.");
    },
    progress(s) {
      this.check();
      status(s);
    },
  };
  const pick = () => {
    const [file] = selected(input);
    assert(file.size && file.size <= 16 * MiB, "Choose a PDF up to 16 MiB.");
    return file;
  };
  const controller = {
    alive,
    pick,
    job,
    busy: false,
    reset() {},
    note: (s) => node("p", s),
    async bytes() {
      const bytes = new Uint8Array(await pick().arrayBuffer());
      job.check();
      return bytes;
    },
    save(name, data) {
      job.check();
      download(
        "MunchKit-" + name + ".pdf",
        new Blob([data], { type: "application/pdf" }),
      );
      status("PDF ready.");
    },
    act(label, run, parent, css) {
      return button(
        label,
        async () => {
          if (controller.busy) return;
          controller.busy = true;
          const enabled = [
            ...work.querySelectorAll(
              "input:enabled,select:enabled,button:enabled,textarea:enabled",
            ),
          ];
          enabled.forEach((el) => (el.disabled = true));
          try {
            await run();
          } finally {
            controller.busy = false;
            enabled.forEach((el) => (el.disabled = false));
          }
        },
        parent,
        css,
      );
    },
  };
  input.onchange = () => {
    controller.reset();
    status();
  };
  onClose(() => {
    closed = true;
    job.task?.cancel();
    controller.reset();
  });
  return controller;
}

function assets(kit) {
  const { node, field, download, status } = kit;
  const controller = controls(kit),
    { job, act, note } = controller;
  const range = field("Pages (blank for all)", "text", "");
  range.maxLength = 4096;
  range.placeholder = "1, 3-5";
  note(
    "Finds distinct image resources on selected pages, including nested forms. Shared resources may include unused images. Inline images, vector art and page layouts are excluded.",
  );
  note(
    "Original JPEG streams or lossless PNGs rebuilt from supported RGB and grayscale samples. Use trusted, unencrypted PDFs up to 16 MiB.",
  );
  let files = [];
  act("Find images", async () => {
    controller.reset();
    job.progress("Reading image resources…");
    const results = await imageAssets(
      await controller.bytes(),
      range.value,
      job.check,
    );
    job.check();
    files = results.filter((r) => r.data);
    report.value = results
      .map((item) =>
        [
          item.name || "Image " + item.id,
          (item.w || "?") + " × " + (item.h || "?") + " px",
          "Pages " + item.pages.join(", "),
          item.note,
        ].join(" • "),
      )
      .join("\n\n");
    files.forEach(({ name, w, h }, i) =>
      choice.add(new Option(name + " • " + w + " × " + h, String(i))),
    );
    panel.hidden = !files.length;
    status(
      results.length
        ? files.length +
            " available • " +
            (results.length - files.length) +
            " skipped."
        : "No image resources found in this selection.",
    );
  });
  const report = field("Image report", "area", "");
  report.readOnly = true;
  const panel = node("div", "", "assets-editor");
  const choice = field("Image", [], undefined, panel);
  const buttons = node("div", "", "line", panel);
  act(
    "Download image",
    () => {
      const selected = files[choice.selectedIndex];
      assert(selected, "Find an image first.");
      download(
        selected.name,
        new Blob([selected.data], {
          type: selected.name.endsWith(".jpg") ? "image/jpeg" : "image/png",
        }),
      );
    },
    buttons,
    "secondary",
  );
  act(
    "Download all as ZIP",
    () => {
      const archive = { "report.txt": strToU8(report.value) };
      files.forEach((f) => (archive[f.name] = f.data));
      download(
        "MunchKit-images.zip",
        new Blob([zipSync(archive, { level: 0 })], { type: "application/zip" }),
      );
    },
    buttons,
  );
  controller.reset = () => {
    panel.hidden = true;
    choice.replaceChildren();
    files = [];
    report.value = "";
  };
  range.oninput = () => {
    controller.reset();
    status();
  };
  controller.reset();
}

function documentProperties(kit) {
  const controller = controls(kit),
    { act, job, note } = controller;
  const { field, node, status } = kit;
  note(
    "Edit a copy of a trusted, unsigned PDF up to 16 MiB. Changed standard fields also update XMP. Custom text fields update only the PDF document information dictionary.",
  );
  act("Read properties", async () => {
    controller.reset();
    job.progress("Loading document properties…");
    const result = await properties(await controller.bytes());
    job.check();
    const list = [];
    for (const [key, label] of result.fields) {
      const value = result.values.get(key);
      const long =
        value.length > 180 || /[\n\r]/.test(value) || key === "Subject";
      const input = field(label, long ? "area" : "text", value, panel);
      if (long) input.rows = 3;
      if (key === "CreationDate" || key === "ModDate")
        input.placeholder = "2026-05-18T13:30:00Z";
      input.maxLength = 16384;
      list.push([key, input, input.value]);
    }
    const row = node("div", "", "line", panel);
    act(
      "Reset edits",
      () => {
        for (const [, input, value] of list) input.value = value;
      },
      row,
      "secondary",
    );
    act(
      "Download updated PDF",
      async () => {
        const changes = new Map();
        for (const [key, input, value] of list)
          if (input.value !== value) changes.set(key, input.value);
        controller.save("properties", await result.save(changes));
      },
      row,
    );
    panel.hidden = false;
    status("Loaded " + list.length + " properties.");
  });
  note(
    "Clear a field to remove its current value. This does not sanitize the file or remove past revisions. Dates use UTC, for example 2026-05-18T13:30:00Z.",
  );
  const panel = node("div", "", "assets-editor");
  controller.reset = () => {
    panel.replaceChildren();
    panel.hidden = true;
  };
  controller.reset();
}

export function registerPDFAssets(kit) {
  kit.tool(
    "Extract PDF images",
    "PDF",
    "file-image",
    "Save embedded photos and graphics.",
    () => assets(kit),
    "extract embedded jpg png image assets",
  );
  kit.tool(
    "Annotate PDF",
    "PDF",
    "file-pen-line",
    "Add highlights, outlines, sticky notes and text.",
    () => mountAnnotations(kit, controls(kit)),
    "pdf editor add text highlight comment mark up note write",
  );
  kit.tool(
    "PDF properties",
    "PDF",
    "file-search",
    "Change document details, dates and custom fields.",
    () => documentProperties(kit),
    "pdf metadata document information creator producer title author keywords xmp",
  );
}
