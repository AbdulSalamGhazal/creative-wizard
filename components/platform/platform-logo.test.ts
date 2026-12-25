import { describe, expect, it } from "vitest";
import { AD_NETWORKS } from "@/lib/campaign";
import { ALL_PLATFORMS, PLATFORM_LABEL } from "@/lib/palette";
import { PLATFORM_MARK } from "@/components/platform/platform-marks";
import { isPlatformSeries } from "@/components/platform/platform-logo";

describe("platform marks", () => {
  it("every platform and ad network has an official mark", () => {
    for (const key of [...ALL_PLATFORMS, ...AD_NETWORKS]) {
      expect(PLATFORM_MARK[key], key).toMatch(/^M/i);
    }
  });

  it("a series is a platform only when both its key and its name say so", () => {
    for (const p of ALL_PLATFORMS) expect(isPlatformSeries(p, PLATFORM_LABEL[p])).toBe(true);
    expect(isPlatformSeries("google", "Google ➤ Broad")).toBe(false);
    expect(isPlatformSeries("toString", "toString")).toBe(false);
  });
});
