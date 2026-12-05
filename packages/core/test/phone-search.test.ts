import { describe, expect, it } from "vitest";
import { searchPhoneCountries, type PhoneCountryOption } from "../src";

const LIST: PhoneCountryOption[] = [
  { code: "SD", dial: "249", name: "السودان", en: "Sudan" },
  { code: "AE", dial: "971", name: "الإمارات العربية المتحدة", en: "United Arab Emirates" },
  { code: "SA", dial: "966", name: "المملكة العربية السعودية", en: "Saudi Arabia" },
  { code: "JE", dial: "44", name: "جيرسي", en: "Jersey" },
  { code: "GB", dial: "44", name: "المملكة المتحدة", en: "United Kingdom" },
  { code: "IM", dial: "44", name: "جزيرة مان", en: "Isle of Man" },
  { code: "IO", dial: "246", name: "الإقليم البريطاني في المحيط الهندي", en: "British Indian Ocean Territory" },
  { code: "DE", dial: "49", name: "ألمانيا", en: "Germany" },
  { code: "CA", dial: "1", name: "كندا", en: "Canada" },
  { code: "US", dial: "1", name: "الولايات المتحدة", en: "United States" },
];
const codes = (q: string) => searchPhoneCountries(LIST, q).map((c) => c.code);

describe("searchPhoneCountries (D-191)", () => {
  it("returns everything for an empty query", () => {
    expect(codes("  ")).toHaveLength(LIST.length);
  });

  it.each([
    ["امارات", ["AE"]],
    ["الامارات", ["AE"]],
    ["السعوديه", ["SA"]],
    ["المانيا", ["DE"]],
    ["بريطانيا", ["GB"]],
    ["بريط", ["GB", "IO"]],
    ["UK", ["GB"]],
    ["uae", ["AE"]],
    ["germ", ["DE"]],
    ["سود", ["SD"]],
    ["لا توجد", []],
  ])("name %s", (q, expected) => {
    expect(codes(q)).toEqual(expected);
  });

  it("matches the calling code from its start, the main country first", () => {
    expect(codes("44")).toEqual(["GB", "JE", "IM"]);
    expect(codes("+44")).toEqual(["GB", "JE", "IM"]);
    expect(codes("0044")).toEqual(["GB", "JE", "IM"]);
    expect(codes("+1")[0]).toBe("US");
    expect(codes("4")).toEqual(["GB", "DE", "JE", "IM"]);
    expect(codes("2")).toEqual(["SD", "IO"]);
    expect(codes("٢٤٩")).toEqual(["SD"]);
  });
});
