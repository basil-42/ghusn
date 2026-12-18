"use client";

import { formatAmount, formatMargin } from "@/lib/format";
import { useEffect, useMemo, useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { previewPromotionAction, savePromotionAction } from "./actions";

type Scope = "ALL" | "CATEGORY" | "PRODUCTS";

export interface PromotionFormValues {
  nameAr: string;
  nameEn: string;
  kind: "PERCENT" | "FREE_WRAP";
  percent: string;
  minTotalSdg: string;
  maxWrapSize: "SMALL" | "MEDIUM" | "LARGE";
  scope: Scope;
  categoryIds: string[];
  productIds: string[];
  from: string;
  to: string;
  inStore: boolean;
  online: boolean;
  occasion: string;
}

type Preview = Awaited<ReturnType<typeof previewPromotionAction>>;

const SCOPES: [Scope, string][] = [
  ["CATEGORY", "قسم"],
  ["PRODUCTS", "منتجات محددة"],
  ["ALL", "كل الأصناف"],
];

const WRAP_SIZES: ["SMALL" | "MEDIUM" | "LARGE", string][] = [
  ["SMALL", "الصغير فقط"],
  ["MEDIUM", "الصغير والوسط"],
  ["LARGE", "كل الأحجام"],
];

const seg = (on: boolean) =>
  cn(
    "min-h-11 rounded-xl border px-4 text-sm font-semibold",
    on ? "border-forest bg-forest text-ivory" : "border-border bg-card hover:bg-muted",
  );

/**
 * إنشاء عرض أو تعديله قبل بدايته (D-212). فحص الهامش يتحدث مع كل تغيير في النطاق والنسبة:
 * كم صنفاً سليماً، وكم تحت 15% (تنبيه)، وكم تحت التكلفة (يُستثنى تلقائياً عند البيع).
 */
export function PromotionForm({
  id,
  initial,
  categories,
  products,
  occasions,
}: {
  id: string | null;
  initial: PromotionFormValues;
  categories: { id: string; nameAr: string }[];
  products: { id: string; nameAr: string; category: string }[];
  /** مناسبات العروض السابقة — للاختيار السريع */
  occasions: string[];
}) {
  const [v, setV] = useState(initial);
  const pct = v.kind === "PERCENT";
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [preview, setPreview] = useState<Preview>(null);
  const [productQuery, setProductQuery] = useState("");
  const set = <K extends keyof PromotionFormValues>(k: K, value: PromotionFormValues[K]) =>
    setV((s) => ({ ...s, [k]: value }));
  const toggle = (k: "categoryIds" | "productIds", itemId: string) =>
    setV((s) => ({
      ...s,
      [k]: s[k].includes(itemId) ? s[k].filter((x) => x !== itemId) : [...s[k], itemId],
    }));

  // فحص الهامش: بعد توقف الكتابة قليلاً
  const percent = Number(v.percent);
  const target = JSON.stringify({ scope: v.scope, categoryIds: v.categoryIds, productIds: v.productIds, percent });
  useEffect(() => {
    const t = setTimeout(async () => {
      setPreview(await previewPromotionAction(JSON.parse(target)).catch(() => null));
    }, 350);
    return () => clearTimeout(t);
  }, [target]);

  const shownProducts = useMemo(() => {
    const q = productQuery.trim();
    const list = q ? products.filter((p) => p.nameAr.includes(q) || p.category.includes(q)) : products;
    // المختارة أولاً
    return [...list]
      .sort((a, b) => Number(v.productIds.includes(b.id)) - Number(v.productIds.includes(a.id)))
      .slice(0, 80);
  }, [products, productQuery, v.productIds]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await savePromotionAction(id, { ...v, percent: v.percent });
      if (r?.error) setError(r.error);
    });
  }

  return (
    <form onSubmit={submit} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:items-start">
      <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label="نوع العرض">
          <button type="button" className={seg(pct)} aria-pressed={pct} onClick={() => set("kind", "PERCENT")}>
            تخفيض بنسبة
          </button>
          <button type="button" className={seg(!pct)} aria-pressed={!pct} onClick={() => set("kind", "FREE_WRAP")}>
            تغليف مجاني فوق مبلغ
          </button>
        </div>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-semibold">اسم العرض (يراه العميل)</span>
          <Input
            value={v.nameAr}
            onChange={(e) => set("nameAr", e.target.value)}
            placeholder="مثال: عيد الأم — عطور"
            maxLength={80}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-sm font-semibold">الاسم بالإنجليزي (اختياري — للمتجر الإنجليزي)</span>
          <Input value={v.nameEn} onChange={(e) => set("nameEn", e.target.value)} dir="ltr" maxLength={80} />
        </label>

        {pct ? (
          <>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-semibold">على</legend>
              <div className="flex flex-wrap gap-2">
                {SCOPES.map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    className={seg(v.scope === k)}
                    onClick={() => set("scope", k)}
                    aria-pressed={v.scope === k}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {v.scope === "CATEGORY" ? (
                <div className="flex flex-wrap gap-2">
                  {categories.map((c) => (
                    <label
                      key={c.id}
                      className={cn(
                        "flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm font-semibold",
                        v.categoryIds.includes(c.id) ? "border-forest bg-sage/10" : "border-border",
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={v.categoryIds.includes(c.id)}
                        onChange={() => toggle("categoryIds", c.id)}
                        className="size-4 accent-forest"
                      />
                      {c.nameAr}
                    </label>
                  ))}
                </div>
              ) : null}
              {v.scope === "PRODUCTS" ? (
                <div className="flex flex-col gap-2">
                  <Input
                    value={productQuery}
                    onChange={(e) => setProductQuery(e.target.value)}
                    placeholder="ابحثي باسم المنتج أو القسم"
                    aria-label="بحث المنتجات"
                  />
                  <p className="text-xs text-muted-foreground">
                    المختار: {v.productIds.length} — يشمل كل ألوان ومقاسات المنتج.
                  </p>
                  <ul className="flex max-h-72 flex-col overflow-y-auto rounded-xl border border-border">
                    {shownProducts.map((p) => (
                      <li key={p.id}>
                        <label className="flex min-h-11 cursor-pointer items-center gap-2 border-b border-border px-3 text-sm last:border-0 hover:bg-muted">
                          <input
                            type="checkbox"
                            checked={v.productIds.includes(p.id)}
                            onChange={() => toggle("productIds", p.id)}
                            className="size-4 accent-forest"
                          />
                          <span className="flex-1">{p.nameAr}</span>
                          <span className="text-xs text-muted-foreground">{p.category}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </fieldset>

            <label className="flex flex-col gap-1">
              <span className="text-sm font-semibold">النسبة %</span>
              <Input
                value={v.percent}
                onChange={(e) => set("percent", e.target.value.replace(/[^\d.]/g, ""))}
                inputMode="decimal"
                dir="ltr"
                className="max-w-32 tabular-nums"
                placeholder="15"
              />
              <span className="text-xs text-muted-foreground">
                نسبة لا سعر ثابت (سعر الجنيه يتغير). السعر بعدها يُقرَّب للأعلى بخطوات التسعير.
              </span>
            </label>
          </>
        ) : (
          <>
            <label className="flex flex-col gap-1">
              <span className="text-sm font-semibold">أقل مبلغ للسلة (بعد العروض)</span>
              <Input
                value={v.minTotalSdg}
                onChange={(e) => set("minTotalSdg", e.target.value.replace(/[^\d]/g, ""))}
                inputMode="numeric"
                dir="ltr"
                className="max-w-40 tabular-nums"
                placeholder="100000"
              />
            </label>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-semibold">الأحجام المجانية</legend>
              <div className="flex flex-wrap gap-2">
                {WRAP_SIZES.map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    className={seg(v.maxWrapSize === k)}
                    aria-pressed={v.maxWrapSize === k}
                    onClick={() => set("maxWrapSize", k)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <span className="text-xs text-muted-foreground">
                للمستوى «عادي» في المتجر الإلكتروني. القطع الأكبر والمستوى «فاخر» بسعرهما. لا تغليف في نقطة البيع.
              </span>
            </fieldset>
          </>
        )}

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-sm font-semibold">من</span>
            <Input type="date" value={v.from} onChange={(e) => set("from", e.target.value)} dir="ltr" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-semibold">إلى (شامل)</span>
            <Input type="date" value={v.to} min={v.from} onChange={(e) => set("to", e.target.value)} dir="ltr" />
          </label>
        </div>
        <p className="-mt-2 text-xs text-muted-foreground">يبدأ وينتهي وحده بتوقيت المحل (منتصف الليل).</p>

        {pct ? (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-semibold">أين</legend>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={seg(v.inStore)}
                aria-pressed={v.inStore}
                onClick={() => set("inStore", !v.inStore)}
              >
                المحل
              </button>
              <button
                type="button"
                className={seg(v.online)}
                aria-pressed={v.online}
                onClick={() => set("online", !v.online)}
              >
                المتجر الإلكتروني
              </button>
            </div>
          </fieldset>
        ) : null}

        <label className="flex flex-col gap-1">
          <span className="text-sm font-semibold">ضمن مناسبة (اختياري)</span>
          <Input
            value={v.occasion}
            onChange={(e) => set("occasion", e.target.value)}
            placeholder="مثال: عيد الأم 2027"
            list="promo-occasions"
            maxLength={60}
          />
          <datalist id="promo-occasions">
            {occasions.map((o) => (
              <option key={o} value={o} />
            ))}
          </datalist>
          <span className="text-xs text-muted-foreground">
            تجمع عروض المناسبة الواحدة (للبانر وصفحتها في المتجر لاحقاً).
          </span>
        </label>

        {error ? <Alert variant="destructive">{error}</Alert> : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" className="min-h-12 px-6" disabled={pending}>
            {pending ? "جارٍ الحفظ…" : id ? "حفظ التعديل" : "حفظ العرض"}
          </Button>
        </div>
      </div>

      {pct ? (
        <section
          aria-label="فحص الهامش"
          className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 lg:sticky lg:top-4"
        >
          <h2 className="font-semibold">فحص الهامش قبل الحفظ</h2>
          <p className="text-sm text-muted-foreground">لكل صنف في النطاق بتكلفته الحالية وسعر الجنيه اليوم.</p>
          {!preview ? (
            <p className="text-sm text-muted-foreground">اختاري النطاق واكتبي النسبة.</p>
          ) : (
            <>
              <dl className="flex flex-col gap-1 rounded-xl bg-muted p-3 text-sm tabular-nums">
                <div className="flex justify-between">
                  <dt>أصناف سليمة</dt>
                  <dd className="font-bold">{preview.ok}</dd>
                </div>
                <div className="flex justify-between text-warning">
                  <dt>هامشها بعد العرض تحت 15% (تنبيه)</dt>
                  <dd className="font-bold">{preview.low}</dd>
                </div>
                <div className="flex justify-between text-destructive">
                  <dt>تحت التكلفة — تُستثنى تلقائياً</dt>
                  <dd className="font-bold">{preview.excluded}</dd>
                </div>
              </dl>
              {preview.total === 0 ? (
                <p className="text-sm text-muted-foreground">لا أصناف بسعر في هذا النطاق.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm tabular-nums">
                    <thead>
                      <tr className="text-xs text-muted-foreground">
                        <th className="py-1 text-start font-semibold">الصنف</th>
                        <th className="py-1 text-start font-semibold">السعر</th>
                        <th className="py-1 text-start font-semibold">بعده</th>
                        <th className="py-1 text-start font-semibold">الحالة</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.rows.map((r, i) => (
                        <tr key={i} className="border-t border-border">
                          <td className="py-1.5 pe-2">{r.label}</td>
                          <td className="py-1.5 pe-2">{formatAmount(r.priceSdg, 0)}</td>
                          <td className="py-1.5 pe-2 font-semibold">{formatAmount(r.promoSdg, 0)}</td>
                          <td
                            className={cn(
                              "py-1.5 text-xs font-bold",
                              r.state === "excluded"
                                ? "text-destructive"
                                : r.state === "low"
                                  ? "text-warning"
                                  : "text-muted-foreground",
                            )}
                          >
                            {r.margin !== null ? `${formatMargin(r.margin)} · ` : ""}
                            {r.state === "excluded" ? "مستثنى" : r.state === "low" ? "منخفض" : "سليم"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {preview.total > preview.rows.length ? (
                    <p className="mt-2 text-xs text-muted-foreground">
                      يظهر أول {preview.rows.length} من {preview.total} (المستثنى والمنخفض أولاً).
                    </p>
                  ) : null}
                </div>
              )}
            </>
          )}
        </section>
      ) : (
        <section className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4 text-sm">
          <h2 className="font-semibold">كيف يظهر للعميل</h2>
          <p className="text-muted-foreground">
            في السلة: «أضيفي X ج.س واحصلي على تغليف مجاني»، ثم يصبح تغليف «عادي» للأحجام المختارة بـ«مجاني» عند الإتمام.
          </p>
        </section>
      )}
    </form>
  );
}
