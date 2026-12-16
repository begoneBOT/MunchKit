// One visible user-activated link per surface. Some browsers suppress a
// synthetic click after a long conversion, particularly the next download in
// a batch. Keep the same bytes reachable without repeating the operation.
export function saveTarget(link) {
  let url;
  function clear() {
    if (!url) return;
    const old = url;
    url = null;
    link.hidden = true;
    for (const name of ["href", "download", "title", "aria-label"])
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
    const next = URL.createObjectURL(blob);
    clear();
    url = next;
    link.href = url;
    link.download = name;
    link.title =
      "Save again · " + name + " · " + blob.size.toLocaleString() + " bytes";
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
