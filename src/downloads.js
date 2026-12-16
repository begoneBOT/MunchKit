import { zipFiles } from "./core.js";

// macOS Firefox can encode and display a WebP, yet discard both trusted
// and automatic .webp blob links. Keep the image intact inside a ZIP.
export function needsWebPZip(agent = globalThis.navigator?.userAgent || "") {
  return /\bMacintosh\b/.test(agent) && /\bFirefox\//.test(agent);
}

// One visible user-activated link per surface. Some browsers suppress a
// synthetic click after a long conversion, particularly the next download in
// a batch. Keep the same bytes reachable without repeating the operation.
export function saveTarget(link, archiveWebP = needsWebPZip()) {
  let url,
    revision = 0;
  // Browsers do not report if a download was blocked. Offer help during a
  // burst without claiming it failed, delaying a click or resending a file.
  const recent = [];
  link.addEventListener("click", () => {
    if (!url) return;
    const now = performance.now();
    while (recent.length && recent[0] < now - 1100) recent.shift();
    recent.push(now);
    const burst = recent.length >= 9;
    link.toggleAttribute("data-rapid", burst);
    const detail = link.querySelector("small");
    if (detail)
      detail.textContent = burst ? "Blocked? Retry in 1s" : link.download;
  });
  function clear() {
    revision++;
    if (!url) return;
    const old = url;
    url = null;
    link.hidden = true;
    for (const name of [
      "href",
      "download",
      "title",
      "aria-label",
      "data-rapid",
    ])
      link.removeAttribute(name);
    link.replaceChildren();
    // Give an already started save time to consume its blob.
    setTimeout(() => URL.revokeObjectURL?.(old), 30000);
  }
  function save(name, blob) {
    if (!blob || typeof blob.size !== "number")
      throw Error(
        "Could not prepare the file. Check the settings and try again.",
      );
    if (archiveWebP && /\.webp$/i.test(name)) return saveWebP(name, blob);
    publish(name, blob);
  }
  async function saveWebP(name, blob) {
    const current = ++revision;
    const file = new File([blob], name.replace(/[\\/:\x00-\x1f]/g, "_"), {
      type: "image/webp",
    });
    try {
      const zip = await zipFiles([file], () => {
        if (revision !== current) throw Error("Export canceled.");
      });
      if (revision !== current) return false;
      publish(file.name + ".zip", zip);
      return true;
    } catch (error) {
      if (revision !== current) return false;
      throw error;
    }
  }
  function publish(name, blob) {
    const next = URL.createObjectURL(blob);
    clear();
    url = next;
    link.href = url;
    link.download = name;
    link.title =
      "Save again · " +
      name +
      " · " +
      blob.size.toLocaleString() +
      " bytes. If a save was blocked, wait a second and try this link.";
    link.setAttribute("aria-label", "Save again · " + name);
    link.textContent = "Save again";
    const detail = link.ownerDocument.createElement("small");
    detail.textContent = name;
    link.append(detail);
    link.hidden = false;
    // Use a real connected anchor for both attempts. The persistent link
    // remains usable even when an embedded browser declines the first click.
    try {
      link.click();
    } catch {
      link.focus({ preventScroll: true });
    }
  }
  return { clear, save };
}
