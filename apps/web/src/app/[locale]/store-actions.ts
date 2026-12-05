"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { CARD_FROM_MAX, CARD_MESSAGE_MAX, normalizeLocation } from "@ghusn/core";
import { z } from "zod";
import { formatAmount } from "@/lib/format";
import {
  MAX_LINE_QTY,
  MAX_ORDER_LINES,
  OrderError,
  createWebOrder,
  findOrderToken,
  quoteCart,
  submitPaymentProof,
} from "@/lib/orders";
import { imageUrl } from "@/lib/product-images";
import { SlidingWindowLimiter, clientIp } from "@/lib/rate-limit";
import { verifyTurnstile } from "@/lib/turnstile";
import { prisma } from "@ghusn/db";

const items = z
  .array(z.object({ variantId: z.string().min(1).max(40), qty: z.number().int().min(1).max(MAX_LINE_QTY) }))
  .max(MAX_ORDER_LINES);

const wrapTier = z.enum(["REGULAR", "PREMIUM"]).nullable();

/** أسعار وتوفر السلة الآن (لا تكلفة ولا كميات)، مع أسعار التغليف لهذه السلة والمختار منها (D-165). */
export async function quoteCartAction(locale: string, input: unknown, tier: unknown = null) {
  const parsed = items.safeParse(input);
  const wrap = wrapTier.safeParse(tier);
  if (!parsed.success) {
    return { lines: [], subtotalSdg: "0", wrapOptions: [], wrap: null, totalSdg: "0", allAvailable: false };
  }
  const q = await quoteCart(locale, parsed.data, wrap.success ? wrap.data : null);
  return {
    ...q,
    lines: q.lines.map(({ imageKey, ...l }) => ({ ...l, imageUrl: imageKey ? imageUrl(imageKey, "thumb") : null })),
  };
}

const orderSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9]{20,32}$/),
    locale: z.enum(["ar", "en"]),
    customerName: z.string().trim().min(2).max(80),
    phone: z.string().trim().min(6).max(20),
    fulfillment: z.enum(["DELIVERY", "PICKUP"]),
    city: z.enum(["KHARTOUM", "BAHRI", "OMDURMAN"]).nullable(),
    address: z.string().trim().max(300).nullable(),
    /** إحداثيات من «حدّد موقعي» أو رابط خرائط ملصوق (D-163) — يُتحقق منه بـ normalizeLocation */
    location: z.string().trim().max(1000).nullable(),
    recipientName: z.string().trim().max(80).nullable(),
    recipientPhone: z.string().trim().max(20).nullable(),
    note: z.string().trim().max(300).nullable(),
    // كل الطلبات ببنكك مسبقاً (D-185)
    payment: z.literal("BANKAK"),
    wrapTier,
    cardMessage: z.string().trim().max(CARD_MESSAGE_MAX).nullable(),
    cardDesignId: z.string().min(1).max(40).nullable(),
    cardFrom: z.string().trim().max(CARD_FROM_MAX).nullable(),
    items,
    expectedTotalSdg: z.string().regex(/^\d{1,12}$/),
    /** رمز Turnstile (D-186) — يُتحقق منه في الخادم إن كان مفعّلاً */
    turnstileToken: z.string().max(2048).nullable().optional(),
  })
  .refine((o) => o.fulfillment === "PICKUP" || !!o.city, { path: ["address"] })
  .refine((o) => o.fulfillment === "PICKUP" || !!normalizeLocation(o.location), { path: ["location"] });

export type OrderResult =
  | { ok: true; number: string; trackingToken: string; totalSdg: string; holdUntil: string }
  | { ok: false; code: string; params?: Record<string, string> };

// حماية من الإغراق: 5 طلبات لكل عنوان خلال 10 دقائق (خادم واحد — D-31)
const limiter = new SlidingWindowLimiter(5, 10 * 60 * 1000);

