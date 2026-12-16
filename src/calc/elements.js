// Abridged atomic weights and uncertainties for ordinary materials.
// Factual values from CIAAW 2024, https://ciaaw.org/abridged-atomic-weights.htm
// Preserve significant trailing zeroes and never guess an isotope mass.
const data = `H Hydrogen 1.0080 0.0002
He Helium 4.0026 0.0001
Li Lithium 6.94 0.06
Be Beryllium 9.0122 0.0001
B Boron 10.81 0.02
C Carbon 12.011 0.002
N Nitrogen 14.007 0.001
O Oxygen 15.999 0.001
F Fluorine 18.998 0.001
Ne Neon 20.180 0.001
Na Sodium 22.990 0.001
Mg Magnesium 24.305 0.002
Al Aluminium 26.982 0.001
Si Silicon 28.085 0.001
P Phosphorus 30.974 0.001
S Sulfur 32.06 0.02
Cl Chlorine 35.45 0.01
Ar Argon 39.95 0.16
K Potassium 39.098 0.001
Ca Calcium 40.078 0.004
Sc Scandium 44.956 0.001
Ti Titanium 47.867 0.001
V Vanadium 50.942 0.001
Cr Chromium 51.996 0.001
Mn Manganese 54.938 0.001
Fe Iron 55.845 0.002
Co Cobalt 58.933 0.001
Ni Nickel 58.693 0.001
Cu Copper 63.546 0.003
Zn Zinc 65.38 0.02
Ga Gallium 69.723 0.001
Ge Germanium 72.630 0.008
As Arsenic 74.922 0.001
Se Selenium 78.971 0.008
Br Bromine 79.904 0.003
Kr Krypton 83.798 0.002
Rb Rubidium 85.468 0.001
Sr Strontium 87.62 0.01
Y Yttrium 88.906 0.001
Zr Zirconium 91.222 0.003
Nb Niobium 92.906 0.001
Mo Molybdenum 95.95 0.01
Tc Technetium
Ru Ruthenium 101.07 0.02
Rh Rhodium 102.91 0.01
Pd Palladium 106.42 0.01
Ag Silver 107.87 0.01
Cd Cadmium 112.41 0.01
In Indium 114.82 0.01
Sn Tin 118.71 0.01
Sb Antimony 121.76 0.01
Te Tellurium 127.60 0.03
I Iodine 126.90 0.01
Xe Xenon 131.29 0.01
Cs Caesium 132.91 0.01
Ba Barium 137.33 0.01
La Lanthanum 138.91 0.01
Ce Cerium 140.12 0.01
Pr Praseodymium 140.91 0.01
Nd Neodymium 144.24 0.01
Pm Promethium
Sm Samarium 150.36 0.02
Eu Europium 151.96 0.01
Gd Gadolinium 157.25 0.01
Tb Terbium 158.93 0.01
Dy Dysprosium 162.50 0.01
Ho Holmium 164.93 0.01
Er Erbium 167.26 0.01
Tm Thulium 168.93 0.01
Yb Ytterbium 173.05 0.02
Lu Lutetium 174.97 0.01
Hf Hafnium 178.49 0.01
Ta Tantalum 180.95 0.01
W Tungsten 183.84 0.01
Re Rhenium 186.21 0.01
Os Osmium 190.23 0.03
Ir Iridium 192.22 0.01
Pt Platinum 195.08 0.02
Au Gold 196.97 0.01
Hg Mercury 200.59 0.01
Tl Thallium 204.38 0.01
Pb Lead 207.2 1.1
Bi Bismuth 208.98 0.01
Po Polonium
At Astatine
Rn Radon
Fr Francium
Ra Radium
Ac Actinium
Th Thorium 232.04 0.01
Pa Protactinium 231.04 0.01
U Uranium 238.03 0.01
Np Neptunium
Pu Plutonium
Am Americium
Cm Curium
Bk Berkelium
Cf Californium
Es Einsteinium
Fm Fermium
Md Mendelevium
No Nobelium
Lr Lawrencium
Rf Rutherfordium
Db Dubnium
Sg Seaborgium
Bh Bohrium
Hs Hassium
Mt Meitnerium
Ds Darmstadtium
Rg Roentgenium
Cn Copernicium
Nh Nihonium
Fl Flerovium
Mc Moscovium
Lv Livermorium
Ts Tennessine
Og Oganesson`;

