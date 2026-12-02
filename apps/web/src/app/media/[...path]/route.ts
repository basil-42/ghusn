import { isSafeKey, storage } from "@/lib/storage";

/**
 * يقدّم الصور المخزّنة محلياً. المفاتيح مشتقة من محتوى الملف، لذلك تُخزَّن مؤقتاً للأبد.
 * عند النشر تُقدَّم من R2 عبر media.ghusn.store بدل هذا المسار.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const key = (await params).path.join("/");
  // «private/» (صور فواتير المصاريف) لا تُقدَّم من هنا — لها مسار يفحص الصلاحية
  if (!isSafeKey(key) || !key.endsWith(".webp") || key.startsWith("private/")) {
    return new Response("Not found", { status: 404 });
  }
  // المقاس المتوسط يُولَّد لما رُفع بعد D-101 (البانرات) وD-105 (المنتجات) فقط، والعريض (2000) لأغلفة المناسبات
  // بعد D-169؛ صورة أقدم تُقدَّم بمقاسها الكبير (1200)
  const body =
    (await storage.get(key)) ??
    (/-(800|2000)\.webp$/.test(key) ? await storage.get(key.replace(/-(800|2000)\.webp$/, "-1200.webp")) : null);
  if (!body) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
