import { rasterPDF } from "../reader/raster.js";

export const imageMode = "Image-only pages";

export function flattenJob(kit, alive) {
  let cancelled = false,
    doc,
    closing;
  function close() {
    if (doc) closing ??= doc.destroy().catch(() => {});
    return closing;
  }
  const job = {
    check() {
      if (cancelled || !alive()) throw Error("Rendering cancelled.");
    },
    progress(message) {
      job.check();
      kit.status(message);
    },
    cancel() {
      cancelled = true;
      try {
        job.task?.cancel();
      } finally {
        void close();
      }
    },
    async run(file) {
      if (!file?.size || file.size > 16 * 1024 ** 2)
        throw Error("Choose a nonempty PDF up to 16 MiB.");
      try {
        job.progress("Opening PDF…");
        doc = await kit.openPDF(file);
        job.check();
        if (!doc.numPages || doc.numPages > 40)
          throw Error("Choose a PDF with 1 to 40 pages.");
        const { info } = await doc.getMetadata();
        job.check();
        if (info.EncryptFilterName) throw Error("Choose an unencrypted PDF.");
        if (info.IsXFAPresent || doc.isPureXfa)
          throw Error("XFA forms cannot be rendered reliably.");
        const fields = info.IsAcroFormPresent
          ? await doc.getFieldObjects()
          : null;
        job.check();
        if (
          info.IsSignaturesPresent ||
          Object.values(fields ?? {}).some((group) =>
            group.some((f) => f.type === "signature"),
          )
        )
          throw Error("Choose a PDF without digital signature fields.");
        // An empty mask list selects the reader's fixed high-quality profile.
        // PDF.js paints visible appearances into the page canvas by default.
        // A fresh PDF contains only those page images, with rotation baked in.
        const result = await rasterPDF(doc, job, { masks: [] });
        job.check();
        return result;
      } catch (error) {
        if (cancelled || !alive()) return;
        if (error.message?.includes("masked PDF exceeds"))
          throw Error(
            "The image-only PDF exceeds 48 MiB. Split it into smaller files.",
          );
        throw error;
      } finally {
        await close();
      }
    },
    get cancelled() {
      return cancelled;
    },
  };
  return job;
}
