import { toLatinDigits } from "@ghusn/core";

/**
 * قارئ الباركود (USB/بلوتوث) يكتب كلوحة مفاتيح بسرعة ثم يضغط Enter (D-179). نميّزه من سرعة الكتابة:
 * متوسط أقل من 35ms بين الأحرف لأربعة أحرف فأكثر — لا يكتب إنسان بهذه السرعة.
 */
export function createScannerDetector() {
  let times: number[] = [];
  return {
    /** يُستدعى في onKeyDown لكل حرف */
    key(e: { key: string }) {
      if (e.key.length !== 1) return;
      const now = performance.now();
      // توقف طويل = بداية إدخال جديد
      if (times.length && now - times[times.length - 1]! > 300) times = [];
      times.push(now);
    },
    /** هل الإدخال الحالي من القارئ؟ */
    isScanner(): boolean {
      if (times.length < 4) return false;
      const avg = (times[times.length - 1]! - times[0]!) / (times.length - 1);
      return avg < 35;
    },
    reset() {
      times = [];
    },
  };
}

/** أرقام عربية (لوحة مفاتيح بالعربي مع القارئ) ← لاتينية، بلا مسافات */
export const cleanScan = (raw: string) => toLatinDigits(raw).trim();
