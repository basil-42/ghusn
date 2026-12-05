import { describe, expect, it } from "vitest";
import {
  PHONE_COUNTRIES_FIRST,
  composePhone,
  formatPhone,
  internalEmailForPhone,
  isPhoneCountry,
  normalizePhone,
  phoneCountries,
  phoneProblem,
  toLatinDigits,
} from "../src";

describe("normalizePhone", () => {
  it.each([
    ["0912345678", "+249912345678"],
    ["912345678", "+249912345678"],
    ["+249 91 234 5678", "+249912345678"],
    ["00249912345678", "+249912345678"],
    ["٠٩١٢٣٤٥٦٧٨", "+249912345678"],
    ["۰۹۱۲۳۴۵۶۷۸", "+249912345678"],
    ["  0912-345-678 ", "+249912345678"],
    ["+974 5500 0000", "+97455000000"],
  ])("%s → %s", (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it.each(["", "abc", "12", "091234567890123", "+249 12"])("rejects %j", (input) => {
    expect(normalizePhone(input)).toBeNull();
  });
});

describe("helpers", () => {
  it("converts Arabic-Indic digits", () => {
    expect(toLatinDigits("٠١٢٣٤٥٦٧٨٩")).toBe("0123456789");
  });
  it("builds an undeliverable internal email", () => {
    expect(internalEmailForPhone("+249912345678")).toBe("249912345678@phone.ghusn.invalid");
  });
});

describe("formatPhone", () => {
  it("groups an E.164 number for display", () => {
    expect(formatPhone("+249912345678")).toBe("+249 91 234 5678");
    expect(formatPhone("+97455123344")).toBe("+974 5512 3344");
    expect(formatPhone("abc")).toBe("abc");
  });
});

describe("composePhone (D-188)", () => {
  it.each([
    ["SD", "0912345678", "+249912345678"],
    ["SD", "912345678", "+249912345678"],
    ["SD", "٠٩١٢٣٤٥٦٧٨", "+249912345678"],
    ["SD", "249912345678", "+249912345678"],
    ["QA", "55000000", "+97455000000"],
    ["QA", "+974 5500 0000", "+97455000000"],
    ["QA", "00974 5500 0000", "+97455000000"],
    ["SD", "+249 91 234 5678", "+249912345678"],
    ["GB", "+44 7911 123456", "+447911123456"],
    ["EG", "01001234567", "+201001234567"],
  ] as const)("%s %s → %s", (country, input, expected) => {
    expect(composePhone(country, input)).toBe(expected);
  });

  it.each([
    ["SD", ""],
    ["SD", "09123"],
    ["QA", "0912345678"],
    ["SD", "abc"],
    // مفتاح دولة غير المختارة يُرفض (D-191)
    ["SD", "+974 5500 0000"],
    ["SD", "00974 5500 0000"],
    ["QA", "+249912345678"],
  ] as const)("%s %s → null", (country, input) => {
    expect(composePhone(country, input)).toBeNull();
  });

  it("lists every country with its calling code, and the short list is valid", () => {
    const all = phoneCountries();
    expect(all.find((c) => c.code === "SD")?.dial).toBe("249");
    for (const c of PHONE_COUNTRIES_FIRST) expect(isPhoneCountry(c)).toBe(true);
    expect(isPhoneCountry("XX")).toBe(false);
    // محذوفة من القائمة والبحث (D-192)
    expect(all.some((c) => c.code === "IL")).toBe(false);
    expect(isPhoneCountry("IL")).toBe(false);
  });
});

describe("phoneProblem (D-188)", () => {
  it.each([
    ["SD", "", null],
    ["SD", "0912345678", null],
    ["SD", "09123", "SHORT"],
    ["QA", "5500", "SHORT"],
    ["SD", "+9745500", "SHORT"],
    ["SD", "09123456789999", "INVALID"],
    ["SD", "+974 5500 0000", "COUNTRY"],
    ["QA", "00249912345678", "COUNTRY"],
    ["QA", "+974 5500 0000", null],
  ] as const)("%s %s → %s", (country, input, expected) => {
    expect(phoneProblem(country, input)).toBe(expected);
  });
});
