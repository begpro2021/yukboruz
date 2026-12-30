import { describe, expect, it } from "vitest";
import { formatUzs, relativeDate } from "./format";

describe("format", () => {
  it("groups the amount the Uzbek way and keeps the currency label", () => {
    expect(formatUzs(5_400_000)).toBe("5\u00a0400\u00a0000 so'm");
    expect(formatUzs(900)).toBe("900 so'm");
  });

  it("names the month in Uzbek in every browser", () => {
    expect(relativeDate(new Date(2026, 11, 30, 7, 5).toISOString())).toBe("30-dekabr, 07:05");
    expect(relativeDate(null)).toBe("Sana ko'rsatilmagan");
  });
});
