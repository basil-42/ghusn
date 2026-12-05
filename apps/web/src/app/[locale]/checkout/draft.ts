import type { CardState, Tier } from "./wrap-card";

/**
 * مسودة إتمام الطلب في المتصفح (D-188): ما كتبه العميل يبقى بعد أي خطأ، وبعد «تعديل» من خطوة الدفع،
 * وبعد إعادة تحميل الصفحة أو العودة من تطبيق بنكك. تُمسح بعد تأكيد الطلب، وتُهمل بعد أسبوع.
 * على جهاز العميل فقط — لا تُرسل لأي مكان.
 */
export interface CheckoutDraft {
  customerName: string;
  phoneCountry: string;
  phone: string;
  fulfillment: "DELIVERY" | "PICKUP";
  /** قيمة حقل الموقع كما يرسلها النموذج: «lat,lng» أو رابط ملصوق */
  location: string;
  address: string;
  note: string;
  gift: boolean;
  recipientName: string;
  recipientPhone: string;
  wrapTier: Tier | null;
  card: CardState;
}

const KEY = "ghusn.checkout";
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export const EMPTY_DRAFT: CheckoutDraft = {
  customerName: "",
  phoneCountry: "SD",
  phone: "",
  fulfillment: "DELIVERY",
  location: "",
  address: "",
  note: "",
  gift: false,
  recipientName: "",
  recipientPhone: "",
  wrapTier: null,
  card: { on: false, designId: null, message: "", from: "" },
};

export function readDraft(): CheckoutDraft {
  if (typeof window === "undefined") return EMPTY_DRAFT;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return EMPTY_DRAFT;
    const saved = JSON.parse(raw) as { at?: number; d?: Partial<CheckoutDraft> };
    if (!saved.d || typeof saved.at !== "number" || Date.now() - saved.at > MAX_AGE_MS) return EMPTY_DRAFT;
    const d = { ...EMPTY_DRAFT, ...saved.d, card: { ...EMPTY_DRAFT.card, ...saved.d.card } };
    // قيم من نسخة أقدم أو عُبث بها: نعود للافتراضي بدل كسر النموذج
    if (d.fulfillment !== "DELIVERY" && d.fulfillment !== "PICKUP") d.fulfillment = "DELIVERY";
    if (d.wrapTier !== "REGULAR" && d.wrapTier !== "PREMIUM") d.wrapTier = null;
    return d;
  } catch {
    return EMPTY_DRAFT;
  }
}

export function saveDraft(d: CheckoutDraft) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), d }));
  } catch {
    /* التخزين غير متاح (تصفح خاص ممتلئ) — النموذج يعمل بدونه */
  }
}

export function clearDraft() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* لا شيء */
  }
}
