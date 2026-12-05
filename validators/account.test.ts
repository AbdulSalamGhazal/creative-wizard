import { describe, expect, it } from "vitest";
import { setUsdToSarRateSchema } from "./account";

const ID = "00000000-0000-4000-8000-000000000001";
const parse = (rate: unknown) => setUsdToSarRateSchema.safeParse({ id: ID, rate });

describe("the brand's USD→SAR rate", () => {
  it("takes a real rate, typed as text too", () => {
    expect(parse("3.75").success).toBe(true);
    expect(parse(0.0001).success).toBe(true);
  });

  it("refuses a rate that rounds to 0 at four decimals — it would read as the default (audit, 2026-12-05)", () => {
    const r = parse(0.00004);
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toBe("The rate must be at least 0.0001");
  });

  it("refuses 0, negatives and more than 100", () => {
    expect(parse(0).success).toBe(false);
    expect(parse(-1).success).toBe(false);
    expect(parse(100.5).success).toBe(false);
  });
});
