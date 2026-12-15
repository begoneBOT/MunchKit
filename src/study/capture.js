// A card retains only the compressed pixels. Never persist filenames or source files.
async function encode(image, [top, right, bottom, left]) {
  const w = image.naturalWidth,
    h = image.naturalHeight;
  if (!w || !h || w * h > 32_000_000)
    throw Error("Choose a smaller picture, up to 32 megapixels.");
  const width = (w * (100 - left - right)) / 100;
  const height = (h * (100 - top - bottom)) / 100;
  const scale = Math.min(1, 1550 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Your browser cannot process this picture.");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      image,
      (w * left) / 100,
      (h * top) / 100,
      width,
      height,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    for (const quality of [0.89, 0.66]) {
      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", quality),
      );
      if (!blob || blob.type !== "image/jpeg") break;
      if (blob.size > 1_572_840) continue; // Allow room for the data URL prefix after base64 expansion.
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(Error("Could not read this picture."));
        reader.readAsDataURL(blob);
      });
    }
    throw Error("Try a smaller screenshot or crop it before attaching.");
  } finally {
    canvas.width = 0;
  }
}

export function attachImage(host, { label, value = "", onChange }) {
  let revision = 0,
    disposed = false,
    busy = false;
  host.classList.add("study-picture");
  host.setAttribute("role", "group");
  host.setAttribute("aria-label", label + " image");
  host.tabIndex = 0;
  host.innerHTML = `
    <div class="picture-preview" hidden><img><div aria-hidden="true"></div></div>
    <div class="picture-actions">
      <input type="file" accept="image/jpeg,image/png,image/webp" hidden>
      <button type="button" class="secondary"></button>
      <button type="button">Crop</button>
      <button type="button">Remove</button>
      <span>Drop or paste here</span>
    </div>
    <div class="picture-crop" hidden>
      <div class="picture-edges"></div>
      <div class="picture-actions">
        <button type="button" class="secondary">Apply crop</button>
        <button type="button">Cancel</button>
      </div>
    </div>
    <span role="status"></span>`;
  const get = (q) => host.querySelector(q);
  const preview = get(".picture-preview"),
    img = get("img"),
    mask = get(".picture-preview div");
  const picker = get("input"),
    actions = get(".picture-actions"),
    panel = get(".picture-crop");
  const status = get('[role="status"]');
  const [add, crop, remove, apply, cancel] = host.querySelectorAll("button");
  img.alt = label + " preview";
  picker.setAttribute("aria-label", "Choose " + label.toLowerCase() + " image");

  function show(message = "") {
    panel.hidden = true;
    actions.hidden = false;
    mask.hidden = true;
    preview.hidden = crop.hidden = remove.hidden = !value;
    if (value) img.src = value;
    else img.removeAttribute("src");
    add.textContent = value ? "Replace image" : "Add image";
    status.textContent = message;
  }
  function setBusy(state) {
    busy = state;
    crop.disabled = apply.disabled = state;
    host.setAttribute("aria-busy", String(state));
  }
  async function update(file, edges = [0, 0, 0, 0]) {
    if (disposed) return;
    const id = ++revision;
    let url;
    setBusy(true);
    status.textContent = "Preparing image…";
    try {
      const source = new Image();
      if (file) {
        if (
          !/^image\/(jpeg|png|webp)$/i.test(file.type) ||
          file.size > 12 * 1024 ** 2
        )
          throw Error(
            "Choose a JPG, PNG or WebP up to 12 MB. For PDFs, take a screenshot.",
          );
        url = URL.createObjectURL(file);
      }
      source.src = url || value;
      await source.decode();
      if (id !== revision) return;
      const result = await encode(source, edges);
      if (id !== revision) return;
      setBusy(false);
      onChange(result);
      if (disposed) return;
      value = result;
      show(file ? "Image ready." : "Crop applied.");
      if (!file) crop.focus();
    } catch (e) {
      if (id === revision)
        status.textContent =
          e.name === "EncodingError"
            ? "Could not open this image. Try another screenshot."
            : e.message;
    } finally {
      if (url) URL.revokeObjectURL(url);
      if (id === revision) setBusy(false);
    }
  }
  add.onclick = () => picker.click();
  picker.onchange = () => {
    const file = picker.files[0];
    picker.value = "";
    if (file) update(file);
  };
  host.ondragover = (event) => event.preventDefault();
  host.ondrop = host.onpaste = (event) => {
    const files = (event.dataTransfer || event.clipboardData)?.files;
    if (!files?.length) return;
    event.preventDefault();
    event.stopPropagation();
    if (files.length !== 1) {
      status.textContent = "Choose one picture at a time.";
      return;
    }
    update(files[0]);
  };
  remove.onclick = () => {
    revision++;
    setBusy(false);
    value = "";
    onChange("");
    show("Image removed.");
    add.focus();
  };

  // Native sliders work with touch, arrow keys and assistive technology.
  const ranges = ["Top", "Right", "Bottom", "Left"].map((edge, i) => {
    const row = document.createElement("label");
    const input = document.createElement("input");
    input.type = "range";
    input.min = 0;
    input.oninput = () => {
      ranges[(i + 2) % 4].max = 99 - input.valueAsNumber;
      input.setAttribute("aria-valuetext", input.value + "%");
      mask.style.inset = ranges.map((el) => el.value + "%").join(" ");
    };
    row.append(edge, input);
    get(".picture-edges").append(row);
    return input;
  });
  crop.onclick = () => {
    for (const el of ranges) {
      el.max = 99;
      el.value = 0;
      el.removeAttribute("aria-valuetext");
    }
    mask.style.inset = "0";
    actions.hidden = true;
    mask.hidden = panel.hidden = false;
    status.textContent = "Trim the edges using the sliders.";
    ranges[0].focus();
  };
  apply.onclick = () =>
    update(
      null,
      ranges.map((el) => el.valueAsNumber),
    );
  cancel.onclick = () => {
    revision++;
    setBusy(false);
    show();
    crop.focus();
  };
  show();
  return {
    busy: () => busy,
    dispose() {
      disposed = true;
      revision++;
      busy = false;
      host.ondrop = host.ondragover = host.onpaste = null;
      host.replaceChildren();
    },
  };
}
