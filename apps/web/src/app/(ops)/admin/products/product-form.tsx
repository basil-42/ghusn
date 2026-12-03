"use client";

import { colorKey, plainNumber } from "@ghusn/core";
import { CircleCheck, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useActionState, useRef, useState, useTransition } from "react";
import { ScanButton } from "@/components/admin/scan-button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ProductInput } from "@/lib/catalog";
import type { BarcodeOwner } from "@/lib/barcode-lookup";
import { checkBarcodeAction, saveProduct, type BarcodeCheckResult, type ProductFormState } from "./actions";

type WrapSize = "SMALL" | "MEDIUM" | "LARGE" | "NONE";
const WRAP_LABELS: Record<WrapSize, string> = { SMALL: "صغير", MEDIUM: "وسط", LARGE: "كبير", NONE: "لا يُغلّف" };

type Variant = ProductInput["variants"][number] & { key: string; sku?: string; currentBarcode?: string };

export interface ProductFormProps {
  productId: string | null;
  categories: { id: string; nameAr: string; defaultWrapSize: WrapSize }[];
  /** المناسبات (D-92) — المتوقفة تظهر فقط إن كان المنتج مربوطاً بها. */
  occasions: { id: string; nameAr: string; isActive: boolean }[];
  typeLabels: Record<ProductInput["type"], string>;
  unitLabels: Record<ProductInput["unit"], string>;
  initial?: Omit<ProductInput, "variants"> & { variants: (Variant & { sku: string })[] };
  canEdit: boolean;
  /** رسالة أولية (مثل «تمت إضافة المنتج») تختفي عند أول حفظ. */
  notice?: string;
  /** باركود ممسوح من بحث المنتجات «غير موجود — إضافة منتج بهذا الباركود» (D-175). */
  initialBarcode?: string;
}

let counter = 0;
const newVariant = (): Variant => ({
  key: `new-${++counter}`,
  size: null,
  color: null,
  colorHex: null,
  volume: null,
  barcode: null,
  isActive: true,
});

