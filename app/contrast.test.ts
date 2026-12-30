import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { onFill } from "@/lib/palette";

/**
 * Every text token against every surface it is written on, in both themes, at
 * WCAG AA's 4.5:1. Read from globals.css, so a new value is judged by itself.
 */
const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");

function tokens(selector: string): Record<string, string> {
  const start = css.indexOf(`\n${selector} {`);
  const block = css.slice(start, css.indexOf("\n}", start)).replace(/\/\*[\s\S]*?\*\//g, "");
  return Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}

type Rgb = [number, number, number];
const light = tokens(":root");
const THEMES = { light, dark: { ...light, ...tokens(".dark") } };

function mix(a: Rgb, share: number, b: Rgb): Rgb {
  return [0, 1, 2].map((i) => a[i]! * share + b[i]! * (1 - share)) as Rgb;
}

function resolve(value: string, vars: Record<string, string>): Rgb {
  const hex = /^#([0-9a-f]{6})$/i.exec(value)?.[1];
  if (hex) return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
  const ref = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
  if (ref && vars[ref]) return resolve(vars[ref], vars);
  const mixed = /^color-mix\(in srgb, (.+?) (\d+)%, (.+)\)$/.exec(value);
  if (mixed) return mix(resolve(mixed[1]!, vars), Number(mixed[2]) / 100, resolve(mixed[3]!, vars));
  throw new Error(`cannot read the colour ${value}`);
}

function luminance(c: Rgb): number {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const SURFACES = ["--bg", "--surface", "--surface-2", "--surface-3"];
/**
 * USER-APPROVED EXCEPTION, 2026-12-27: white on the Store's main button is the
 * approved orange #F2762E (2.8:1), in the light theme. This one pair and these
 * exact colours; anything else on this list needs the user's own yes.
 */
const APPROVED = [{ theme: "light", on: "store button", fill: "#f2762e", text: "#ffffff" }];
const MODULES = ["home", "ads", "budget", "store", "pricing", "reports", "admin"];

describe.each(Object.entries(THEMES))("text contrast, %s", (theme, base) => {
  const color = (name: string, vars = base) => resolve(`var(${name})`, vars);

  it("grey text reads on every surface", () => {
    const low = ["--ink", "--ink-2", "--ink-3"].flatMap((ink) =>
      SURFACES.map((s) => ({ on: `${ink} on ${s}`, r: ratio(color(ink), color(s)) })),
    );
    expect(low.filter((x) => x.r < 4.5)).toEqual([]);
  });

  it("each module's text reads on its tints, and its solid fill carries text", () => {
    const low = MODULES.flatMap((m) => {
      const vars = { ...base, "--module": `var(--m-${m})`, "--module-fill": `var(--m-${m}-fill)`, "--module-ink": `var(--m-${m}-ink)` };
      return [
        ...["--bg", "--surface", "--surface-2", "--module-soft", "--module-soft-2"].map((s) => ({
          on: `${m} ink on ${s}`,
          r: ratio(color("--module-ink", vars), color(s, vars)),
        })),
        { on: `${m} button`, r: ratio(color("--on-module", vars), color("--module-fill", vars)) },
      ];
    });
    const approved = APPROVED.filter((a) => a.theme === theme).map((a) => a.on);
    expect(low.filter((x) => x.r < 4.5 && !approved.includes(x.on))).toEqual([]);
  });

  it("the approved exceptions are still the exact colours approved", () => {
    for (const a of APPROVED.filter((x) => x.theme === theme)) {
      const m = a.on.split(" ")[0];
      expect([base[`--m-${m}-fill`], base["--on-module"]]).toEqual([a.fill, a.text]);
    }
  });

  it("meaning text reads on cards and on its own tint", () => {
    const low = ["pos", "neg", "warn", "ahead", "behind"].flatMap((k) => [
      { on: `${k} on card`, r: ratio(color(`--${k}-ink`), color("--surface")) },
      { on: `${k} on its tint`, r: ratio(color(`--${k}-ink`), mix(color(`--${k}`), 0.15, color("--surface"))) },
    ]);
    low.push({ on: "red button", r: ratio(color("--on-fill"), color("--neg-fill")) });
    expect(low.filter((x) => x.r < 4.5), theme).toEqual([]);
  });

  it("text written on a palette fill reads (onFill)", () => {
    const fills = Object.keys(base).filter((t) => /^--(series|product|type)-/.test(t));
    fills.push("--instagram", "--facebook", "--tiktok", "--snapchat", "--google", "--pos", "--warn", "--neg", "--ink-3");
    const low = fills.map((t) => ({ on: t, r: ratio(resolve(onFill(`var(${t})`), base), color(t)) }));
    expect(low.filter((x) => x.r < 4.5)).toEqual([]);
  });
});
