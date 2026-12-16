import { library } from "./engines.js";

const units = {
  Length: {
    m: 1,
    km: 1000,
    cm: 0.01,
    mm: 0.001,
    in: 0.0254,
    ft: 0.3048,
    yd: 0.9144,
    mi: 1609.344,
  },
  Area: {
    "m²": 1,
    "cm²": 0.0001,
    "km²": 1e6,
    "ft²": 0.09290304,
    acre: 4046.8564224,
    ha: 10000,
  },
  Mass: {
    kg: 1,
    g: 0.001,
    mg: 1e-6,
    lb: 0.45359237,
    oz: 0.028349523125,
    t: 1000,
  },
  Volume: {
    L: 1,
    mL: 0.001,
    "m³": 1000,
    "US gal": 3.785411784,
    "US cup": 0.2365882365,
    "US fl oz": 0.0295735295625,
  },
  Temperature: { "°C": 1, "°F": 1, K: 1 },
  Speed: { "m/s": 1, "km/h": 1 / 3.6, mph: 0.44704, knot: 1852 / 3600 },
  Time: { s: 1, ms: 0.001, min: 60, h: 3600, day: 86400, week: 604800 },
  Energy: { J: 1, kJ: 1000, kcal: 4184, Wh: 3600, kWh: 3.6e6 },
  Pressure: { Pa: 1, kPa: 1e3, bar: 1e5, atm: 101325, psi: 6894.757293168 },
};
export function convertUnit(kind, value, from, to) {
  if (!Number.isFinite(value)) throw Error("Enter a finite number.");
  if (from === to) return value;
  if (kind === "Temperature") {
    const c =
      from === "°F"
        ? ((value - 32) * 5) / 9
        : from === "K"
          ? value - 273.15
          : value;
    return to === "°F" ? c * 1.8 + 32 : to === "K" ? c + 273.15 : c;
  }
  return (value * units[kind][from]) / units[kind][to];
}
export function payment(principal, percent, months) {
  const rate = percent / 1200;
  return rate === 0
    ? principal / months
    : (principal * rate) / -Math.expm1(-months * Math.log1p(rate));
}
// Calculate each balance from the remaining payments. Subtracting rounded
// differences from the last balance compounds error over long schedules.
export function paymentSchedule({ r, m, c }) {
  const rate = r / 1200;
  const log = Math.log1p(rate);
  const rows = ["Month,Payment,Principal,Interest,Balance"];
  for (let i = 1; i <= m; i++) {
    const remaining = m - i;
    const principal = c * Math.exp(-(remaining + 1) * log);
    const interest = c * -Math.expm1(-(remaining + 1) * log);
    const balance =
      rate === 0 ? c * remaining : c * (-Math.expm1(-remaining * log) / rate);
    rows.push(
      [i, ...[c, principal, interest, balance].map((n) => n.toFixed(2))].join(
        ",",
      ),
    );
  }
  return rows.join("\r\n");
}
export function calendarAge(birth, asof) {
  if (!birth || !asof || birth > asof)
    throw Error("Enter a birth date on or before the reference date.");
  const [y, m, d] = birth.split("-").map(Number),
    [yy, mm] = asof.split("-").map(Number);
  let n = (yy - y) * 12 + mm - m;
  const marker = (months) => {
    const dt = new Date(birth + "T00:00:00Z");
    dt.setUTCDate(1);
    dt.setUTCMonth(m - 1 + months + 1);
    dt.setUTCDate(0);
    dt.setUTCDate(Math.min(d, dt.getUTCDate()));
    return dt;
  };
  const end = Date.parse(asof + "T00:00:00Z");
  if (!Number.isFinite(end)) throw Error("Check your dates.");
  if (marker(n) > end) n--;
  return [Math.floor(n / 12), n % 12, (end - marker(n)) / 86400000];
}
export function duration(text) {
  const m = text.trim().match(/^(\d{1,8}):([0-5]\d)(?::([0-5]\d))?$/);
  if (!m)
    throw Error("Use hours and two-digit minutes, with optional seconds.");
  return +m[1] * 3600 + +m[2] * 60 + Number(m[3] || 0);
}
export function hms(total) {
  const s = Math.abs(total);
  return (
    (total < 0 ? "−" : "") +
    [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
      .map((x) => String(x).padStart(2, "0"))
      .join(":")
  );
}
const precise = (v) => String(+v.toPrecision(12));
export function registerUtilities({
  tool,
  field,
  node,
  live,
  number,
  output,
  line,
  download,
  button,
  files,
  selected,
  active,
  decodePhoto,
  status,
}) {
  function stats() {
    const grid = node("div", "", "mk-stats");
    return (values = {}) => {
      grid.replaceChildren();
      for (const [label, value] of Object.entries(values)) {
        const tile = node("div", String(value), "", grid);
        node("small", label, "", tile);
      }
    };
  }
  tool(
    "Unit converter",
    "Utilities",
    "ruler",
    "Convert lengths, mass, temperature and more.",
    () => {
      const type = field("Measure", Object.keys(units)),
        row = line(),
        source = field("Value", "number", 1, row),
        from = field("From", [], null, row),
        out = output("units.txt");
      type.addEventListener("input", () => {
        from.replaceChildren(
          ...Object.keys(units[type.value]).map((u) => new Option(u, u)),
        );
      });
      type.dispatchEvent(new Event("input"));
      live([type, source, from], () => {
        out.value = "";
        const v = number(source, -1e100, 1e100);
        out.value = Object.keys(units[type.value])
          .map(
            (k) => precise(convertUnit(type.value, v, from.value, k)) + " " + k,
          )
          .join("\n");
      });
    },
    "convert units temperature km miles pounds speed area volume mass",
  );
  tool(
    "Loan calculator",
    "Utilities",
    "calculator",
    "Estimate a fixed monthly payment and total interest.",
    () => {
      const total = field("Amount borrowed", "number", 10000),
        row = line();
      const rate = field("Annual rate (%)", "number", 8, row),
        term = field("Months", "number", 10, row);
      const display = stats();
      node(
        "p",
        "Estimates equal end-of-month payments at a constant annual rate divided by 12. Excludes taxes, fees and insurance. Calculations use unrounded payments.",
      );
      const plan = () => {
        const p = number(total, 0.01, 1e12),
          r = number(rate, 0, 1000),
          m = number(term, 1, 1200, true);
        return { p, r, m, c: payment(p, r, m) };
      };
      button("Download payment schedule", () => {
        download(
          "schedule.csv",
          new Blob([paymentSchedule(plan())], { type: "text/csv" }),
        );
      });
      live([total, rate, term], () => {
        display();
        const { c, p, m } = plan();
        display({
          "Per month": c.toFixed(2),
          "Total interest": (c * m - p).toFixed(2),
          "Total paid": (c * m).toFixed(2),
        });
      });
    },
    "loan payment interest amortization",
  );
  tool(
    "Age calculator",
    "Utilities",
    "calendar-days",
    "Calculate calendar age on any date.",
    () => {
      const date = new Date(),
        today = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
          .toISOString()
          .slice(0, 10);
      const r = line(),
        start = field("Date of birth", "date", "", r),
        end = field("As of", "date", today, r);
      const display = stats();
      node(
        "p",
        "For shorter months the anniversary falls on the last available day.",
      );
      live([start, end], () => {
        display();
        if (!start.value || !end.value) return;
        const [y, m, d] = calendarAge(start.value, end.value);
        display({
          Years: y,
          Months: m,
          Days: d,
          "Total days": (end.valueAsNumber - start.valueAsNumber) / 86400000,
        });
      });
    },
    "birthday",
  );
  tool(
    "Time calculator",
    "Utilities",
    "timer",
    "Add or subtract durations in hours, minutes and seconds.",
    () => {
      const mode = field("Action", ["Add", "Subtract", "Time between clocks"]),
        line1 = line(),
        a = field("A (H:MM:SS)", "text", "08:30:00", line1),
        b = field("B (H:MM:SS)", "text", "12:00:00", line1);
      const display = stats();
      node(
        "p",
        "Clock mode calculates elapsed time from A to B. An earlier end time means the next day.",
      );
      live([mode, a, b], () => {
        display();
        const x = duration(a.value),
          y = duration(b.value);
        if (mode.selectedIndex === 2 && Math.max(x, y) >= 86400)
          throw Error("Use clock times from 00:00 to 23:59:59.");
        const n = [x + y, x - y, (y - x + 86400) % 86400][mode.selectedIndex];
        display({
          Duration: hms(n),
          "Decimal hours": precise(n / 3600),
          Seconds: n,
        });
      });
    },
    "duration hours elapsed subtract",
  );
  for (const print of [false, true])
    tool(
      print ? "Print size" : "Aspect ratio",
      "Utilities",
      print ? "ruler" : "ratio",
      print
        ? "Convert pixel dimensions into physical print size."
        : "Reduce a ratio and calculate matching dimensions.",
      () => {
        const row = line(),
          a = field("Width (px)", "number", 1920, row),
          b = field("Height (px)", "number", 1080, row),
          v = field(
            print ? "Pixels per inch" : "Target width (px)",
            "number",
            print ? 300 : 1280,
          );
        const display = stats();
        live([a, b, v], () => {
          display();
          const w = number(a, 1, 1e8, true),
            h = number(b, 1, 1e8, true),
            x = number(v, 1, 1e6, true);
          const gcd = (a, b) => (b ? gcd(b, a % b) : a);
          const g = gcd(w, h);
          const unit = (c) =>
            ((w * c) / x).toFixed(2) + " × " + ((h * c) / x).toFixed(2);
          display(
            print
              ? {
                  Inches: unit(1),
                  Centimeters: unit(2.54),
                  Millimeters: unit(25.4),
                }
              : {
                  Ratio: w / g + ":" + h / g,
                  "Target pixels":
                    x + " × " + Math.max(1, Math.round((x * h) / w)),
                },
          );
        });
      },
      "dimensions resize dpi pixels",
    );
  tool(
    "QR scanner",
    "Utilities",
    "qr-code",
    "Read a QR code from a local image.",
    () => {
      const f = files("image/png,image/webp,image/jpeg,.jpg,.jpeg,.png,.webp"),
        here = active();
      node("p", "Decoded text stays here. Links never open automatically.");
      const out = output("qr.txt");
      let serial = 0;
      live([f], async () => {
        out.value = "";
        const id = ++serial;
        if (!f.files.length) return;
        const file = selected(f)[0];
        if (file.size > 16 * 1024 ** 2)
          throw Error("Use a photo up to 16 MiB.");
        const { default: decode } = await library("qr");
        const img = await decodePhoto(file);
        try {
          if (id !== serial || !here()) return;
          const c = document.createElement("canvas");
          const scale = Math.min(1, 1800 / Math.max(img.width, img.height));
          c.width = Math.max(1, Math.round(img.width * scale));
          c.height = Math.max(1, Math.round(img.height * scale));
          const ctx = c.getContext("2d");
          ctx.fillStyle = "white";
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          const hit = decode(
            ctx.getImageData(0, 0, c.width, c.height).data,
            c.width,
            c.height,
          );
          if (!hit) throw Error("No QR code found. Try a closer crop.");
          out.value = hit.data;
          status("QR version " + hit.version);
        } finally {
          img.close?.();
        }
      });
    },
    "qr code scanner decode reader",
  );
}
