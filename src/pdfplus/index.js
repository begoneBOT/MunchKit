import { flattenJob, imageMode } from "./flatten.js";
const cards = [
  [
    "organize",
    "Organize PDF",
    "layers",
    "Delete, repeat, reverse or rearrange pages.",
    "remove reorder duplicate odd even",
  ],
  [
    "split",
    "Split PDF to ZIP",
    "file-archive",
    "Save each page or group as its own PDF.",
    "extract ranges",
  ],
  [
    "interleave",
    "Interleave PDFs",
    "copy",
    "Alternate pages from two files.",
    "duplex scan collate",
  ],
  [
    "stamp",
    "PDF stamps",
    "stamp",
    "Add page numbers, dates, headers or footers.",
    "bates number date stamp",
  ],
  [
    "watermark",
    "Watermark PDF",
    "type",
    "Overlay translucent text on selected pages.",
    "draft",
  ],
  [
    "crop",
    "Crop PDF",
    "scan",
    "Adjust the visible edges on selected pages.",
    "trim",
  ],
  [
    "resize",
    "Resize PDF",
    "scaling",
    "Fit pages to paper or add margins.",
    "margin scale letter a4",
  ],
  [
    "nup",
    "N-up PDF",
    "layout-grid",
    "Arrange several pages on each sheet.",
    "grid handouts nup",
  ],
  [
    "booklet",
    "PDF booklet",
    "notebook-pen",
    "Pair pages for double-sided folding.",
    "imposition print",
  ],
  [
    "inspect",
    "Inspect PDFs",
    "file-search",
    "Check page counts, sizes, fonts and structure.",
    "version page counter size analyzer color spaces attachments",
  ],
  [
    "text",
    "Text to PDF",
    "file-plus",
    "Wrap and paginate plain text.",
    "txt notes",
  ],
  [
    "flatten",
    "Flatten PDF forms",
    "file-output",
    "Flatten fields or render all pages as images.",
    "acroform flatten annotations markup rasterize image only",
  ],
];

