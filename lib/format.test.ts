import { describe, expect, it } from "vitest";
import { dateTimeLabel, fxRate, int, isoDate, num, pct, pct1, relativeTime, roas, sar, signedInt, signedPct, usd, plural, sarBare } from "@/lib/format";

/**
 * The dash is load-bearing: `—` means "no value", and a real `0` must never
 * render as one (nor the reverse). Most of these guard that boundary.
 */
describe("sarBare — a SAR amount under a (SAR) header", () => {
  it("prints exactly 2 decimals, grouped, with no unit; dash for null", () => {
    expect(sarBare(131.95)).toBe("131.95");
    expect(sarBare(1227.6)).toBe("1,227.60");
    expect(sarBare(0)).toBe("0.00");
    expect(sarBare(null)).toBe("—");
  });
});

describe("usd / sar / int — null vs zero", () => {
  it("renders a real zero, dashes a missing one", () => {
    expect(usd(0)).toBe("$0.00");
    expect(usd(null)).toBe("—");
    expect(usd(undefined)).toBe("—");
    expect(usd(Number.NaN)).toBe("—");
    expect(int(0)).toBe("0");
    expect(int(null)).toBe("—");
    expect(sar(0)).toBe("0.00\u00a0SAR");
    expect(sar(null)).toBe("—");
  });

  it("groups thousands and keeps two decimals for money", () => {
    expect(usd(1234.5)).toBe("$1,234.50");
    expect(int(1234567)).toBe("1,234,567");
    expect(sar(1234.5)).toBe("1,234.50\u00a0SAR");
  });

  it("negatives keep their sign", () => {
    expect(usd(-50)).toBe("-$50.00");
  });
});

describe("num — up to 2dp, for values whose precision we don't control", () => {
  it("keeps decimals int() would have rounded away", () => {
    expect(num(12.5)).toBe("12.5");
    expect(num(12.34)).toBe("12.34");
    expect(int(12.5)).toBe("13"); // …which is exactly the difference
  });

  it("drops trailing zeros and still dashes null", () => {
    expect(num(12.0)).toBe("12");
    expect(num(1234.5)).toBe("1,234.5");
    expect(num(null)).toBe("—");
  });
});

describe("roas — the × suffix and the undefined case", () => {
  it("formats to 2dp with ×", () => {
    expect(roas(2)).toBe("2.00×");
    expect(roas(0)).toBe("0.00×"); // a real zero ROAS is a result, not a gap
  });
  it("dashes an undefined ROAS (no spend ⇒ not computable)", () => {
    expect(roas(null)).toBe("—");
    expect(roas(undefined)).toBe("—");
  });
});

describe("pct / pct1 / signedPct", () => {
  it("pct keeps the percent style, pct1 fixes the decimals", () => {
    expect(pct(0)).toBe("0.00%");
    expect(pct(null)).toBe("—");
    expect(pct1(0.1234)).toBe("12.3%"); // 1dp by default
    expect(pct1(0.1234, 2)).toBe("12.34%");
    expect(pct1(0.1234, 0)).toBe("12%");
    expect(pct1(null)).toBe("—");
  });

  it("signedPct leads with + or a real MINUS SIGN, not a hyphen", () => {
    expect(signedPct(0.183)).toBe("+18.3%");
    // U+2212, not "-": at these sizes a hyphen is hard to see at all.
    expect(signedPct(-0.08)).toBe("−8.0%");
    expect(signedPct(-0.08).startsWith("-")).toBe(false);
  });

  it("signedPct leaves zero unsigned — '+0.0%' reads as a change that isn't", () => {
    expect(signedPct(0)).toBe("0.0%");
    expect(signedPct(0.0000001)).toBe("0.0%");
  });

  it("signedPct honours the decimal count and dashes null", () => {
    expect(signedPct(0.183, 0)).toBe("+18%");
    expect(signedPct(null)).toBe("—");
  });
});

describe("plural", () => {
  it("gets the singular case right — the one that used to read '1 orders'", () => {
    expect(plural(1, "order")).toBe("1 order");
    expect(plural(0, "order")).toBe("0 orders");
    expect(plural(2, "order")).toBe("2 orders");
  });
  it("groups the count and takes an irregular plural", () => {
    expect(plural(1234, "row")).toBe("1,234 rows");
    expect(plural(2, "entry", "entries")).toBe("2 entries");
  });
});