export function ProductForm({
  productId,
  categories,
  occasions,
  typeLabels,
  unitLabels,
  initial,
  canEdit,
  notice,
  initialBarcode,
}: ProductFormProps) {
  const [state, action] = useActionState<ProductFormState, unknown>(saveProduct.bind(null, productId), {});
  const [pending, startTransition] = useTransition();

  const [fields, setFields] = useState(() => ({
    nameAr: initial?.nameAr ?? "",
    nameEn: initial?.nameEn ?? "",
    descriptionAr: initial?.descriptionAr ?? "",
    descriptionEn: initial?.descriptionEn ?? "",
    categoryId: initial?.categoryId ?? "",
    type: initial?.type ?? ("STOCK" as ProductInput["type"]),
    unit: initial?.unit ?? ("PIECE" as ProductInput["unit"]),
    trackExpiry: initial?.trackExpiry ?? false,
    isActive: initial?.isActive ?? true,
    isWebVisible: initial?.isWebVisible ?? false,
  }));
  const [variants, setVariants] = useState<Variant[]>(() =>
    initial?.variants.length
      ? initial.variants.map((v) => ({ ...v, barcode: null, currentBarcode: v.barcode ?? undefined }))
      : [{ ...newVariant(), barcode: initialBarcode ?? null }],
  );
  const [lowStock, setLowStock] = useState(initial?.lowStockQty ?? "");
  const [wrapSize, setWrapSize] = useState<WrapSize | "">(initial?.wrapSize ?? "");
  const [occasionIds, setOccasionIds] = useState<string[]>(() => initial?.occasionIds ?? []);
  const [multi, setMulti] = useState(variants.length > 1 || variants.some((v) => v.size || v.color || v.volume));

  const set = <K extends keyof typeof fields>(k: K, v: (typeof fields)[K]) => setFields((f) => ({ ...f, [k]: v }));
  // درجة اللون (D-176): تُطبَّق على كل الأصناف بنفس اسم اللون (أحمر 3غ وأحمر 5غ لون واحد)
  const [shadeFor, setShadeFor] = useState<string | null>(null);
  const setShade = (key: string, hex: string | null) =>
    setVariants((vs) => {
      const target = colorKey(vs.find((x) => x.key === key)?.color);
      return vs.map((x) => (x.key === key || (target && colorKey(x.color) === target) ? { ...x, colorHex: hex } : x));
    });

  const setVariant = (key: string, patch: Partial<Variant>) =>
    setVariants((vs) => vs.map((v) => (v.key === key ? { ...v, ...patch } : v)));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const list = multi ? variants : variants.slice(0, 1).map((v) => ({ ...v, size: null, color: null, volume: null }));
    const payload: ProductInput = {
      ...fields,
      nameEn: fields.nameEn || null,
      descriptionAr: fields.descriptionAr || null,
      descriptionEn: fields.descriptionEn || null,
      occasionIds,
      lowStockQty: lowStock.trim() ? lowStock.trim() : null,
      wrapSize: wrapSize || null,
      variants: list.map(({ id, size, color, colorHex, volume, barcode, isActive }) => ({
        id,
        size,
        color,
        colorHex: color ? (colorHex ?? null) : null,
        volume,
        barcode,
        isActive,
      })),
    };
    startTransition(() => action(payload));
  }

  const isMaterial = fields.type === "MATERIAL";
  const categoryWrap = categories.find((c) => c.id === fields.categoryId)?.defaultWrapSize ?? null;

  return (
    <form onSubmit={submit} className="flex flex-col gap-6">
      {state.error ? <Alert variant="destructive">{state.error}</Alert> : null}
      {state.success || (notice && !state.error) ? <Alert variant="success">{state.success ?? notice}</Alert> : null}

      <fieldset disabled={!canEdit || pending} className="contents">
        <section className="grid grid-cols-1 gap-4 rounded-2xl border border-border bg-card p-5 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="nameAr">اسم المنتج (عربي)</Label>
            <Input id="nameAr" value={fields.nameAr} onChange={(e) => set("nameAr", e.target.value)} required />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="nameEn">الاسم بالإنجليزي (اختياري — للمتجر)</Label>
            <Input id="nameEn" dir="ltr" value={fields.nameEn} onChange={(e) => set("nameEn", e.target.value)} />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="categoryId">القسم</Label>
            <NativeSelect
              id="categoryId"
              value={fields.categoryId}
              onChange={(e) => set("categoryId", e.target.value)}
              required
            >
              <option value="" disabled>
                اختاري القسم
              </option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nameAr}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="type">النوع</Label>
            <NativeSelect
              id="type"
              value={fields.type}
              onChange={(e) => set("type", e.target.value as ProductInput["type"])}
            >
              {Object.entries(typeLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </div>
          {isMaterial ? (
            <div className="flex min-w-0 flex-col gap-1.5">
              <Label htmlFor="unit">وحدة القياس</Label>
              <NativeSelect
                id="unit"
                value={fields.unit}
                onChange={(e) => set("unit", e.target.value as ProductInput["unit"])}
              >
                {Object.entries(unitLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </NativeSelect>
            </div>
          ) : null}
          {/* الوصف باللغتين: صفحة المنتج الإنجليزية تعرض الإنجليزي فقط (D-104) */}
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="descriptionAr">الوصف بالعربي (اختياري)</Label>
            <textarea
              id="descriptionAr"
              rows={4}
              value={fields.descriptionAr}
              onChange={(e) => set("descriptionAr", e.target.value)}
              className="w-full min-w-0 rounded-xl border border-input bg-card px-4 py-3 text-base outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="descriptionEn">الوصف بالإنجليزي (اختياري — للمتجر)</Label>
            <textarea
              id="descriptionEn"
              dir="ltr"
              rows={4}
              value={fields.descriptionEn}
              onChange={(e) => set("descriptionEn", e.target.value)}
              className="w-full min-w-0 rounded-xl border border-input bg-card px-4 py-3 text-base outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
            />
          </div>
          <div className="flex flex-col gap-3 sm:col-span-2">
            <Check checked={fields.trackExpiry} onChange={(v) => set("trackExpiry", v)}>
              له تاريخ صلاحية (عطور، تجميل)
            </Check>
            {!isMaterial ? (
              <Check checked={fields.isWebVisible} onChange={(v) => set("isWebVisible", v)}>
                يظهر في المتجر الإلكتروني
              </Check>
            ) : null}
            <Check checked={fields.isActive} onChange={(v) => set("isActive", v)}>
              نشط (يُباع ويظهر في القوائم)
            </Check>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor="lowStockQty">حد تنبيه «قارب على النفاد» (اختياري)</Label>
            <Input
              id="lowStockQty"
              dir="ltr"
              inputMode="decimal"
              value={lowStock}
              onChange={(e) => setLowStock(e.target.value)}
              placeholder="الحد العام من الضبط"
            />
          </div>
          {!isMaterial ? (
            <div className="flex min-w-0 flex-col gap-1.5">
              <Label htmlFor="wrapSize">حجم التغليف</Label>
              <NativeSelect
                id="wrapSize"
                value={wrapSize}
                onChange={(e) => setWrapSize(e.target.value as WrapSize | "")}
              >
                <option value="">
                  حسب القسم
                  {categoryWrap ? ` (${WRAP_LABELS[categoryWrap]})` : ""}
                </option>
                {(Object.keys(WRAP_LABELS) as WrapSize[]).map((k) => (
                  <option key={k} value={k}>
                    {WRAP_LABELS[k]}
                  </option>
                ))}
              </NativeSelect>
              <span className="text-xs text-muted-foreground">يحدد سعر تغليف القطعة في المتجر.</span>
            </div>
          ) : null}
          {!isMaterial && occasions.length ? (
            <fieldset className="flex flex-col gap-2 sm:col-span-2">
              <legend className="mb-1 text-sm font-semibold">المناسبات (يظهر المنتج في صفحاتها بالمتجر)</legend>
              <div className="flex flex-wrap gap-2">
                {occasions
                  .filter((o) => o.isActive || occasionIds.includes(o.id))
                  .map((o) => {
                    const on = occasionIds.includes(o.id);
                    return (
                      <label
                        key={o.id}
                        className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm font-semibold ${
                          on ? "border-forest bg-forest text-ivory" : "border-line bg-card"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={(e) =>
                            setOccasionIds((ids) => (e.target.checked ? [...ids, o.id] : ids.filter((x) => x !== o.id)))
                          }
                          className="sr-only"
                        />
                        {o.nameAr}
                      </label>
                    );
                  })}
              </div>
            </fieldset>
          ) : null}
        </section>

        <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5">
          <div className="flex flex-col gap-1">
            <h2 className="text-lg font-bold">الباركود والمتغيرات</h2>
            <p className="text-sm text-muted-foreground">
              امسحي باركود المصنع أو اكتبيه. اتركيه فارغاً ليولّد النظام باركوداً داخلياً يُطبع على الملصق.
            </p>
          </div>
          <Check checked={multi} onChange={setMulti} disabled={multi && variants.length > 1}>
            للمنتج عدة مقاسات أو ألوان أو أحجام
            {multi && variants.length > 1 ? (
              <span className="block text-xs text-muted-foreground">لإلغائه احذفي المتغيرات الزائدة أولاً</span>
            ) : null}
          </Check>

          {(multi ? variants : variants.slice(0, 1)).map((v, i) => (
            <div key={v.key} className="grid grid-cols-1 gap-3 rounded-xl border border-border p-4 sm:grid-cols-4">
              {multi ? (
                <>
                  <p className="font-semibold sm:col-span-4">
                    المتغيّر {i + 1}
                    {v.sku ? (
                      <bdi dir="ltr" className="ms-3 text-sm font-normal text-muted-foreground">
                        {v.sku}
                      </bdi>
                    ) : null}
                  </p>
                  <SmallField
                    label="الحجم"
                    value={v.volume}
                    placeholder="100ml"
                    onChange={(x) => setVariant(v.key, { volume: x })}
                  />
                  <ColorField
                    value={v.color}
                    hex={v.colorHex ?? null}
                    open={shadeFor === v.key}
                    onToggle={() => setShadeFor((k) => (k === v.key ? null : v.key))}
                    onChange={(x) => {
                      // لون موجود باسمه في صنف آخر ← نفس الدرجة
                      const same = x && variants.find((o) => o.key !== v.key && colorKey(o.color) === colorKey(x));
                      setVariant(v.key, { color: x, ...(same ? { colorHex: same.colorHex ?? null } : {}) });
                    }}
                  />
                  <SmallField
                    label="المقاس"
                    value={v.size}
                    placeholder="L"
                    onChange={(x) => setVariant(v.key, { size: x })}
                  />
                  {shadeFor === v.key && v.color ? (
                    <ShadePicker
                      color={v.color}
                      hex={v.colorHex ?? null}
                      onPick={(hex) => {
                        setShade(v.key, hex);
                        setShadeFor(null);
                      }}
                    />
                  ) : null}
                </>
              ) : v.sku ? (
                <p className="text-sm text-muted-foreground sm:col-span-4">SKU: {v.sku}</p>
              ) : null}
              <BarcodeField
                id={`barcode-${v.key}`}
                productId={productId}
                value={v.barcode}
                current={v.currentBarcode}
                onChange={(x) => setVariant(v.key, { barcode: x })}
                className={multi ? "" : "sm:col-span-2"}
              />
              {multi && variants.length > 1 ? (
                <div className="flex items-end sm:col-span-4">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setVariants((vs) => vs.filter((x) => x.key !== v.key))}
                  >
                    <Trash2 aria-hidden /> حذف هذا المتغيّر
                  </Button>
                </div>
              ) : null}
            </div>
          ))}

          {multi ? (
            <Button type="button" variant="outline" onClick={() => setVariants((vs) => [...vs, newVariant()])}>
              <Plus aria-hidden /> إضافة متغيّر
            </Button>
          ) : null}
        </section>

        {canEdit ? (
          <div>
            <Button type="submit" disabled={pending} className="w-full sm:w-auto">
              {pending ? "جارٍ الحفظ…" : productId ? "حفظ التعديلات" : "إضافة المنتج"}
            </Button>
          </div>
        ) : null}
      </fieldset>
    </form>
  );
}

function Check({
  checked,
  onChange,
  disabled,
  children,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="flex min-h-11 items-center gap-3">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="size-5 shrink-0 accent-forest"
      />
      <span>{children}</span>
    </label>
  );
}

type BarcodeCheck = { state: "idle" | "checking" } | { state: "done"; result: BarcodeCheckResult };

/**
 * خانة الباركود (D-175): كتابة أو زر «مسح» بالكاميرا، وفحص فوري للصيغة والتكرار. باركود مسجّل لمنتج آخر
 * يفتح نافذة «مسجّل مسبقاً» مع «فتح المنتج» — لا يُنشأ منتج مكرر. فارغ = باركود داخلي يُولَّد عند الحفظ.
 */
function BarcodeField({
  id,
  productId,
  value,
  current,
  onChange,
  className,
}: {
  id: string;
  productId: string | null;
  value: string | null | undefined;
  current?: string;
  onChange: (v: string | null) => void;
  className?: string;
}) {
  const [check, setCheck] = useState<BarcodeCheck>({ state: "idle" });
  const [dup, setDup] = useState<BarcodeOwner | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();

  async function verify(raw: string) {
    const code = raw.trim();
    if (!code || code === current) {
      setCheck({ state: "idle" });
      return;
    }
    setCheck({ state: "checking" });
    const result = await checkBarcodeAction(code, productId).catch((): BarcodeCheckResult => ({
      ok: false,
      error: "تعذّر الفحص — تحقّقي من الاتصال.",
    }));
    setCheck({ state: "done", result });
    if (result.ok) {
      onChange(result.code);
      if (result.owner) setDup(result.owner);
    }
  }

  const result = check.state === "done" ? check.result : null;
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${className ?? ""}`}>
      <label htmlFor={id} className="text-sm font-semibold">
        الباركود
      </label>
      <div className="flex gap-2">
        <Input
          ref={input}
          id={id}
          value={value ?? ""}
          onChange={(e) => {
            onChange(e.target.value || null);
            setCheck({ state: "idle" });
          }}
          onBlur={(e) => void verify(e.target.value)}
          placeholder={current ?? "يُولَّد تلقائياً"}
          dir="ltr"
          inputMode="numeric"
          className="min-w-0 flex-1"
        />
        <ScanButton
          label="مسح"
          onCode={(code) => {
            onChange(code);
            void verify(code);
          }}
          onManual={() => input.current?.focus()}
        />
      </div>
      {check.state === "checking" ? (
        <span className="text-xs text-muted-foreground">جارٍ الفحص…</span>
      ) : result && !result.ok ? (
        <span className="text-xs font-semibold text-destructive">{result.error}</span>
      ) : result?.ok && result.owner ? (
        <span className="text-xs font-semibold text-destructive">
          مسجّل لـ «{result.owner.name}» — لا يمكن استخدامه مرة أخرى.
        </span>
      ) : result?.ok ? (
        <span className="flex items-center gap-1 text-xs font-semibold text-forest">
          <CircleCheck aria-hidden className="size-3.5" />
          {result.internal ? "باركود داخلي صحيح وغير مستخدم" : "باركود مصنع صحيح وغير مستخدم"}
        </span>
      ) : (
        <span className="text-xs text-muted-foreground">
          {current
            ? "اتركيه فارغاً للإبقاء على الحالي."
            : "امسحي باركود المصنع، أو اتركيه فارغاً لباركود داخلي يبدأ بـ 200."}
        </span>
      )}
      <ConfirmDialog
        open={!!dup}
        title="هذا الباركود مسجّل مسبقاً"
        description="لكل منتج باركود واحد لا يتكرر. افتحي المنتج الموجود بدل إنشاء منتج مكرر."
        summary={
          dup
            ? [
                { label: "المنتج", value: dup.variant ? `${dup.name} — ${dup.variant}` : dup.name },
                { label: "SKU", value: <span dir="ltr">{dup.sku}</span> },
                { label: "في المخزون", value: dup.archived ? "مؤرشف" : plainNumber(dup.stockQty) },
              ]
            : undefined
        }
        confirmLabel="فتح المنتج"
        onConfirm={() => {
          const target = dup;
          setDup(null);
          if (target) router.push(`/admin/products/${target.productId}`);
        }}
        onCancel={() => {
          setDup(null);
          onChange(null);
          setCheck({ state: "idle" });
          input.current?.focus();
        }}
      />
    </div>
  );
}

/** ألوان شائعة في المحل (مستحضرات، ملابس، إكسسوارات) — «لون آخر» يفتح منتقي الجهاز. */
const SHADES = [
  "#1E1E1E",
  "#FFFFFF",
  "#8A8A8A",
  "#C9A08A",
  "#E8C9B0",
  "#7A4A3A",
  "#5B2A3C",
  "#8C3B5E",
  "#B23A48",
  "#D9828F",
  "#F0B6C0",
  "#E0705A",
  "#D4A017",
  "#B08D57",
  "#2F5D50",
  "#2E4A7D",
];

/** خانة اللون مع دائرة الدرجة بجانبها (D-176). */
function ColorField({
  value,
  hex,
  open,
  onToggle,
  onChange,
}: {
  value: string | null | undefined;
  hex: string | null;
  open: boolean;
  onToggle: () => void;
  onChange: (v: string | null) => void;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-sm font-semibold">اللون</span>
      <span className="flex gap-2">
        <Input
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value || null)}
          placeholder="أحمر"
          className="min-w-0 flex-1"
        />
        <button
          type="button"
          onClick={onToggle}
          disabled={!value}
          aria-expanded={open}
          title={value ? "درجة اللون في المتجر" : "اكتبي اسم اللون أولاً"}
          aria-label={hex ? `درجة اللون ${hex}` : "اختيار درجة اللون"}
          className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-border bg-card disabled:opacity-40"
        >
          <span
            aria-hidden
            className={`size-6 rounded-full ${hex ? "border border-black/15" : "border-2 border-dashed border-muted-foreground/50"}`}
            style={hex ? { backgroundColor: hex } : undefined}
          />
        </button>
      </span>
    </label>
  );
}

function ShadePicker({
  color,
  hex,
  onPick,
}: {
  color: string;
  hex: string | null;
  onPick: (hex: string | null) => void;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-muted/50 p-3 sm:col-span-4">
      <p className="text-sm font-semibold">
        درجة «{color}» في المتجر <span className="font-normal text-muted-foreground">— تظهر دائرة بجانب اسم اللون</span>
      </p>
      <div className="grid grid-cols-8 gap-2 sm:flex sm:flex-wrap">
        {SHADES.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onPick(c)}
            aria-label={c}
            aria-pressed={hex === c}
            className={`aspect-square min-h-9 rounded-full border border-black/15 sm:size-9 ${
              hex === c ? "ring-2 ring-forest ring-offset-2 ring-offset-card" : ""
            }`}
            style={{ backgroundColor: c }}
          />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex min-h-11 items-center gap-2 font-semibold">
          لون آخر
          <input
            type="color"
            value={hex ?? "#B23A48"}
            onChange={(e) => onPick(e.target.value.toUpperCase())}
            className="h-9 w-12 cursor-pointer rounded border border-border bg-card"
          />
        </label>
        {hex ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => onPick(null)}>
            بلا درجة
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function SmallField({
  label,
  value,
  onChange,
  hint,
  className,
  ...props
}: Omit<React.ComponentProps<"input">, "value" | "onChange"> & {
  label: string;
  value: string | null | undefined;
  onChange: (v: string | null) => void;
  hint?: string;
}) {
  return (
    <label className={`flex min-w-0 flex-col gap-1.5 ${className ?? ""}`}>
      <span className="text-sm font-semibold">{label}</span>
      <Input value={value ?? ""} onChange={(e) => onChange(e.target.value || null)} {...props} />
      {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
    </label>
  );
}
