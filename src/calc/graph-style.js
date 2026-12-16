// The first ten colors match the default equation bank order.
export const curveColors = [
  "Violet",
  "Teal",
  "Orange",
  "Blue",
  "Pink",
  "Green",
  "Purple",
  "Cyan",
  "Gold",
  "Red",
  "Indigo",
  "Copper",
  "Mint",
  "Magenta",
  "Slate",
];
export const curveStyles = [
  "Thin",
  "Line",
  "Thick",
  "Dashed",
  "Dotted",
  "Dash-dot",
  "Points",
  "Large points",
];
export const curveInk = (i) =>
  "var(--curve" + (Number.isInteger(i) && curveColors[i] ? i : 0) + ")";

// Dashes on inequalities have a mathematical meaning. Restrict those styles
// to widths and let the strict comparison determine the stroke pattern.
export const lineWeights = ["Thin", "Line", "Thick"];
export const pointStyles = ["Points", "Large points"];
export function strokeSpec(style, sequence, boundary, strict) {
  if (!curveStyles.includes(style)) style = "Line";
  if (sequence && !pointStyles.includes(style)) style = "Points";
  if (boundary && !lineWeights.includes(style)) style = "Line";
  const pattern = strict
    ? "10 7"
    : {
        Dashed: "15 9",
        Dotted: "0.2 7",
        "Dash-dot": "14 7 0.2 7",
      }[style];
  return {
    "data-style": style,
    "stroke-width":
      { Thin: 1.75, Thick: 6, Points: sequence ? 7 : 5, "Large points": 10 }[
        style
      ] ?? 3,
    "stroke-linecap": strict ? "butt" : "round",
    ...(pattern ? { "stroke-dasharray": pattern } : {}),
  };
}
