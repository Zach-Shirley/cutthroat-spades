import { describe, expect, it } from "vitest";
import { dailyLabel, dailySeed, dateKey } from "../src/ui/daily";

describe("daily deal seed", () => {
  it("is deterministic for a date", () => {
    expect(dailySeed("2026-12-04")).toBe(dailySeed("2026-12-04"));
  });
  it("differs across dates", () => {
    const seeds = new Set(["2026-12-03", "2026-12-04", "2026-12-05", "2027-01-01"].map(dailySeed));
    expect(seeds.size).toBe(4);
  });
  it("is a uint32", () => {
    const s = dailySeed("2026-12-04");
    expect(Number.isInteger(s) && s >= 0 && s <= 0xffffffff).toBe(true);
  });
  it("formats local dates", () => {
    expect(dateKey(new Date(2026, 11, 4))).toBe("2026-12-04");
    expect(dailyLabel("2026-12-04")).toBe("Dec 4");
  });
});
