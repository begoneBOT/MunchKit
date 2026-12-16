import { verifyPack } from "./engine.js";
import * as pin from "./pin.js";
import { packLink } from "../packs.js";
import { MAX_PAGES, pageList, readPage } from "./pages.js";

export function registerOCR(kit) {
  const {
    tool,
    field,
    files,
    selected,
    line,
    node,
    button,
    status,
    download,
    output,
    onClose,
    active,
    openPDF,
    decodePhoto,
  } = kit;
  // Keep only the known, verified engine in memory until reload. All document
  // and recognition state belongs to one dialog and one worker at a time.
  let verified;
  tool(
    "Image and PDF OCR",
    "Images",
    "scan",
    "Read printed English or Hindi from photos and scans.",
    () => {
      const here = active();
      const source = files(
        "image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf",
        true,
      );
      const note = (text, parent) => node("small", text, "file-hint", parent);
      note(
        "Choose up to " +
          MAX_PAGES +
          " pictures or one PDF up to 16 MiB. Clear, upright printed text works best.",
      );
      const setup = node("div");
      setup.style.display = "grid";
      setup.style.gap = "8px";
      const local = location.protocol === "file:";
      packLink(setup, pin, "OCR");
      const pack = field(
        "Select the downloaded pack",
        "file",
        undefined,
        setup,
      );
      pack.accept = ".pack";
      note(
        (local
          ? "The link opens online. Once saved, select the pack here even when offline. "
          : "Download the pack once, then select it here. ") +
          "MunchKit verifies it locally and remembers it until you reload. Your documents stay on this device.",
        setup,
      );
      const installed = line();
      node("span", "English and Hindi pack verified.", "", installed);
      const remove = button(
        "Forget pack",
        () => {
          verified = null;
          pack.value = "";
          showPack();
        },
        installed,
        "secondary",
      );
      function showPack() {
        setup.hidden = !!verified;
        installed.hidden = !verified;
      }
      showPack();
      let checking = 0;
      pack.onchange = async () => {
        const id = ++checking;
        const file = pack.files[0];
        if (!file) return;
        status("Verifying the OCR pack…");
        try {
          const factory = await verifyPack(file);
          if (here() && checking === id) {
            verified = factory;
            showPack();
            status("Ready for local recognition.");
          }
        } catch (e) {
          if (here() && checking === id) {
            pack.value = "";
            status(e.message, true);
          }
        }
      };
      const settings = line();
      const lang = field(
        "Language",
        ["English", "Hindi", "English + Hindi"],
        undefined,
        settings,
      );
      const layout = field(
        "Layout",
        ["Single block", "Automatic page", "Scattered text"],
        undefined,
        settings,
      );
      const pdfOptions = line();
      const range = field("PDF pages", "text", "", pdfOptions);
      range.placeholder = "Blank for all or 1, 3-5";
      range.maxLength = 200;
      const password = field(
        "PDF password (optional)",
        "password",
        "",
        pdfOptions,
      );
      pdfOptions.hidden = true;
      const progress = node("progress");
      progress.setAttribute("aria-label", "Reading text");
      progress.hidden = true;
      const actions = line();
      button("Read text", recognize, actions);
      const stop = button(
        "Stop",
        () => {
          cancel();
          status("Stopped. Completed text is still available.");
        },
        actions,
        "secondary",
      );
      stop.hidden = true;
      const report = node("p");
      const out = output("recognized.txt");
      out.rows = 8;
      out.readOnly = false;
      out.setAttribute("aria-label", "Recognized text, editable");
      const raw = button(
        "Save original OCR JSON",
        () => {
          if (!results.length) throw Error("Read a page first.");
          download(
            "recognized.json",
            new Blob([JSON.stringify(results, null, 2)], {
              type: "application/json",
            }),
          );
        },
        actions,
        "secondary",
      );
      raw.hidden = true;
      note(
        "Check names and numbers before using them. Edit the text before copying or saving it. JSON contains the original readings and Tesseract confidence estimates.",
      );
      const controls = [source, pack, remove, lang, layout, range, password];
      let results = [],
        job;
      const isPDF = (f) =>
        f?.type === "application/pdf" || /\.pdf$/i.test(f?.name || "");
      function reset() {
        out.value = "";
        report.textContent = "";
        raw.hidden = true;
        results = [];
      }
      source.onchange = () => {
        reset();
        status();
        password.value = "";
        range.value = "";
        pdfOptions.hidden = ![...source.files].some(isPDF);
      };
      function busy(value) {
        controls.forEach((control) => (control.disabled = value));
        stop.hidden = progress.hidden = !value;
        out.readOnly = value;
      }
      function cancel() {
        if (!job) return;
        const last = job;
        job = null;
        last.engine?.stop();
        last.paint?.cancel();
        busy(false);
      }
      onClose(() => {
        checking++;
        cancel();
        reset();
        password.value = "";
      });
      async function recognize() {
        if (!verified) throw Error("Select the downloaded OCR pack first.");
        const input = selected(source);
        const isDocument = input.some(isPDF);
        if ((isDocument && input.length !== 1) || input.length > MAX_PAGES)
          throw Error("Choose one PDF or up to " + MAX_PAGES + " pictures.");
        reset();
        progress.removeAttribute("value");
        busy(true);
        const task = (job = {
          check() {
            if (!here() || job !== task) throw Error("Stopped.");
          },
        });
        try {
          let list;
          if (isDocument) {
            status("Preparing PDF…");
            task.pdf = await openPDF(input[0], password.value || undefined);
            task.check();
            list = pageList(range.value, task.pdf.numPages);
          } else list = input.map((_, i) => i + 1);
          status("Starting local recognition…");
          progress.max = list.length;
          let done = 0;
          const language = ["eng", "hin", "eng+hin"][lang.selectedIndex];
          task.engine = verified(
            language,
            [6, 3, 11][layout.selectedIndex],
            (n) => {
              if (here() && task === job)
                progress.value = done + Math.max(0, Math.min(0.99, n / 100));
            },
          );
          await task.engine.init();
          task.check();
          for (const num of list) {
            const origin = isDocument ? "Page " + num : "Image " + num;
            status(
              "Reading " +
                origin.toLowerCase() +
                " · " +
                (done + 1) +
                " of " +
                list.length,
            );
            const raster = await readPage(
              task,
              isDocument ? input[0] : input[num - 1],
              num,
              decodePhoto,
            );
            task.check();
            const { text, confidence } = await task.engine.recognize(raster);
            task.check();
            results.push({ source: origin, language, text, confidence });
            if (text)
              out.value +=
                (out.value ? "\n\n" : "") +
                (list.length > 1 ? origin + "\n" : "") +
                text;
            progress.value = ++done;
            raw.hidden = false;
            report.textContent = results
              .map(
                (r) =>
                  r.source +
                  " · " +
                  (r.text ? r.confidence + "/100" : "No text"),
              )
              .join("   /   ");
          }
          status(
            out.value
              ? "Recognition complete. Check the text below."
              : "No text found. Try another layout or a clearer scan.",
            !out.value,
          );
        } catch (e) {
          if (task === job && here()) throw e;
        } finally {
          if (job === task) cancel();
          await task.pdf?.destroy().catch(() => {});
        }
      }
    },
    "ocr image to text photo scan extract words hindi devanagari english jpg png pdf to text scanned document recognition",
  );
}
