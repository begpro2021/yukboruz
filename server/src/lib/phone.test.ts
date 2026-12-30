import { describe, expect, it } from "vitest";
import { normalizePhone } from "./phone.js";
import { HttpError } from "../middleware/errors.js";

describe("normalizePhone", () => {
  it("normalizes Uzbek phone numbers with or without a plus sign", () => {
    expect(normalizePhone("+998 (90) 123-45-67")).toBe("+998901234567");
    expect(normalizePhone("998901234567")).toBe("+998901234567");
  });

  it("adds the country code to a local number", () => {
    for (const typed of ["90 123 45 67", "8 90 123 45 67", "0901234567", "00998901234567", "8 998 90 123 45 67", "0 998 90 123 45 67", "+8998901234567"]) {
      expect(normalizePhone(typed)).toBe("+998901234567");
    }
  });

  it("keeps foreign numbers and rejects Uzbek numbers of the wrong length", () => {
    expect(normalizePhone("+7 701 123 45 67")).toBe("+77011234567");
    for (const typed of ["+99890123456", "+9989012345678", "12345678901234567", "901234567890123456"]) {
      expect(() => normalizePhone(typed)).toThrow(HttpError);
    }
  });

  it("rejects malformed numbers with a client error", () => {
    try {
      normalizePhone("not a phone");
      throw new Error("Expected an invalid phone error.");
    } catch (error) {
      expect(error).toBeInstanceOf(HttpError);
      expect((error as HttpError).status).toBe(400);
    }
  });
});
