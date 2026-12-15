// Render only the selected cards. Keep the live tool and its dialog intact.
export async function printPractice({
  title,
  cards,
  indices,
  reverse = false,
}) {
  if (typeof window.print !== "function")
    throw Error("Printing is unavailable in this browser.");
  if (
    !indices?.length ||
    indices.some((i) => !Number.isInteger(i) || !cards[i])
  )
    throw Error("Choose at least one valid card to print.");

  const dialog = document.querySelector("dialog[open]");
  const sheet = document.createElement("div");
  sheet.id = "study-print";
  const images = [];

  function add(parent, tag, text) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    parent.append(node);
    return node;
  }

  for (const key of [false, true]) {
    const section = add(sheet, "section");
    const heading = add(section, "div");
    add(heading, "b", key ? "Answer key" : "Practice sheet");
    add(heading, "h2", title || "Study set");
    const list = add(section, "ol");
    const side = key !== reverse ? "back" : "front";
    for (const index of indices) {
      const card = cards[index];
      const item = add(list, "li", card[side]);
      item.dir = "auto";
      const src = card[side + "Image"];
      if (src) {
        if (!/^data:image\/(png|jpeg);base64,/i.test(src))
          throw Error("Use a local PNG or JPEG on each card.");
        const image = add(item, "img");
        image.alt = key ? "Answer image" : "Question image";
        image.src = src;
        images.push(image);
      }
    }
  }

  // Wait for the printable images, including those from cards never shown.
  if (images.length) {
    try {
      await Promise.all(images.map((image) => image.decode()));
    } catch {
      throw Error(
        "A card image could not be printed. Replace it and try again.",
      );
    }
  }
  if (dialog && !dialog.open) return;
  if (document.getElementById(sheet.id)) return;

  function clear() {
    sheet.remove();
    window.removeEventListener("afterprint", clear);
    window.removeEventListener("pagehide", clear);
    dialog?.removeEventListener("close", clear);
    document.removeEventListener("pointerdown", clear);
    document.removeEventListener("keydown", clear);
  }
  document.body.append(sheet);
  // Some print dialogs return immediately. Cleaning up on return can print
  // the tool instead of the sheet. Next interaction also handles lost events.
  window.addEventListener("afterprint", clear);
  window.addEventListener("pagehide", clear);
  dialog?.addEventListener("close", clear);
  document.addEventListener("pointerdown", clear);
  document.addEventListener("keydown", clear);
  try {
    window.print();
  } catch (error) {
    clear();
    throw error;
  }
}