describe("compact money renders the SAME on the server and in the browser (W2-10)", () => {
  // Node's ICU formats a compact CURRENCY with the currency's 2-digit minimum
  // clamped to the 1-digit maximum — "$78.0" — while browsers render "$78".
  // The Dashboard's product donut hydrated with that mismatch ("$78" vs
  // "$78.0") and React threw its server HTML away. An explicit minimum of 0
  // makes both engines agree.
  it("whole values carry no trailing .0", async () => {
    const { usdCompact, sarCompact } = await import("@/lib/format");
    expect(usdCompact(78)).toBe("$78");
    expect(usdCompact(77.96)).toBe("$78");
    expect(usdCompact(1000)).toBe("$1K");
    expect(usdCompact(1234)).toBe("$1.2K");
    expect(sarCompact(78)).toBe("78\u00a0SAR"); // a no-break space, so the unit never wraps away
    expect(sarCompact(25_400)).toBe("25.4K\u00a0SAR");
  });
});

describe("signedInt — count deltas with the same minus as signedPct", () => {
  it("signs non-zero values and leaves zero bare", () => {
    expect(signedInt(20)).toBe("+20");
    expect(signedInt(-1844)).toBe("−1,844");
    expect(signedInt(0)).toBe("0");
    expect(signedInt(0.4)).toBe("0");
  });
  it("renders null as a dash", () => {
    expect(signedInt(null)).toBe("—");
    expect(signedInt(Number.NaN)).toBe("—");
  });
});

describe("isoDate — a timestamp shows its BUSINESS day (KSA), a calendar date never shifts", () => {
  // A batch uploaded at 00:47 KSA on Nov 1 is 21:47Z on Oct 31: the UTC day
  // put it under the previous date in Upload ads / Upload orders history.
  it("a timestamp reads as the KSA day", () => {
    expect(isoDate(new Date("2026-10-31T21:47:00Z"))).toBe("2026-11-01");
    expect(isoDate("2026-10-31T21:47:00.000Z")).toBe("2026-11-01");
    expect(isoDate(new Date("2026-10-31T20:59:59Z"))).toBe("2026-10-31");
  });

  it("a calendar date is already a day — returned untouched", () => {
    expect(isoDate("2026-10-31")).toBe("2026-10-31");
    expect(isoDate("2026-01-01")).toBe("2026-01-01");
    expect(isoDate("2028-02-29")).toBe("2028-02-29");
  });

  it("nothing, or nonsense, is a dash", () => {
    expect(isoDate(null)).toBe("—");
    expect(isoDate("not a date")).toBe("—");
  });
});

describe("fxRate — the USD→SAR rate at its stored 4dp, never fewer than 2", () => {
  it("keeps every stored digit and pads the peg to 2", () => {
    expect(fxRate(3.7725)).toBe("3.7725");
    expect(fxRate(3.77)).toBe("3.77");
    expect(fxRate(3.75)).toBe("3.75");
    expect(fxRate(3.7)).toBe("3.70");
    expect(fxRate(100)).toBe("100.00");
  });
  it("null and NaN are a dash, never a fabricated zero", () => {
    expect(fxRate(null)).toBe("—");
    expect(fxRate(Number.NaN)).toBe("—");
  });
});

describe("times read the same on the server and in the browser", () => {
  it("relativeTime measures from the `now` it is given", () => {
    const at = "2026-12-26T10:00:00Z";
    expect(relativeTime(at, Date.parse("2026-12-26T10:55:00Z"))).toBe("55m ago");
    expect(relativeTime(at, Date.parse("2026-12-26T10:56:00Z"))).toBe("56m ago");
    expect(relativeTime(null, 0)).toBe("—");
  });

  it("dateTimeLabel is Riyadh time whatever the machine's zone, with plain spaces", () => {
    expect(dateTimeLabel("2026-12-25T22:06:00Z")).toBe("Dec 26, 2026, 1:06 AM");
  });
});
