export const textField =
  'input[type="text"]:not(:disabled):not([readonly]),input:not([type]):not([readonly]):not(:disabled),textarea:not(:disabled):not([readonly])';
export const editable = (node) => node?.matches?.(textField);
// A keypad function and a letter are separate tokens. Keep A then sin
// distinct from asin, and Alpha E distinct from the exponent key EE.
export function keypadText(box, text) {
  const at = box.selectionStart;
  if (
    !at ||
    at !== box.selectionEnd ||
    text === "Clear" ||
    text === "DEL" ||
    text === "Backspace"
  )
    return text;
  const before = box.value.slice(0, at);
  if (text === "E" && /[\d.]$/.test(before)) return "×E";
  if (!/(?:^|[^a-z∟])(?:[a-z]|ans|theta)$/i.test(before)) return text;
  if (/^[a-z√]/i.test(text)) return "×" + text;
  if (/^\d/.test(text) && !/(?:\d[eE]|[LY])$/.test(before)) return "×" + text;
  return text;
}
export function editorFocus(box, select = false) {
  if (!box) return;
  box.focus({ preventScroll: true });
  if (select && editable(box)) box.select();
  const area = box.closest(".calc-face");
  if (area) {
    const a = area.getBoundingClientRect(),
      b = box.getBoundingClientRect();
    if (b.top < a.top || b.bottom > a.bottom)
      box.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }
}
export function editField(box, key, overwrite = false) {
  if (!editable(box)) return;
  const full = box.value;
  let a = box.selectionStart,
    b = box.selectionEnd,
    text = key;
  // Retain the caret when a physical keyboard or the calculator pad takes a turn.
  if (key === "Clear") {
    a = 0;
    b = full.length;
    text = "";
  }
  if (key === "DEL" || key === "Backspace") {
    if (a === b) {
      if (key === "DEL" && a < full.length) b++;
      else a = Math.max(0, a - 1);
    }
    text = "";
  }
  if (box.inputMode === "decimal" && text === "−") text = "-";
  if (
    text === "²" &&
    (!full || (a === 0 && b === full.length)) &&
    box.closest(".calc-plots")
  )
    text = box.dataset.variable + "²";
  if (
    text === "⁻¹" &&
    (!full || (a === 0 && b === full.length)) &&
    box.closest(".calc-plots")
  )
    text = "1/" + box.dataset.variable;
  if (overwrite && text && a === b) b = Math.min(full.length, a + text.length);
  if (box.maxLength >= 0 && full.length - (b - a) + text.length > box.maxLength)
    throw Error("This field is limited to " + box.maxLength + " characters.");
  const template = text.endsWith("()/()");
  if (template && a !== b)
    text = text.replace("()", "(" + full.slice(a, b) + ")");
  box.setRangeText(text, a, b, "end");
  if (template) {
    const caret = a + (a === b ? text.indexOf("(") + 1 : text.length - 1);
    box.setSelectionRange(caret, caret);
  }
  box.dispatchEvent(new Event("input", { bubbles: true }));
  if (box.isConnected) editorFocus(box);
}
export function moveCaret(box, key) {
  const a = box.selectionStart,
    b = box.selectionEnd;
  const offset =
    key === "Left"
      ? Math.max(0, a - (a === b ? 1 : 0))
      : Math.min(box.value.length, b + (a === b ? 1 : 0));
  editorFocus(box);
  box.setSelectionRange(offset, offset);
}