const ends = [2, 10, 18, 36, 54, 86, 118];
export const elements = data.split("\n").map((line, i) => {
  const [symbol, name, weight, uncertainty] = line.split(" ");
  const z = i + 1;
  const p = ends.findIndex((end) => z <= end);
  const offset = z - (ends[p - 1] || 0);
  const series = p >= 5 && offset >= 3 && offset <= 17;
  const group = series
    ? null
    : offset <= 2 && z !== 2
      ? offset
      : 18 - ends[p] + z;
  return {
    z,
    symbol,
    name,
    weight,
    uncertainty,
    period: p + 1,
    group,
    column: series ? offset : group,
    row: series ? p + 3 : p + 1,
  };
});
const bySymbol = new Map(elements.map((e) => [e.symbol, e]));
const aliases = { Al: "aluminum", Cs: "cesium", S: "sulphur", W: "wolfram" };
export function findElements(query) {
  const key = query.trim().toLowerCase();
  if (!key) return elements;
  if (/^\d+$/.test(key)) return elements.filter((e) => e.z === Number(key));
  const found = elements.filter(
    ({ symbol, name }) =>
      name.toLowerCase().startsWith(key) ||
      symbol.toLowerCase().startsWith(key) ||
      aliases[symbol]?.startsWith(key),
  );
  return found.sort(
    (a, b) =>
      Number(b.symbol.toLowerCase() === key) -
      Number(a.symbol.toLowerCase() === key),
  );
}

export function formulaMass(raw) {
  if (typeof raw !== "string" || !raw.trim() || raw.length > 120)
    throw Error("Enter a formula of up to 120 characters.");
  const formula = raw
    .trim()
    .replace(/[₀-₉]/g, (n) => String(n.charCodeAt(0) - 0x2080));
  if (formula.includes("."))
    throw Error("Use · for hydrates. Counts must be whole numbers.");
  if (/\s/.test(formula)) throw Error("Write a single formula without spaces.");
  let cursor = 0;
  const peek = () => formula[cursor] || "";
  const quantity = () => {
    if (!/\d/.test(peek())) return 1;
    const start = cursor;
    while (/\d/.test(peek())) cursor++;
    const count = Number(formula.slice(start, cursor));
    if (formula[start] === "0" || count > 99999)
      throw Error("Use whole counts from 1 to 99,999.");
    return count;
  };
  function add(to, element, count) {
    const n = (to.get(element) || 0) + count;
    if (n > 1e7) throw Error("Reduce the number of atoms in the formula.");
    to.set(element, n);
  }
  function group(depth, end) {
    if (depth > 8) throw Error("Use at most eight nested groups.");
    const result = new Map();
    while (peek() && peek() !== end && peek() !== "·") {
      const head = formula[cursor++];
      if (head === "(" || head === "[") {
        const close = head === "(" ? ")" : "]";
        const cells = group(depth + 1, close);
        if (peek() !== close) throw Error("Missing " + close + ".");
        cursor++;
        const count = quantity();
        cells.forEach((v, k) => add(result, k, count * v));
      } else {
        if (!/[A-Z]/.test(head))
          throw Error(
            "Start each symbol with a capital letter. Use neutral formulas.",
          );
        const symbol = head + (/[a-z]/.test(peek()) ? formula[cursor++] : "");
        const element = bySymbol.get(symbol);
        if (!element) throw Error("Check the element symbol " + symbol + ".");
        if (!element.weight)
          throw Error("No standard atomic weight for " + symbol + ".");
        add(result, element, quantity());
      }
    }
    if (!result.size) throw Error("Enter an element in every group.");
    return result;
  }
  const counts = group(0, "");
  while (peek() === "·") {
    cursor++;
    const n = quantity();
    group(0, "").forEach((v, k) => add(counts, k, n * v));
  }
  const parts = Array.from(counts, ([element, count]) => ({
    element,
    count,
    mass: count * Number(element.weight),
  }));
  const total = parts.reduce((sum, p) => sum + p.mass, 0);
  return {
    formula,
    total,
    parts: parts.map((p) => ({ ...p, percent: (p.mass / total) * 100 })),
  };
}