export async function createOrderAction(input: unknown): Promise<OrderResult> {
  const parsed = orderSchema.safeParse(input);
  if (!parsed.success) {
    const path = parsed.error.issues[0]?.path[0];
    const code =
      path === "address"
        ? "ADDRESS"
        : path === "location"
          ? "LOCATION"
          : path === "customerName"
            ? "NAME"
            : path === "cardMessage" || path === "cardFrom"
              ? "CARD_TOO_LONG"
              : "INVALID";
    return { ok: false, code };
  }
  const ip = clientIp(await headers());
  if (limiter.isLimited(ip)) return { ok: false, code: "RATE_LIMIT" };
  // التحقق من الإنسان (D-186) — إلا لإعادة إرسال طلب أُنشئ فعلاً (شبكة ضعيفة: نفس المعرّف، والرمز استُهلك)
  const { turnstileToken, ...data } = parsed.data;
  const resent = await prisma.order.findUnique({ where: { id: data.id }, select: { id: true } });
  if (!resent && (await verifyTurnstile(turnstileToken, ip)) === "failed") {
    limiter.hit(ip);
    return { ok: false, code: "BOT_CHECK" };
  }
  const blank = (v: string | null) => v || null;
  try {
    const r = await createWebOrder({
      ...data,
      address: blank(data.address),
      locationUrl: data.fulfillment === "DELIVERY" ? normalizeLocation(data.location) : null,
      recipientName: blank(data.recipientName),
      recipientPhone: blank(data.recipientPhone),
      note: blank(data.note),
      cardMessage: blank(data.cardMessage),
      cardFrom: blank(data.cardFrom),
    });
    limiter.hit(ip);
    return {
      ok: true,
      number: r.number,
      trackingToken: r.trackingToken,
      totalSdg: r.totalSdg,
      holdUntil: (r.holdUntil ?? new Date()).toISOString(),
    };
  } catch (e) {
    if (e instanceof OrderError) {
      // المبالغ في الرسائل بفاصل الآلاف (185,000)
      const params = Object.fromEntries(
        Object.entries(e.params).map(([k, v]) => [k, k === "total" || k === "limit" ? formatAmount(v, 0) : v]),
      );
      return { ok: false, code: e.code, params };
    }
    throw e;
  }
}

export type ProofResult = { ok: true } | { ok: false; code: string };

const proofLimiter = new SlidingWindowLimiter(10, 10 * 60 * 1000);

/** إشعار بنكك من صفحة المتابعة (D-90): الرابط السرّي يكفي للتعريف، وحد للإغراق لكل عنوان. */
export async function submitProofAction(_prev: ProofResult | null, formData: FormData): Promise<ProofResult> {
  const token = String(formData.get("token") ?? "");
  const reference = String(formData.get("reference") ?? "");
  const image = formData.get("image");
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) return { ok: false, code: "PAYMENT_CLOSED" };
  if (!(image instanceof File) || image.size === 0) return { ok: false, code: "IMAGE_REQUIRED" };
  const ip = clientIp(await headers());
  if (proofLimiter.isLimited(ip)) return { ok: false, code: "RATE_LIMIT" };
  proofLimiter.hit(ip);
  try {
    await submitPaymentProof(token, image, reference);
  } catch (e) {
    if (e instanceof OrderError) return { ok: false, code: e.code };
    throw e;
  }
  revalidatePath("/[locale]/o/[token]", "page");
  return { ok: true };
}

const trackLimiter = new SlidingWindowLimiter(10, 10 * 60 * 1000);

/** «تتبّع طلبك»: يعيد رابط المتابعة أو خطأً عاماً واحداً (لا يكشف أيهما خطأ: الرقم أم الهاتف). */
export async function trackOrderAction(
  _prev: { ok: false; code: string } | null,
  formData: FormData,
): Promise<{ ok: false; code: string } | null> {
  const ip = clientIp(await headers());
  if (trackLimiter.isLimited(ip)) return { ok: false, code: "RATE_LIMIT" };
  trackLimiter.hit(ip);
  const number = String(formData.get("number") ?? "").slice(0, 30);
  const phone = String(formData.get("phone") ?? "").slice(0, 20);
  const locale = formData.get("locale") === "en" ? "en" : "ar";
  const token = await findOrderToken(number, phone);
  if (!token) return { ok: false, code: "TRACK_NOT_FOUND" };
  redirect(locale === "en" ? `/en/o/${token}` : `/o/${token}`);
}
