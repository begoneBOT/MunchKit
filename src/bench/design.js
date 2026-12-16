import { color } from "../core.js";
export function contrast(a, b) {
  const luminance = (val) => {
    if (!/^#[0-9a-f]{6}$/i.test(val))
      throw Error("Enter two six-digit hex colors.");
    const [r, g, b] = val
      .slice(1)
      .match(/../g)
      .map((t) => parseInt(t, 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const l1 = luminance(a),
    l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
function fromHsl(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  return (
    "#" +
    [0, 8, 4]
      .map((n) => {
        const k = (n + h / 30) % 12;
        return Math.round(
          255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))),
        )
          .toString(16)
          .padStart(2, "0");
      })
      .join("")
  );
}
const relations = {
  Complementary: [0, 180],
  Analogous: [0, 30, 330],
  Triad: [0, 120, 240],
  Square: [0, 90, 180, 270],
  "Split complementary": [0, 150, 210],
  "Light to dark": [0, 0, 0, 0, 0],
};
export function harmony(base, mode) {
  const [h, s, l] = color(base).split("hsl(")[1].match(/\d+/g).map(Number);
  return relations[mode].map((d, n) =>
    mode === "Light to dark"
      ? fromHsl(h, s / 100, 0.9 - n * 0.2)
      : n
        ? fromHsl((h + d) % 360, s / 100, l / 100)
        : base,
  );
}

export function registerDesign({ tool, field, live, line, node, output }) {
  function paletteField(name, defaultValue, parent) {
    const p = node("div", "", "mk-colors", parent);
    const picker = field(name, "color", defaultValue, p),
      code = field(name + " HEX", "text", defaultValue, p);
    picker.addEventListener("input", () => (code.value = picker.value));
    code.addEventListener("input", () => {
      if (/^#[a-f\d]{6}$/i.test(code.value)) picker.value = code.value;
    });
    return [picker, code];
  }
  tool(
    "Color contrast",
    "Design",
    "blend",
    "Check text and background against WCAG ratios.",
    () => {
      const a = paletteField("Text", "#191817"),
        b = paletteField("Background", "#ff7750");
      const demo = node(
        "div",
        "A quick brown fox jumps over the lazy dog.",
        "mk-contrast",
      );
      const out = output("contrast.txt");
      live([...a, ...b], () => {
        out.value = "";
        demo.hidden = true;
        const value = contrast(a[1].value, b[1].value);
        demo.style.backgroundColor = b[1].value;
        demo.style.color = a[1].value;
        demo.hidden = false;
        out.value = [
          value.toFixed(3) + ":1 · WCAG 2.2",
          ...[
            [4.5, "AA normal"],
            [3, "AA large"],
            [7, "AAA normal"],
            [4.5, "AAA large"],
          ].map(
            ([bound, label]) =>
              label + " text · " + (value >= bound ? "Pass" : "Fail"),
          ),
        ].join("\n");
      });
      node(
        "p",
        "For solid, opaque colors. Large text starts at 18 pt regular or 14 pt bold. Tests use the unrounded ratio.",
      );
    },
    "accessibility wcag checker",
  );
  tool(
    "Color harmony",
    "Design",
    "swatch-book",
    "Build a palette around one color.",
    () => {
      const a = paletteField("Base", "#ff6730"),
        mode = field("Relationship", Object.keys(relations), "Triad"),
        tiles = node("div", "", "mk-swatches"),
        out = output("colors.css");
      live([...a, mode], () => {
        out.value = "";
        tiles.replaceChildren();
        const values = harmony(a[1].value, mode.value);
        values.forEach((v) => {
          const swatch = node("div", v.toUpperCase(), "", tiles);
          swatch.style.background = v;
          swatch.style.color =
            contrast(v, "#000000") >= contrast(v, "#ffffff") ? "#000" : "#fff";
        });
        out.value =
          ":root {\n" +
          values
            .map((v, i) => "  --color-" + (i + 1) + ": " + v + ";")
            .join("\n") +
          "\n}";
      });
    },
    "palette generator css",
  );
  for (const radius of [true, false])
    tool(
      radius ? "Border radius" : "Box shadow",
      "Design",
      radius ? "square" : "layers",
      radius
        ? "Tune each corner and copy the CSS."
        : "Preview and copy CSS shadows.",
      () => {
        const wrap = node("div", "", "mk-demo"),
          box = node("div", "M", "", wrap);
        const settings = radius
          ? [
              ["Top left", 0, 80, 12],
              ["Top right", 0, 80, 40],
              ["Bottom right", 0, 80, 12],
              ["Bottom left", 0, 80, 40],
            ]
          : [
              ["Horizontal", -50, 50, 4],
              ["Vertical", -50, 50, 10],
              ["Blur", 0, 64, 18],
              ["Spread", -20, 30, 0],
              ["Opacity", 0, 100, 35],
            ];
        const controls = settings.map(([name, min, max, start]) => {
          const r = field(name, "range", start);
          r.min = min;
          r.max = max;
          return r;
        });
        const extra = radius
          ? []
          : [
              field("Color", "color", "#181020"),
              field("Position", ["Outside", "Inset"]),
            ];
        const out = output("style.css");
        live([...controls, ...extra], () => {
          const vals = controls.map((v, i) => {
            const text = v.value + (i === 4 ? "%" : "px");
            v.parentNode.firstChild.textContent = settings[i][0] + " · " + text;
            return text;
          });
          const value = vals.slice(0, 4).join(" ");
          if (radius) {
            box.style.borderRadius = value;
            out.value = "border-radius: " + value + ";";
          } else {
            const rule =
              (extra[1].selectedIndex ? "inset " : "") +
              value +
              " " +
              extra[0].value +
              Math.round((controls[4].valueAsNumber * 255) / 100)
                .toString(16)
                .padStart(2, "0");
            box.style.boxShadow = rule;
            out.value = "box-shadow: " + rule + ";";
          }
        });
      },
      "css generator",
    );
}
