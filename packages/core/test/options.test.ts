import { describe, expect, it } from "vitest";
import { optionKey, suggestOptionEn } from "../src";

describe("suggestOptionEn (D-177)", () => {
  it("keeps Latin text and numbers as they are", () => {
    expect(suggestOptionEn("SIZE", " XL ")).toBe("XL");
    expect(suggestOptionEn("VOLUME", "50ml")).toBe("50ml");
  });
  it("converts Arabic units after a number", () => {
    expect(suggestOptionEn("VOLUME", "100 مل")).toBe("100 ml");
    expect(suggestOptionEn("VOLUME", "٢٥٠ غ")).toBe("250 g");
    expect(suggestOptionEn("VOLUME", "1.5 لتر")).toBe("1.5 L");
  });
  it("translates common words whatever the spelling", () => {
    expect(suggestOptionEn("COLOR", "احمر")).toBe("Red");
    expect(suggestOptionEn("COLOR", "أحمر ")).toBe("Red");
    expect(suggestOptionEn("SIZE", "متوسطة")).toBe("Medium");
    expect(suggestOptionEn("SIZE", "كبيرة جداً")).toBe("Extra large");
  });
  it("returns null for unknown words", () => {
    expect(suggestOptionEn("COLOR", "زهرة البرتقال")).toBeNull();
    expect(suggestOptionEn("COLOR", "  ")).toBeNull();
  });
  it("matches spelling variants with one key", () => {
    expect(optionKey("أحمر")).toBe(optionKey(" احمر"));
  });
});