export function registerPDF(kit) {
  const {
    tool,
    work,
    files,
    field,
    line,
    node,
    number,
    button,
    selected,
    status,
    download,
    active,
    output,
  } = kit;
  for (const [action, title, icon, summary, aliases] of cards) {
    tool(
      title,
      "PDF",
      icon,
      summary,
      () => {
        const alive = active(),
          multi = ["inspect", "interleave"].includes(action);
        const picker =
          action === "text" ? null : files("application/pdf,.pdf", multi);
        const note = (text) => node("p", text);
        const values = {};
        function control(key, label, type, value, parent) {
          const el = field(label, type, value, parent);
          values[key] = () => el.value;
          return el;
        }
        function numeric(key, label, value, min, max, parent) {
          const el = control(key, label, "number", value, parent);
          el.min = min;
          el.max = max;
          values[key] = () => number(el, min, max, true);
          return el;
        }
        function short(key, label, value = "", parent) {
          const el = control(key, label, "text", value, parent);
          el.maxLength = 120;
          return el;
        }
        function range() {
          const el = control("range", "Pages (blank for all)", "text", "");
          el.placeholder = "1, 3-5";
          return el;
        }
        function show(el, visible) {
          el.parentElement.hidden = !visible;
          el.parentElement.style.display = visible ? "" : "none";
          el.disabled = !visible;
          if (!visible && el.type === "number")
            el.value = el.defaultValue || el.min;
        }
        const paper = () => control("paper", "Paper", ["Letter", "A4"]);
        const margin = () =>
          numeric("margin", "Margin and gap (pt)", 18, 0, 240);
        if (action === "organize") {
          const mode = control("mode", "Action", [
            "Reorder",
            "Delete",
            "Duplicate",
            "Reverse",
            "Odd",
            "Even",
          ]);
          const list = control("range", "Page list", "text", "");
          list.placeholder = "3, 1-2, 1";
          const copies = numeric(
            "copies",
            "Extra copies per chosen page",
            1,
            1,
            50,
          );
          const explanation = note("");
          mode.onchange = () => {
            show(list, mode.selectedIndex < 3);
            show(copies, mode.value === "Duplicate");
            explanation.textContent = [
              "The result contains only the pages in your list, in that order.",
              "Remove listed pages from the visible sequence. Never use this for redaction.",
              "Insert copies directly after each listed page.",
              "Start with the last page and end with the first.",
              "Keep pages 1, 3, 5 and so on.",
              "Keep pages 2, 4, 6 and so on.",
            ][mode.selectedIndex];
          };
          mode.onchange();
        }
        if (action === "split") {
          const chunk = numeric("chunk", "Pages per PDF", 1, 1, 1000);
          const groups = control(
            "groups",
            "Custom groups (optional)",
            "text",
            "",
          );
          groups.placeholder = "1-3 | 4, 6 | 5";
          groups.oninput = () => show(chunk, !groups.value.trim());
          note(
            "Separate custom groups with | to override the page count. Up to 150 PDFs and 80 MiB per ZIP.",
          );
        }
        if (action === "interleave") {
          const first = control("first", "Start with", [
            "First selected file",
            "Second selected file",
          ]);
          const flip = control("flip", "Other file", [
            "In order",
            "Reverse page order",
          ]);
          values.reverse = () => flip.selectedIndex === 1;
          const order = note(
            "Choose two files. Remaining pages follow the alternating pairs.",
          );
          first.onchange = picker.onchange = () => {
            order.textContent =
              picker.files.length === 2
                ? "Order • " +
                  [...picker.files]
                    .map((_, i) => picker.files[i ^ first.selectedIndex].name)
                    .join(" then ")
                : "Choose two files. Remaining pages follow the alternating pairs.";
          };
        }
        if (action === "stamp" || action === "watermark") {
          const mark = action === "watermark";
          const presets = ["Page numbers", "Bates numbers", "Date", "Custom"];
          const mode = mark ? null : field("Preset", presets);
          const text = short(
            "text",
            "Label",
            mark ? "DRAFT" : "{page} / {total}",
          );
          if (mode)
            mode.onchange = () => {
              const date = new Date();
              text.value = [
                "{page} / {total}",
                "DOC-{n}",
                new Date(+date - date.getTimezoneOffset() * 60000)
                  .toISOString()
                  .slice(0, 10),
                "",
              ][mode.selectedIndex];
            };
          if (!mark) {
            note(
              "{page} is the original page number. {total} counts all pages. {n} counts selected pages from your starting number.",
            );
            let row = line();
            control("edge", "Position", ["Footer", "Header"], undefined, row);
            control(
              "align",
              "Alignment",
              ["Center", "Left", "Right"],
              undefined,
              row,
            );
            row = line();
            numeric("start", "Start {n} at", 1, 0, 999999999, row);
            numeric("digits", "Minimum digits for {n}", 6, 1, 12, row);
          } else {
            const row = line();
            numeric("angle", "Angle (°)", 30, -90, 90, row);
            numeric("opacity", "Opacity (%)", 25, 1, 100, row);
          }
          const row = line();
          numeric("size", "Size (pt)", mark ? 56 : 11, 6, 180, row);
          control("color", "Color", "color", "#34343c", row);
          range();
          note(
            "Use Western European text. Labels print over existing content.",
          );
        }
        if (action === "crop") {
          for (const keys of [
            ["top", "bottom"],
            ["left", "right"],
          ]) {
            const row = line();
            for (const key of keys)
              numeric(
                key,
                key[0].toUpperCase() + key.slice(1) + " (pt)",
                18,
                0,
                3000,
                row,
              );
          }
          range();
          note(
            "72 points equal an inch on standard pages. Cropping only hides content. Never use it for redaction.",
          );
        }
        if (["resize", "nup", "booklet"].includes(action)) {
          if (action === "resize") {
            const choice = control("paper", "Paper", [
              "Original",
              "Letter",
              "A4",
              "Custom",
            ]);
            const row = line();
            const w = numeric("width", "Width (pt)", 612, 72, 3600, row);
            const h = numeric("height", "Height (pt)", 792, 72, 3600, row);
            choice.onchange = () => {
              const custom = choice.value === "Custom";
              row.hidden = !custom;
              row.style.display = custom ? "" : "none";
              if (!custom) {
                w.value = 612;
                h.value = 792;
              }
            };
            choice.onchange();
            note(
              "Original expands the sheet by the margin. Other sizes scale the content to fit. 72 points equal one inch.",
            );
          } else paper();
          if (action === "nup") {
            const per = field("Pages per sheet", ["2", "4", "6", "9"]);
            values.per = () => Number(per.value);
          }
          if (action === "booklet")
            note(
              "Print landscape at actual size, double-sided, flipping on the short edge. Blank pages fill the last group of four.",
            );
          margin();
          note(
            "Use static documents. Annotations, links and interactive fields are omitted.",
          );
        }
        if (action === "text") {
          const text = control("text", "Plain text", "area", "");
          text.maxLength = 100000;
          const row = line();
          control(
            "font",
            "Typeface",
            ["Helvetica", "Times-Roman", "Courier"],
            undefined,
            row,
          );
          numeric("size", "Size (pt)", 12, 6, 48, row);
          paper();
          note(
            "Western European characters • Up to 100,000 characters and 250 pages.",
          );
        }
        if (action === "inspect")
          note(
            "Select up to 20 PDFs. Reports list detected resources and stored streams. Inline graphics and colors specified in drawing commands may be absent.",
          );
        let rendering, stop;
        if (action === "flatten") {
          const mode = control("mode", "Flatten mode", [
            "Form fields only",
            imageMode,
          ]);
          const explanation = note("");
          const limits = note("");
          mode.onchange = () => {
            const images = mode.value === imageMode;
            explanation.textContent = images
              ? "All pages become JPEG images. Visible markup and common field appearances are painted into the page. Popup notes, links, interactivity and selectable text are lost. Missing fonts or unusual widgets may change the result. Check every page."
              : "Save a copy of filled standard forms. Check every value afterward. Other annotations remain editable.";
            limits.textContent = images
              ? "Trusted, unsigned, unencrypted PDFs up to 16 MiB and 40 pages. Up to 144 dpi and 48 MiB output. XFA forms are unsupported."
              : "Use trusted, unencrypted PDFs up to 32 MiB and 1,000 pages. Digital signature fields and XFA forms are unsupported.";
          };
          mode.onchange();
          kit.onClose(() => rendering?.cancel());
        } else if (picker)
          note(
            "Use trusted, unencrypted PDFs up to 32 MiB and 1,000 pages total." +
              (action === "inspect"
                ? ""
                : " Changes may invalidate signatures or affect forms."),
          );
        let report;
        const zip = action === "split";
        button(
          action === "inspect"
            ? "Inspect files"
            : zip
              ? "Download ZIP"
              : "Download PDF",
          async () => {
            if (report) report.value = "";
            const input = picker ? selected(picker) : [];
            const options = { action };
            for (const [key, get] of Object.entries(values))
              options[key] = get();
            if (options.first === "Second selected file") input.reverse();
            status("Preparing " + (multi ? "files" : "PDF") + "…");
            const controls = [
              ...work.querySelectorAll(
                "input:enabled,select:enabled,textarea:enabled",
              ),
            ];
            controls.forEach((el) => (el.disabled = true));
            try {
              if (action === "flatten" && options.mode === imageMode) {
                rendering = flattenJob(kit, alive);
                stop.hidden = false;
                const result = await rendering.run(input[0]);
                if (!alive() || rendering.cancelled || !result) return;
                download("MunchKit-image-only.pdf", result.blob);
                status(
                  "Image-only PDF ready · " +
                    result.dpi +
                    " dpi minimum · Check every page.",
                );
                return;
              }
              const { produce } = await import("./engine.js");
              const result = await produce(input, options, () => {
                if (!alive()) throw Error("Closed.");
              });
              if (!alive()) return;
              if (report) report.value = result;
              else
                download(
                  "MunchKit-" + action + (zip ? ".zip" : ".pdf"),
                  new Blob([result], {
                    type: zip ? "application/zip" : "application/pdf",
                  }),
                );
              status(
                report ? "Report ready." : zip ? "ZIP ready." : "PDF ready.",
              );
            } finally {
              if (stop) stop.hidden = true;
              rendering = undefined;
              controls.forEach((el) => (el.disabled = false));
            }
          },
        );
        if (action === "flatten") {
          stop = button(
            "Cancel rendering",
            () => {
              rendering?.cancel();
              status("Rendering cancelled.");
            },
            work,
            "secondary",
          );
          stop.hidden = true;
        }
        if (action === "inspect") {
          report = output("MunchKit-PDF-report.txt");
          picker.onchange = () => {
            report.value = "";
          };
        }
      },
      aliases,
    );
  }
}
