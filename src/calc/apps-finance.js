// Equal payment intervals. Positive flows are receipts, negative flows are
// payments. The annual percentage is nominal, with C/Y compounds per year.
function finite(value) {
  if (!Number.isFinite(value))
    throw Error("Calculation exceeds the numeric range.");
  return value;
}
function positive(value, label, max = 1e6) {
  if (!(Number.isFinite(value) && value > 0 && value <= max))
    throw Error("Use a positive " + label + " up to " + max + ".");
}
function frequency(value) {
  if (!Number.isInteger(value) || value < 1 || value > 365)
    throw Error("P/Y and C/Y must be whole numbers from 1 to 365.");
}
function period({ rate, py, cy }) {
  frequency(py);
  frequency(cy);
  if (!Number.isFinite(rate) || rate <= -100 * cy)
    throw Error("The rate must exceed −100% per compounding interval.");
  const r = finite(Math.expm1((Math.log1p(rate / (100 * cy)) * cy) / py));
  if (r <= -1) throw Error("Rate too close to −100% per payment interval.");
  return r;
}
// For a positive rate express the equation in present dollars, otherwise
// use future dollars. Both exponential factors stay bounded even for long terms.
function factors(rate, n, begin) {
  const t = n * Math.log1p(rate);
  const pv = rate < 0 ? Math.exp(t) : 1;
  const fv = rate >= 0 ? Math.exp(-t) : 1;
  const annuity =
    rate === 0 ? n : (rate < 0 ? Math.expm1(t) : -Math.expm1(-t)) / rate;
  return { pv, fv, pmt: annuity * (begin ? 1 + rate : 1) };
}
function signChanges(values) {
  let last = 0,
    count = 0;
  for (const value of values) {
    if (!value) continue;
    if (last && Math.sign(last) !== Math.sign(value)) count++;
    last = value;
  }
  return count;
}
// Bisect in log growth, from about -99.9999% to 100,000% per period.
function root(fn, flows) {
  const changes = signChanges(flows);
  if (!changes) throw Error("Enter both positive and negative cash flows.");
  if (changes !== 1)
    throw Error("Multiple sign changes could give more than one rate.");
  let lo = -14,
    hi = Math.log(1001);
  const test = (x) => finite(fn(Math.expm1(x)));
  const a = test(lo),
    b = test(hi);
  if (!a) return Math.expm1(lo);
  if (!b) return Math.expm1(hi);
  if (Math.sign(a) === Math.sign(b))
    throw Error("No rate found in the supported interval.");
  if (test(0) === 0) return 0;
  for (let i = 0; i < 88; i++) {
    const mid = (lo + hi) / 2;
    if (mid === lo || mid === hi) break;
    const y = test(mid);
    if (!y) return Math.expm1(mid);
    if (Math.sign(a) === Math.sign(y)) lo = mid;
    else hi = mid;
  }
  return Math.expm1((lo + hi) / 2);
}
export function solveTVM(target, values) {
  const { n, py, cy, begin, pv, pmt, fv } = values;
  frequency(py);
  frequency(cy);
  for (const key of ["pv", "pmt", "fv"])
    if (key !== target) finite(values[key]);
  if (target !== "n") positive(n, "term");
  if (target === "rate") {
    if (!Number.isInteger(n))
      throw Error("Use a whole number of payments when solving for I%.");
    const flows = [
      pv + (begin ? pmt : 0),
      n > 1 ? pmt : 0,
      fv + (begin ? 0 : pmt),
    ];
    const rate = root((r) => {
      const a = factors(r, n, begin);
      return pv * a.pv + pmt * a.pmt + fv * a.fv;
    }, flows);
    return finite(100 * cy * Math.expm1((Math.log1p(rate) * py) / cy));
  }
  const r = period(values);
  if (target === "n") {
    const denominator = pmt * (begin ? 1 + r : 1) + r * pv;
    const value =
      r === 0
        ? -(pv + fv) / pmt
        : Math.log1p((-(pv + fv) * r) / denominator) / Math.log1p(r);
    if (!Number.isFinite(value) || value <= 0 || value > 1e6)
      throw Error("No positive term found. Check payment amount and signs.");
    return value;
  }
  const a = factors(r, n, begin);
  if (!Object.hasOwn(a, target)) throw Error("Choose a TVM variable.");
  const known = Object.keys(a)
    .filter((key) => key !== target)
    .reduce((sum, k) => sum + values[k] * a[k], 0);
  return finite(-known / a[target]);
}
export function amortization(terms) {
  const { n, pv } = terms;
  if (!Number.isInteger(n) || n < 1 || n > 1200)
    throw Error("Use 1 to 1,200 whole payments.");
  if (!(pv > 0 && Number.isFinite(pv)))
    throw Error("Enter a positive initial loan amount.");
  const rate = period(terms);
  const payment = -solveTVM("pmt", { ...terms, begin: false, fv: 0 });
  let balance = pv,
    total = 0;
  const rows = [];
  for (let k = 1; k <= n; k++) {
    const interest = finite(balance * rate);
    const principal = k === n ? balance : payment - interest;
    if (principal <= 0 || principal > balance * (1 + 1e-8))
      throw Error(
        "Try a shorter term or a lower rate to avoid rounding errors.",
      );
    total = finite(total + interest);
    balance = finite(balance - principal);
    rows.push([k, principal + interest, principal, interest, balance]);
  }
  if (Math.abs(rows.at(-1)[1] - payment) > 1e-7 * Math.max(1, payment))
    throw Error("This term and rate exceed reliable precision.");
  return { rows, payment, interest: total };
}
export function cashFlows(values, percent) {
  if (
    !Array.isArray(values) ||
    values.length < 2 ||
    values.length > 500 ||
    !values.every(Number.isFinite)
  )
    throw Error("Use an initial flow and 1 to 499 later amounts.");
  if (!Number.isFinite(percent) || percent <= -100)
    throw Error("Discount rate must exceed −100%.");
  const rate = percent / 100;
  let npv = 0;
  for (let i = values.length - 1; i >= 0; i--)
    npv = finite(npv / (1 + rate) + values[i]);
  const flows = values.slice();
  while (flows.length && flows[0] === 0) flows.shift();
  while (flows.length && flows.at(-1) === 0) flows.pop();
  try {
    const irr = root((r) => {
      let total = 0;
      if (r >= 0)
        for (let i = flows.length - 1; i >= 0; i--)
          total = total / (1 + r) + flows[i];
      else for (const f of flows) total = total * (1 + r) + f;
      return total;
    }, flows);
    return { npv, irr: irr * 100 };
  } catch (e) {
    return { npv, irr: null, reason: e.message };
  }
}
