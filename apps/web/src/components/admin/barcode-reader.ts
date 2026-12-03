"use client";

/**
 * تشغيل قارئ الباركود بالكاميرا (ZXing) على عنصر فيديو — مشترك بين قارئ الجرد (D-112) وزر «مسح» (D-175).
 * المكتبة تُحمَّل عند أول تشغيل فقط. الرمز الثابت أمام الكاميرا يُرسل مرة واحدة؛ إن غاب ثانية ثم عاد يُرسل.
 */
export interface ReaderControls {
  stop: () => void;
  /** الإضاءة إن دعمها الجوال (Android غالباً؛ لا يدعمها Safari) */
  switchTorch?: (on: boolean) => Promise<void>;
}

export class CameraError extends Error {}

export async function startBarcodeReader(
  video: HTMLVideoElement,
  onCode: (code: string) => void,
): Promise<ReaderControls> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new CameraError("الكاميرا غير متاحة في هذا المتصفح — اكتبي الرقم يدوياً.");
  }
  const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
    import("@zxing/browser"),
    import("@zxing/library"),
  ]);
  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128,
  ]);
  const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 150 });
  // تأكيد القراءة (D-179): الرقم يُقبل حين يُقرأ مرتين متتاليتين — يمنع القراءات الجزئية الخاطئة
  let candidate: { code: string; at: number } | null = null;
  let last: { code: string; at: number } | null = null;
  let live = true;
  try {
    const controls = await reader.decodeFromConstraints(
      { video: { facingMode: { ideal: "environment" } }, audio: false },
      video,
      (result) => {
        if (!result || !live) return;
        const code = result.getText().trim();
        const now = Date.now();
        const confirmed = candidate && candidate.code === code && now - candidate.at < 1500;
        candidate = { code, at: now };
        if (!confirmed) return;
        const same = last && last.code === code && now - last.at < 1000;
        last = { code, at: now };
        if (same) return;
        navigator.vibrate?.(60);
        onCode(code);
      },
    );
    return {
      stop: () => {
        live = false;
        controls.stop();
      },
      switchTorch: controls.switchTorch,
    };
  } catch (e) {
    live = false;
    throw new CameraError(
      (e as Error).name === "NotAllowedError"
        ? "لم يُسمح بالكاميرا — اسمحي بها من إعدادات المتصفح، أو اكتبي الرقم يدوياً."
        : "تعذّر تشغيل الكاميرا — اكتبي الرقم يدوياً أو استخدمي قارئ الباركود.",
    );
  }
}
