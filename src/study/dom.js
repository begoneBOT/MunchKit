// Card contents are always text nodes, even for a deck imported from a file.
export function el(parent, tag, text = "", cls = "") {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  parent.append(node);
  return node;
}
export const row = (parent, cls = "") => el(parent, "div", "", "sr-row " + cls);
export function field(parent, label, kind, value = "", max = 4000) {
  const wrap = el(parent, "label", label);
  const input = el(wrap, kind === "area" ? "textarea" : "input");
  input.autocomplete = "off";
  if (kind === "area") input.rows = 3;
  else input.type = kind;
  if (kind === "checkbox") input.checked = !!value;
  else {
    input.maxLength = max;
    input.value = value;
  }
  return input;
}
export function face(parent, card, side, label) {
  const box = el(parent, "div", "", "sr-face");
  el(box, "span", label, "sr-kicker");
  const text = card[side];
  if (text) el(box, "div", text, text.length > 85 ? "sr-long" : "sr-short");
  if (card[side + "Image"]) {
    const img = el(box, "img");
    img.alt = label + " attachment";
    img.src = card[side + "Image"];
  }
  return box;
}
